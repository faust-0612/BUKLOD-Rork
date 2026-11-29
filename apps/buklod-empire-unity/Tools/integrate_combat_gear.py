#!/usr/bin/env python3
"""Append role-specific rigid equipment candidates to the 104 preserved outfit mounts.

No asset downloads, refitting, original animation changes, Unity build, or
approval manifest. The existing Blender executable supplies matrix math only.
Each hero is an independent atomic transaction; completed outputs are reused.
The receipt distinguishes geometric assembly from combat/visual acceptance.
"""
import argparse
import copy
import json
import math
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile

sys.path.insert(0,str(Path(__file__).resolve().parent))
import integrate_fitted_outfits as prev

need,sha,read=prev.need,prev.sha,prev.read
OUT="authored-combat-gear-integrated-v2"
PRIOR_OUT="authored-combat-gear-integrated"
PRIOR_LOCK=Path(__file__).with_name("AUTHORED_COMBAT_GEAR_V1_LOCK.json")
LOCK=Path(__file__).with_name("AUTHORED_GEAR_SOURCE_LOCK.json")
# Existing gameplay roles/ranges take priority over donor character archetypes.
# The original action bindings are retained; differing stance/grip semantics
# are explicitly unapproved and must be reviewed before native roster promotion.
WEAPONS={
    "phan":("kaykit_knight_1h_sword","kaykit_knight_2h_sword",False,True),
    "quin":("kaykit_rogue_1h_crossbow","kaykit_rogue_2h_crossbow",False,True),
    "van":("kaykit_knight_1h_sword","kaykit_barbarian_1h_axe",False,False),
    "christian":("kaykit_barbarian_1h_axe","kaykit_barbarian_2h_axe",False,True),
    "lhen":("kaykit_mage_1h_wand","kaykit_mage_2h_staff",False,True),
    "ace":("kaykit_mage_1h_wand","kaykit_mage_2h_staff",False,True),
    "ellusur":("quaternius_hammer_double","quaternius_hammer_double_golden",True,True),
    "jawo":("quaternius_bow_wooden","quaternius_bow_golden",True,True),
    "mitch":("kaykit_rogue_1h_crossbow","kaykit_rogue_2h_crossbow",False,True),
    "niel":("kaykit_rogue_knife","kaykit_knight_1h_sword",False,False),
    "angel":("kaykit_knight_1h_sword","kaykit_barbarian_1h_axe",False,False),
    "vhen":("kaykit_mage_1h_wand","kaykit_mage_2h_staff",False,True),
    "trudice":("kaykit_mage_1h_wand","kaykit_mage_2h_staff",False,True),
}
SHIELDS={
    "phan":("kaykit_knight_round_shield","kaykit_knight_spike_shield"),
    "van":("kaykit_knight_rectangle_shield","kaykit_knight_spike_shield"),
    "christian":("kaykit_barbarian_barbarian_round_shield","kaykit_knight_spike_shield"),
    "angel":("kaykit_knight_round_shield","kaykit_knight_badge_shield"),
    "niel":("kaykit_knight_round_shield","kaykit_knight_badge_shield"),
}
MOTION_REVIEW={
    "phan":"Advanced two-handed sword grip differs from original sword motions.",
    "quin":"Scout is ranged; current basic attack uses dagger motion.",
    "van":"Keep shield-compatible one-handed stance; validate axe and ultimate motion.",
    "christian":"Original basic attack is two-handed; base axe requires stance review.",
    "lhen":"Verify staff grip during spell and two-handed casts.",
    "ace":"Battle medic wand/staff differs from original unarmed motions.",
    "ellusur":"Hammer grip differs from punch/shoot clips; gold hammer may share geometry.",
    "jawo":"Verify bow handedness, draw pose and both original authored bow tiers.",
    "mitch":"Ranged kit currently has melee/dual-wield animation bindings.",
    "niel":"Melee spellblade currently has ranged and dual-wield action bindings.",
    "angel":"Paladin sword/shield differs from original staff attack motion.",
    "vhen":"Summoner staff grip differs from current mixed ranged/melee motions.",
    "trudice":"Validate wand/staff grip against staff attack and spell clips.",
}
def loadout(id):
    a,b,ah,bh=WEAPONS[id]
    s,t=SHIELDS.get(id,("kaykit_knight_badge_shield","kaykit_knight_rectangle_shield"))
    return [("weapon_base",a,ah),("weapon_advanced",b,bh),
            ("shield_base",s,False),("shield_advanced",t,False),
            ("jewel_base","quaternius_necklace1",False),("jewel_advanced","quaternius_necklace3",False)]

def safe_file(root,relative):
    p=(root/relative).resolve()
    need(p.is_relative_to(root.resolve()),"Unsafe input path: "+str(relative))
    return p if p.is_file() else None

class GearFileResolver:
    """Resolve relocated assets only by the exact owner-pinned hash."""
    def __init__(self,roots):
        self.roots=list(dict.fromkeys(p.resolve() for p in roots if p.is_dir()))
        self.index=None
        self.digests={}
    def digest(self,p):
        if p not in self.digests:self.digests[p]=sha(p)
        return self.digests[p]
    def files(self):
        if self.index is None:
            self.index={}
            for root in self.roots:
                for p in root.rglob("*"):
                    if not p.is_file() or p.suffix.lower() not in (".glb",".fbx",".txt",".md"):continue
                    resolved=p.resolve()
                    if not resolved.is_relative_to(root):continue
                    self.index.setdefault(p.suffix.lower(),set()).add(resolved)
        return self.index
    def binary(self,relative,digest,label):
        relative=Path(relative)
        for root in self.roots:
            p=safe_file(root,relative)
            if p is not None and self.digest(p)==digest:return p
        options=self.files().get(relative.suffix.lower(),set())
        # Prefer the exact name, then allow renamed copies only by hash.
        for p in sorted(options,key=lambda x:(x.name.casefold()!=relative.name.casefold(),str(x))):
            if self.digest(p)==digest:return p
        raise RuntimeError("PINNED_BINARY_NOT_FOUND: "+label+" expected_sha256="+digest+
                           " searched="+str([str(x) for x in self.roots]))
    def license(self,relative):
        relative=Path(relative)
        options=[]
        for root in self.roots:
            p=safe_file(root,relative)
            if p is not None:options.append(p)
        options.extend(sorted(p for p in self.files().get(relative.suffix.lower(),set()) if p.name.casefold()==relative.name.casefold()))
        for p in dict.fromkeys(options):
            if p.stat().st_size<=0 or p.stat().st_size>1024*1024:continue
            text=p.read_text(encoding="utf-8-sig",errors="replace").lower()
            if any(x in text for x in ("cc0","creative commons zero","public domain","creativecommons.org/publicdomain/zero")):
                return p
        raise RuntimeError("PINNED_LICENSE_EVIDENCE_NOT_FOUND: "+str(relative))

def verify_inputs(project):
    root=project/"Tools/ReviewOutput";gear=root/"authored-gear-library";base=root/"authored-base-armor-integrated"
    r=read(gear/"receipt.json");lock=read(LOCK)
    need(all(r[k]==lock[k] for k in ("status","sourceManifestSha256","assets")),"Local gear receipt differs from pinned owner receipt")
    need(r["motionPairsPreserved"]==13 and r["motionBindingsPreserved"]==156,"Gear stage motion parity missing")
    assets={x["id"]:x for x in r["assets"]};need(len(assets)==23,"Incomplete 23-asset source set")
    resolver=GearFileResolver([gear,Path.home()/"EmpireGearStage"])
    glbs={};missing=[];licenses={}
    for id,a in assets.items():
        try:
            need(a["license"]=="CC0-1.0","Unapproved license: "+id)
            original=resolver.binary(a["path"],a["sha256"],id+"/original")
            key=a["licenseEvidence"]
            if key not in licenses:licenses[key]=resolver.license(key)
            if original.suffix.lower()==".glb" and a["sha256"]==a["glbSha256"]:
                p=original
            else:
                p=resolver.binary("originals/"+id+".glb",a["glbSha256"],id+"/converted")
            glbs[id]=p
            print("GEAR_BINARY_VERIFIED:",id,str(p),flush=True)
        except RuntimeError as e:missing.append(str(e))
    need(not missing,"GEAR_INPUTS_BLOCKED:\n"+"\n".join(missing))
    old=read(base/"receipt.json")
    need(old["status"]=="BASE_ARMOR_APPENDED_NOT_NATIVE_ROSTER" and old["mountCount"]==104 and old["baseArmorMountCount"]==26,"Missing verified base armor stage")
    rows={x["id"]:x for x in old["heroes"]}
    need(set(rows)==prev.IDS and len(old["heroes"])==13,"Incomplete base roster")
    for id,h in rows.items():
        need(len(h["mounts"])==8 and len(h["motion"])==12,"Incomplete prior mounts/motions: "+id)
        for kind in ("full","lod"):need(sha(base/kind/(id+".glb"))==h[kind+"Sha256"],"Prior GLB changed: "+id+"/"+kind)
    signature={"scriptSha256":sha(Path(__file__)),"lockSha256":sha(LOCK),"gearReceiptSha256":sha(gear/"receipt.json"),
               "baseReceiptSha256":sha(base/"receipt.json")}
    prior=read(PRIOR_LOCK)
    previous=read(root/PRIOR_OUT/"receipt.json")
    need(previous["inputs"]==prior["inputs"] and previous["combatMountCount"]==34 and
         len(previous["heroes"])==13,"Prior V1 receipt changed")
    for key in ("lockSha256","gearReceiptSha256","baseReceiptSha256"):
        need(previous["inputs"][key]==signature[key],"Prior input changed: "+key)
    expected={h["id"]:h for h in prior["heroes"]}
    for h in previous["heroes"]:
        x=expected[h["id"]]
        need(all(h[k]==x[k] for k in ("fullSha256","lodSha256","blocked")) and
             h["mounts"][8:]==x["mounts"],"Prior successful candidates changed: "+h["id"])
    signature["priorLockSha256"]=sha(PRIOR_LOCK)
    signature["priorReceiptSha256"]=sha(root/PRIOR_OUT/"receipt.json")
    return root,base,assets,glbs,rows,signature

def launch():
    p=argparse.ArgumentParser()
    p.add_argument("--project",type=Path,default=Path.home()/"BUKLOD-Empire-Local/apps/buklod-empire-unity")
    p.add_argument("--blender",type=Path,default=Path.home()/"EmpireAssetTools/blender-4.5.17/blender-4.5.17-windows-x64/blender.exe")
    p.add_argument("--self-test",action="store_true")
    a=p.parse_args()
    if a.self_test:
        self_test();return
    project=a.project.resolve()
    root,base,assets,glbs,rows,sig=verify_inputs(project)
    print("COMBAT_GEAR_INPUTS_VERIFIED: 23 licensed assets; 104 preserved mounts; 156 motions",flush=True)
    need(a.blender.is_file(),"Existing Blender executable missing")
    target=root/OUT;target.mkdir(exist_ok=True)
    lock=target/"inputs.json"
    if lock.exists():need(read(lock)==sig,"Candidate inputs changed; preserve old output and use a new stage")
    else:
        need(not any(target.iterdir()),"Unrecognized output directory")
        lock.write_text(json.dumps(sig,indent=2),encoding="utf-8")
    log=target/"blender.log"
    cmd=[str(a.blender),"--background","--factory-startup","--disable-autoexec","--python-exit-code","20",
         "--python",str(Path(__file__).resolve()),"--","--worker",str(project),str(target)]
    with log.open("w",encoding="utf-8") as f:
        r=subprocess.run(cmd,stdout=f,stderr=subprocess.STDOUT,timeout=1800)
    content=log.read_text(encoding="utf-8",errors="replace")
    print(content[-20000:])
    if r.returncode:raise SystemExit("COMBAT_GEAR_INTEGRATION_BLOCKED")
    final=read(target/"receipt.json")
    need(final["inputs"]==sig,"Output signature mismatch")
    print("COMBAT_GEAR_GEOMETRY_RESULT:",final["combatMountCount"],"of 78; native gate remains closed")
    print("RECEIPT:",target/"receipt.json")
    if final["combatMountCount"]!=78:raise SystemExit(2)

def self_test():
    assets={a["id"] for a in read(LOCK)["assets"]}
    assert set(WEAPONS)==set(MOTION_REVIEW)==prev.IDS
    assert len(assets)==23
    for id in WEAPONS:
        pairs=loadout(id)
        assert len(pairs)==6 and len({s for s,_,_ in pairs})==6
        assert all(a in assets for _,a,_ in pairs)
        assert all(pairs[i][1]!=pairs[i+1][1] for i in (0,2,4))
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp);stage=root/"stage";stage.mkdir()
        relocated=stage/"converted";relocated.mkdir()
        source=relocated/"renamed.glb";source.write_bytes(b"exact pinned test")
        bad=stage/"originals";bad.mkdir();(bad/"weapon.glb").write_bytes(b"wrong bytes")
        resolver=GearFileResolver([stage])
        assert resolver.binary("originals/weapon.glb",sha(source),"test")==source.resolve()
        try:resolver.binary("originals/weapon.glb","0"*64,"bad")
        except RuntimeError as e:assert "PINNED_BINARY_NOT_FOUND" in str(e)
        else:raise AssertionError("Wrong binary accepted")
        try:resolver.binary("../outside.glb",sha(source),"unsafe")
        except RuntimeError as e:assert "Unsafe input path" in str(e)
        else:raise AssertionError("Unsafe path accepted")
        lic=relocated/"test-license.txt";lic.write_text("CC0 1.0 Universal")
        resolver=GearFileResolver([stage])
        assert resolver.license("licenses/test-license.txt")==lic.resolve()
    old=read(PRIOR_LOCK)
    assert len(old["heroes"])==13 and sum(len(h["mounts"]) for h in old["heroes"])==34
    assert sum(len(h["blocked"]) for h in old["heroes"])==44
    print("COMBAT_GEAR_SELF_TEST_PASS")

def worker(project,target):
    from mathutils import Matrix,Vector,Quaternion
    root,base,assets,glbs,rows,sig=verify_inputs(project)
    def matrix(n):
        if "matrix" in n:return Matrix(tuple(tuple(n["matrix"][c*4+r] for c in range(4)) for r in range(4)))
        x,y,z,w=n.get("rotation",(0,0,0,1))
        return Matrix.LocRotScale(Vector(n.get("translation",(0,0,0))),Quaternion((w,x,y,z)),Vector(n.get("scale",(1,1,1))))
    def flat(m):return [m[r][c] for c in range(4) for r in range(4)]
    def bounds(points):
        need(points and all(math.isfinite(v) for p in points for v in p),"Invalid geometry coordinates")
        lo=Vector(tuple(min(p[i] for p in points) for i in range(3)))
        hi=Vector(tuple(max(p[i] for p in points) for i in range(3)))
        return lo,hi
    def norm(s):return "".join(c.lower() for c in s if c.isalnum())
    class Rig:
        def __init__(self,d):
            self.d=d;self.nodes=d["nodes"];self.parents={};self.cache={}
            for i,n in enumerate(self.nodes):
                for c in n.get("children",[]):
                    need(c not in self.parents,"Duplicate node parent")
                    self.parents[c]=i
            self.joints={j for s in d.get("skins",[]) for j in s["joints"]}
        def world(self,i,stack=()):
            need(i not in stack,"Cyclic hierarchy")
            if i not in self.cache:
                self.cache[i]=(self.world(self.parents[i],stack+(i,)) if i in self.parents else Matrix.Identity(4))@matrix(self.nodes[i])
            return self.cache[i]
        def path(self,i):
            return (self.path(self.parents[i])+"/" if i in self.parents else "")+self.nodes[i]["name"]
        def find(self,*names):
            for name in names:
                f=[i for i in self.joints if norm(self.nodes[i].get("name",""))==norm(name)]
                if len(f)==1:return f[0]
            raise RuntimeError("Missing unique rig joint: "+str(names))
        def hand(self,side):
            return self.find("handslot."+side,"Weapon."+side,"Fist."+side,"hand."+side,"wrist."+side)
        def position(self,i):return self.world(i).translation
        def body(self):
            l=self.position(self.find("upperarm.l","UpperArm.L","LeftUpperArm"))
            r=self.position(self.find("upperarm.r","UpperArm.R","RightUpperArm"))
            hip=self.position(self.find("hips","pelvis","Body"))
            head=self.position(self.find("head"))
            x=(l-r).normalized();y=head-hip;y=(y-x*y.dot(x)).normalized();z=x.cross(y).normalized()
            need(min(x.length,y.length,z.length)>.99,"Degenerate body orientation")
            return x,y,z,hip,head,(l-r).length
        def hand_frame(self,side):
            anchor=self.hand(side)
            wrist=self.position(self.find("wrist."+side,"Fist."+side,"hand."+side))
            elbow=self.position(self.find("lowerarm."+side,"forearm."+side))
            x,y,z,hip,head,span=self.body()
            axis=(wrist-elbow).normalized()
            up=y-axis*y.dot(axis)
            if up.length<.2:up=z-axis*z.dot(axis)
            up=up.normalized();across=axis.cross(up).normalized()
            need(min(axis.length,up.length,across.length)>.99 and span>1e-6,"Degenerate grip frame")
            frame=Matrix((axis,up,across)).transposed().to_4x4()
            frame.translation=self.position(anchor)
            return anchor,frame,span

    def accessor(d,b,i,n):
        a=d["accessors"][i];v=d["bufferViews"][a["bufferView"]]
        need(a["componentType"]==5126 and a["type"]==("VEC"+str(n)) and "sparse" not in a,"Unsupported float surface attribute")
        stride=v.get("byteStride",4*n);off=v.get("byteOffset",0)+a.get("byteOffset",0);count=a["count"]
        need(count>0 and stride>=4*n and off+(count-1)*stride+4*n<=min(len(b),v.get("byteOffset",0)+v["byteLength"]),"Accessor out of range")
        return [struct.unpack_from("<"+"f"*n,b,off+k*stride) for k in range(count)]
    def triangles(d,ps):
        total=0
        for p in ps:
            need(p.get("mode",4)==4,"Non-triangle surface")
            n=d["accessors"][p.get("indices",p["attributes"]["POSITION"])]["count"]
            need(n>0 and n%3==0,"Bad triangle count")
            total+=n//3
        return total
    def mesh_points(d,b,mesh):
        return [Vector(v) for p in d["meshes"][mesh]["primitives"] for v in prev.positions(d,b,p["attributes"]["POSITION"])]
    def material_textured(m):
        if isinstance(m,dict):
            return any((k.lower().endswith("texture") and isinstance(v,dict) and "index" in v) or material_textured(v) for k,v in m.items())
        return isinstance(m,list) and any(material_textured(v) for v in m)
    def prepare_surface(id):
        d,b=prev.load_glb(glbs[id]);need(not d.get("skins") and not d.get("animations"),"Nonstatic gear: "+id)
        rig=Rig(d);mesh_nodes=[i for i,n in enumerate(rig.nodes) if "mesh" in n]
        need(mesh_nodes,"Missing original mesh: "+id)
        ps=[]
        for i in mesh_nodes:
            m=rig.world(i);linear=m.to_3x3()
            need(linear.determinant()>1e-12,"Reflected/singular donor transform: "+id)
            for p in copy.deepcopy(d["meshes"][rig.nodes[i]["mesh"]]["primitives"]):
                a=p["attributes"];need("POSITION" in a and "material" in p and not p.get("targets"),"Missing original material/geometry")
                need(not any(k.startswith(("JOINTS","WEIGHTS")) for k in a),"Unexpected donor skin")
                # Bake node transform without re-triangulating or replacing art.
                if any(abs(m[r][c]-(1 if r==c else 0))>1e-7 for r in range(4) for c in range(4)):
                    pts=[tuple(m@Vector(v)) for v in prev.positions(d,b,a["POSITION"])]
                    j=prev.append_accessor(d,b,pts,"VEC3");lo,hi=bounds(pts)
                    d["accessors"][j].update(min=list(lo),max=list(hi));a["POSITION"]=j
                    if "NORMAL" in a:
                        nm=linear.inverted().transposed()
                        a["NORMAL"]=prev.append_accessor(d,b,[tuple((nm@Vector(v)).normalized()) for v in accessor(d,b,a["NORMAL"],3)],"VEC3")
                    if "TANGENT" in a:
                        a["TANGENT"]=prev.append_accessor(d,b,[(*tuple((linear@Vector(v[:3])).normalized()),v[3]) for v in accessor(d,b,a["TANGENT"],4)],"VEC4")
                if "TEXCOORD_0" not in a:
                    need(not material_textured(d["materials"][p["material"]]),"Textured gear lacks source UV")
                    a["TEXCOORD_0"]=prev.append_accessor(d,b,[(0.,0.)]*d["accessors"][a["POSITION"]]["count"],"VEC2")
                ps.append(p)
        need(triangles(d,ps)==assets[id]["triangles"],"Original triangle count changed: "+id)
        d["meshes"]=[{"primitives":ps}];d["nodes"]=[{"mesh":0}];d["scenes"]=[{"nodes":[0]}];d["scene"]=0
        lo,hi=bounds(mesh_points(d,b,0))
        need(max(hi-lo)>1e-6,"Degenerate original gear")
        return d,b,lo,hi

    donors={};donor_errors={}
    for id in sorted({a for h in WEAPONS for _,a,_ in loadout(h) if not a.startswith("kaykit_")}):
        try:donors[id]=prepare_surface(id)
        except Exception as e:donor_errors[id]=str(e)
    # Use original KayKit source rig and mesh transforms rather than inventing
    # a universal hand orientation. The exact donor file hash is pinned.
    source_dir=root/"authored-expansion/heroes/addons/kaykit_character_pack_adventures/Characters/gltf"
    sources={}
    def kay_source(a):
        id=a["sourceModel"]
        if id not in sources:
            options=[p for p in source_dir.rglob("*.glb") if p.is_file() and sha(p)==a["sourceSha256"]]
            need(options,"Missing original KayKit donor rig: "+id)
            d,b=prev.load_glb(sorted(options)[0]);sources[id]=(d,b,Rig(d))
        return sources[id]
    def original_kay_surface(asset):
        # Extract the actual named mesh directly from the hash-pinned original
        # character GLB. Its coordinates are already in authored node-local
        # space, so the original node transform is applied exactly once.
        # The separate staged GLB is still independently hash-verified above.
        a=assets[asset];d,b,source=kay_source(a)
        matches=[i for i,n in enumerate(source.nodes) if "mesh" in n and
                 (n.get("name")==a["sourceMesh"] or d["meshes"][n["mesh"]].get("name")==a["sourceMesh"])]
        need(len(matches)==1,"Ambiguous original donor prop: "+asset)
        node=matches[0];n=source.nodes[node]
        need("skin" not in n and not n.get("children"),"Expected independent original rigid prop: "+asset)
        ps=copy.deepcopy(d["meshes"][n["mesh"]]["primitives"])
        need(triangles(d,ps)==a["triangles"],"Original donor triangle count differs from receipt: "+asset)
        indices=set()
        for p in ps:
            attrs=p["attributes"]
            need("POSITION" in attrs and "material" in p and not p.get("targets") and
                 not any(k.startswith(("JOINTS","WEIGHTS")) for k in attrs),"Invalid original rigid prop surface")
            if "TEXCOORD_0" not in attrs:
                need(not material_textured(d["materials"][p["material"]]),"Textured original donor lacks UV")
            indices.update(attrs.values())
            if "indices" in p:indices.add(p["indices"])
        # Copy only the chosen primitive accessors and referenced binary views.
        # Keep the original material/texture table intact so indices and
        # source-authored texture coordinates cannot be misinterpreted.
        ids=sorted(indices);amap={i:j for j,i in enumerate(ids)}
        src={"asset":copy.deepcopy(d["asset"]),"buffers":[{"byteLength":len(b)}],
             "accessors":[copy.deepcopy(d["accessors"][i]) for i in ids]}
        for k in ("images","samplers","textures","materials","extensionsUsed","extensionsRequired"):
            if k in d:src[k]=copy.deepcopy(d[k])
        views={a["bufferView"] for a in src["accessors"] if "bufferView" in a}
        views.update(im["bufferView"] for im in src.get("images",[]) if "bufferView" in im)
        ordered=sorted(views);vmap={i:j for j,i in enumerate(ordered)}
        src["bufferViews"]=[copy.deepcopy(d["bufferViews"][i]) for i in ordered]
        for a in src["accessors"]:
            need("bufferView" in a and "sparse" not in a,"Unsupported original prop accessor")
            a["bufferView"]=vmap[a["bufferView"]]
        for im in src.get("images",[]):
            need("bufferView" in im and "uri" not in im,"External original donor image")
            im["bufferView"]=vmap[im["bufferView"]]
        raw=bytearray(b)
        for p in ps:
            p["attributes"]={k:amap[i] for k,i in p["attributes"].items()}
            if "indices" in p:p["indices"]=amap[p["indices"]]
            if "TEXCOORD_0" not in p["attributes"]:
                p["attributes"]["TEXCOORD_0"]=prev.append_accessor(src,raw,[(0.,0.)]*src["accessors"][p["attributes"]["POSITION"]]["count"],"VEC2")
        src["meshes"]=[{"primitives":ps}];src["nodes"]=[{"mesh":0}]
        return src,raw,node
    for asset in sorted({a for h in WEAPONS for _,a,_ in loadout(h) if a.startswith("kaykit_")}):
        try:donors[asset]=original_kay_surface(asset)
        except Exception as e:donor_errors[asset]=str(e)
    def fit_kay(id,rig,slot,asset,node):
        a=assets[asset];d,b,source=kay_source(a)
        side="L" if slot.startswith("shield") else "R"
        source_anchor,sf,ss=source.hand_frame(side)
        target_anchor,tf,ts=rig.hand_frame(side)
        # The receipt's authored transform must match the source local node.
        t=a["mountTransform"];recorded=matrix({"translation":t["translation"],"rotation":t["rotation"]})
        local=matrix(source.nodes[node])
        need(max(abs(recorded[r][c]-local[r][c]) for r in range(4) for c in range(4))<.001,
             "Original donor mount transform differs from receipt: "+asset)
        ratio=ts/ss
        need(.15<=ratio<=6,"Cross-rig scale exceeds bound: "+id)
        if rig.nodes[target_anchor].get("name","").lower().startswith("handslot") and source.nodes[source_anchor].get("name","").lower().startswith("handslot"):
            # Exact rig family: use its authored relative grip transform.
            source_rel=source.world(source_anchor).inverted()@source.world(node)
            transform=rig.world(target_anchor)@Matrix.Scale(ratio,4)@source_rel
            method="SAME_RIG_AUTHORED_GRIP"
        else:
            transform=tf@Matrix.Scale(ratio,4)@sf.inverted()@source.world(node)
            method="CROSS_RIG_ANATOMICAL_GRIP_CANDIDATE"
        return target_anchor,transform,method

    def fit_quaternius(id,rig,slot,asset,lo,hi):
        x,y,z,hip,head,span=rig.body();extent=hi-lo;center=(hi+lo)*.5
        need(span>1e-5 and min(extent)>1e-8,"Degenerate body or original item envelope")
        if slot.startswith("jewel"):
            # Retain the actual necklace mesh, place its center along the
            # upper chest. Exact neck contact and front orientation require review.
            parent=rig.find("chest","Torso","spine")
            up_axis=max((0,1),key=lambda i:extent[i]) if extent.z<min(extent.x,extent.y) else 1
            need(up_axis==1,"Necklace source upright axis needs review")
            scale=span*.70/max(extent.x,1e-6)
            need(.03<=scale<=30,"Necklace scale exceeds bound")
            frame=Matrix((x,y,z)).transposed().to_4x4()
            anchor=hip+(head-hip)*.68+z*(span*.18)
            transform=Matrix.Translation(anchor)@frame@Matrix.Scale(scale,4)@Matrix.Translation(-center)
            return parent,transform,"CHEST_ENVELOPE_CANDIDATE"
        is_bow="bow_" in asset
        side="L" if is_bow else "R"
        parent,frame,_=rig.hand_frame(side)
        # Actual source geometry is retained. Infer only a provisional long
        # axis and grip from its envelope; mark pose review as mandatory.
        axis=max(range(3),key=lambda i:extent[i])
        long=Vector(tuple(1. if i==axis else 0. for i in range(3)))
        need(extent[axis]>1e-6,"Missing weapon axis")
        desired=y if is_bow else frame.to_3x3().col[0].normalized()
        rotation=long.rotation_difference(desired).to_matrix().to_4x4()
        grip=center.copy()
        if not is_bow:grip[axis]=lo[axis]+extent[axis]*.25
        scale=span*(1.55 if is_bow else 1.45)/extent[axis]
        need(.03<=scale<=30,"Weapon scale exceeds bound")
        transform=Matrix.Translation(rig.position(parent))@rotation@Matrix.Scale(scale,4)@Matrix.Translation(-grip)
        return parent,transform,"SOURCE_ENVELOPE_GRIP_CANDIDATE"

    def prop_inventory(rig,prior_paths):
        props=[]
        for i,n in enumerate(rig.nodes):
            if "mesh" not in n or "skin" in n or rig.path(i) in prior_paths:continue
            # Never automatically deactivate an original body/rig node.
            name=n.get("name","");low=name.lower()
            if any(word in low for word in ("sword","axe","wand","staff","bow","knife","dagger","hammer","shield","spellbook","weapon","mug","throwable","necklace")):
                props.append({"path":rig.path(i),"name":name,"classification":"REVIEW_ORIGINAL_RIGID_PROP"})
        return props

    def verify_hero(folder,id,h,signature=sig):
        r=read(folder/"receipt.json")
        need(r["inputs"]==signature and r["id"]==id and r["mounts"][:8]==h["mounts"] and r["motion"]==h["motion"],"Existing candidate receipt changed")
        for kind in ("full","lod"):need(sha(folder/(kind+".glb"))==r[kind+"Sha256"],"Existing candidate binary changed")
        need(r["lodSha256"]==h["lodSha256"],"LOD drift")
        return r

    def preserve(before,raw_before,after,raw_after):
        for key in ("accessors","bufferViews","meshes","skins","materials","textures","images","samplers","animations"):
            old=before.get(key,[])
            need(after.get(key,[])[:len(old)]==old,"Prior "+key+" changed")
        for i,n in enumerate(before["nodes"]):
            node=copy.deepcopy(after["nodes"][i]);children=n.get("children",[])
            need(node.get("children",[])[:len(children)]==children,"Prior node links changed")
            if "children" in n:node["children"]=children
            else:node.pop("children",None)
            need(node==n,"Prior node changed")
        need(bytes(raw_after[:len(raw_before)])==bytes(raw_before) and after["scenes"]==before["scenes"],"Prior binary/scene changed")

    previous=read(root/PRIOR_OUT/"receipt.json")
    prior_rows={h["id"]:h for h in previous["heroes"]}
    results=[];blocked=[]
    for id in sorted(prev.IDS):
        h=rows[id];folder=target/id
        try:
            if folder.exists():
                r=verify_hero(folder,id,h);results.append(r)
                print("COMBAT_GEAR_REUSED:",id,len(r["mounts"])-8,flush=True);continue
            # Reuse the exact 34 successful V1 mounts rather than rebuild them.
            prior=prior_rows[id]
            prior_folder=root/PRIOR_OUT/("partial-"+id if prior["blocked"] else id)
            actual=verify_hero(prior_folder,id,h,previous["inputs"])
            need(actual==prior,"Prior individual/aggregate receipt differs: "+id)
            bd,bb=prev.load_glb(base/"full"/(id+".glb"))
            d,b=prev.load_glb(prior_folder/"full.glb");preserve(bd,bb,d,b)
            old=copy.deepcopy(d);prefix=bytes(b);rig=Rig(d)
            mounts=copy.deepcopy(prior["mounts"]);originals=copy.deepcopy(prior["originalProps"])
            completed={m["slot"]:m for m in mounts[8:]}
            expected={slot:(asset,twohand) for slot,asset,twohand in loadout(id)}
            need(len(completed)==len(mounts)-8 and all(slot in expected and
                 (m["asset"],m["twoHanded"])==expected[slot] for slot,m in completed.items()),"Prior loadout changed")
            paths={rig.path(i) for i,n in enumerate(rig.nodes) if "mesh" in n}
            need(all(m["path"] in paths for m in mounts),"Prior mount path not found")
            print("COMBAT_GEAR_PRIOR_MOUNTS_PRESERVED:",id,len(completed),flush=True)
            view_cache={};failures=[]
            for slot,asset,twohand in loadout(id):
                if slot in completed:continue
                try:
                    need(asset in donors,donor_errors.get(asset,"Missing source surface"))
                    if asset.startswith("kaykit_"):
                        src,raw,node=donors[asset]
                        parent,transform,method=fit_kay(id,rig,slot,asset,node)
                        method+="_ORIGINAL_MESH_LOCAL"
                    else:
                        src,raw,lo,hi=donors[asset]
                        parent,transform,method=fit_quaternius(id,rig,slot,asset,lo,hi)
                    local=rig.world(parent).inverted()@transform
                    need(all(math.isfinite(v) for v in flat(local)) and local.to_3x3().determinant()>1e-12,"Invalid mounted transform")
                    label="Empire_"+slot
                    need(not any(rig.nodes[c].get("name")==label for c in rig.nodes[parent].get("children",[])),"Duplicate mount node")
                    # Isolate append in a transaction so unsupported geometry
                    # cannot leave half-written primitives or extra views.
                    candidate=copy.deepcopy(d);bb=bytearray(b);cache=copy.copy(view_cache)
                    primitives=prev.append_surface(candidate,bb,src,raw,cache)
                    mi=len(candidate["meshes"]);candidate["meshes"].append({"name":label,"primitives":primitives})
                    ni=len(candidate["nodes"]);candidate["nodes"].append({"name":label,"mesh":mi,"matrix":flat(local)})
                    candidate["nodes"][parent].setdefault("children",[]).append(ni)
                    newrig=Rig(candidate)
                    a=assets[asset]
                    mounts.append({"slot":slot,"path":newrig.path(ni),"kind":"rigid","asset":asset,
                                   "sourceSha256":a["sha256"],"glbSha256":a["glbSha256"],"author":a["author"],
                                   "license":a["license"],"sourceUrl":a["sourceUrl"],"method":method,
                                   "twoHanded":twohand,"visualApproved":False,
                                   **({"originalDonorSha256":a["sourceSha256"],"geometrySource":"PINNED_ORIGINAL_DONOR_MESH"} if asset.startswith("kaykit_") else {})})
                    d,b,rig,view_cache=candidate,bb,newrig,cache
                    print("COMBAT_GEAR_APPENDED:",id,slot,asset,method,flush=True)
                except Exception as e:
                    failures.append({"slot":slot,"asset":asset,"reason":str(e)})
                    print("COMBAT_GEAR_MOUNT_BLOCKED:",id,slot,str(e),flush=True)
            for key in ("accessors","bufferViews","meshes","skins","materials","textures","images","samplers","animations"):
                before=old.get(key,[]);need(d.get(key,[])[:len(before)]==before,"Original "+key+" changed")
            for i,n in enumerate(old["nodes"]):
                after=copy.deepcopy(d["nodes"][i]);children=n.get("children",[])
                need(after.get("children",[])[:len(children)]==children,"Original links changed")
                if "children" in n:after["children"]=children
                else:after.pop("children",None)
                need(after==n,"Original node changed")
            need(bytes(b[:len(prefix)])==prefix and d["scenes"]==old["scenes"],"Original buffer/scene changed")
            with tempfile.TemporaryDirectory(prefix=".combat-gear-",dir=target) as temp:
                out=Path(temp)/"ready";out.mkdir()
                prev.save_glb(out/"full.glb",d,b);shutil.copyfile(base/"lod"/(id+".glb"),out/"lod.glb")
                dd,bb=prev.load_glb(out/"full.glb")
                need(dd["animations"]==old["animations"] and bytes(bb[:len(prefix)])==prefix,"Output readback drift")
                r={"id":id,"inputs":sig,"fullSha256":sha(out/"full.glb"),"lodSha256":sha(out/"lod.glb"),
                   "motion":h["motion"],"mounts":mounts,"originalProps":originals,"blocked":failures,
                   "motionReview":MOTION_REVIEW[id],"visualApproved":False,"nativeGateOpened":False}
                need(r["lodSha256"]==h["lodSha256"],"LOD byte mismatch")
                (out/"receipt.json").write_text(json.dumps(r,indent=2),encoding="utf-8")
                if failures:
                    # Preserve partial outputs in a distinct folder; do not
                    # mistake them for reusable complete hero candidates.
                    partial=target/("partial-"+id)
                    need(not partial.exists(),"Existing partial candidate retained; inspect before retry")
                    os.rename(out,partial)
                else:os.rename(out,folder)
            results.append(r)
        except Exception as e:
            blocked.append({"id":id,"reason":str(e)})
            print("COMBAT_GEAR_HERO_BLOCKED:",id,str(e),flush=True)
    count=sum(len(h["mounts"])-8 for h in results)
    final={"status":"COMBAT_GEAR_GEOMETRY_CANDIDATES_NOT_NATIVE_ROSTER","inputs":sig,"heroes":results,
           "combatMountCount":count,"priorMountCount":104,"preservedV1MountCount":sum(len(prior_rows[h["id"]]["mounts"])-8 for h in results),"cumulativeCandidateMountCount":104+count,
           "blockedHeroes":blocked,"visualApproved":False,"unityVerified":False,"nativeGateOpened":False}
    temp=target/"receipt.tmp";temp.write_text(json.dumps(final,indent=2),encoding="utf-8");os.replace(temp,target/"receipt.json")
    print("COMBAT_GEAR_ASSEMBLY:",count,"of 78;","complete heroes",sum(not x["blocked"] for x in results),flush=True)

if __name__=="__main__":
    if "--worker" in sys.argv:
        i=sys.argv.index("--worker");worker(Path(sys.argv[i+1]).resolve(),Path(sys.argv[i+2]).resolve())
    else:launch()
