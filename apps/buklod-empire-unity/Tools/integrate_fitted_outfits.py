#!/usr/bin/env python3
"""Append the 78 verified V3 outfit mounts to the actual hero GLBs.

Run with Python 3.12 on the owner workstation. Uses existing Blender,
packed V3 scene, source and motion receipts; no downloads or re-fitting.
Output remains isolated until distinct armor/weapon/accessory tiers are
integrated and independently verified. Never creates an approval manifest.
"""
import argparse
import copy
import hashlib
import json
import math
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile

IDS=set("phan quin van christian lhen ace ellusur jawo mitch niel angel vhen trudice".split())
SLOTS={(s,d) for s in ("armor_advanced","boots_base","boots_advanced") for d in ("L","R")}
OUT="authored-outfit-integrated"
def need(ok,msg):
    if not ok: raise RuntimeError(msg)
def sha(p):
    with p.open("rb") as f: return hashlib.file_digest(f,"sha256").hexdigest()
def read(p): return json.loads(p.read_text(encoding="utf-8-sig"))
def load_glb(p):
    raw=p.read_bytes()
    need(len(raw)>=28 and struct.unpack_from("<4sII",raw)==(b"glTF",2,len(raw)),"Invalid GLB: "+str(p))
    chunks={}
    off=12
    while off<len(raw):
        n,t=struct.unpack_from("<I4s",raw,off);off+=8
        need(n%4==0 and off+n<=len(raw) and t not in chunks,"Invalid GLB chunk")
        chunks[t]=raw[off:off+n];off+=n
    need(set(chunks)=={b"JSON",b"BIN\0"},"Expected embedded GLB")
    d=json.loads(chunks[b"JSON"]);b=chunks[b"BIN\0"]
    need(len(d["buffers"])==1 and "uri" not in d["buffers"][0] and d["buffers"][0]["byteLength"]<=len(b),"External GLB buffer")
    return d,bytearray(b)
def save_glb(p,d,b):
    d["buffers"][0]["byteLength"]=len(b)
    j=json.dumps(d,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
    j+=b" "*(-len(j)%4)
    b=bytes(b)+b"\0"*(-len(b)%4)
    p.write_bytes(struct.pack("<4sII",b"glTF",2,len(j)+len(b)+28)+
        struct.pack("<I4s",len(j),b"JSON")+j+struct.pack("<I4s",len(b),b"BIN\0")+b)
def inputs(project):
    sys.path.insert(0,str(Path(__file__).resolve().parent))
    from stage_authored_outfit_sources import verify_staged
    root=project/"Tools/ReviewOutput"
    src=root/"authored-outfit-sources/c3468b18871cc8c8"
    verify_staged(src)
    motion=root/"authored-motion-candidates"
    preview=root/"authored-outfit-fit-preview-v3"
    m=read(motion/"receipt.json");f=read(preview/"receipt.json")
    need(m["status"]=="MOTION_CANDIDATES_ONLY_NOT_RELEASE_APPROVED" and f["status"]=="OUTFIT_FIT_CANDIDATES_NOT_VISUALLY_APPROVED","Unexpected input status")
    need(f["candidateCount"]==78 and not f["sourceErrors"] and len(f["heroes"])==13,"Incomplete V3 fit receipt")
    need(f["inputs"]["outfitReceiptSha256"]==sha(src/"receipt.json") and f["inputs"]["motionReceiptSha256"]==sha(motion/"receipt.json"),"V3 input receipt mismatch")
    need(sha(preview/"outfit-fit-preview.blend")==f["previewSha256"],"V3 preview bytes changed")
    rows={x["id"]:x for x in m["heroes"]}
    fits={x["id"]:x for x in f["heroes"]}
    need(set(rows)==set(fits)==IDS and len(m["heroes"])==13,"Incomplete hero set")
    seen=set()
    for id,row in rows.items():
        need(len(row["motion"])==12 and len({x["slot"] for x in row["motion"]})==12 and len({x["sourceClip"] for x in row["motion"]})==12,"Bad motion map: "+id)
        for kind in ("full","lod"):
            need(sha(motion/kind/(id+".glb"))==row[kind+"Sha256"],"Changed original "+id+"/"+kind)
        fit=fits[id]
        need(not fit["blocked"] and len(fit["fits"])==6 and {(x["slot"],x["side"]) for x in fit["fits"]}==SLOTS,"Missing fit pair: "+id)
        for x in fit["fits"]:
            need(x["nodes"] and not seen.intersection(x["nodes"]),"Duplicate preview nodes")
            seen.update(x["nodes"])
            p=src/x["source"]
            need(p.parent==src and sha(p)==x["sourceSha256"],"Changed source garment")
    sig={"scriptSha256":sha(Path(__file__)), "motionReceiptSha256":sha(motion/"receipt.json"),
         "outfitReceiptSha256":sha(src/"receipt.json"),"v3ReceiptSha256":sha(preview/"receipt.json"),
         "previewSha256":f["previewSha256"]}
    return root,motion,preview,rows,fits,sig
def verify_output(path,sig,rows):
    r=read(path/"receipt.json")
    need(r["status"]=="OUTFIT_MOUNTS_APPENDED_NOT_NATIVE_ROSTER" and r["inputs"]==sig and r["mountCount"]==78,"Invalid output receipt")
    need({x["id"] for x in r["heroes"]}==IDS and len(r["heroes"])==13,"Incomplete output receipt")
    for x in r["heroes"]:
        for kind in ("full","lod"):
            need(sha(path/kind/(x["id"]+".glb"))==x[kind+"Sha256"],"Output bytes changed")
        need(x["lodSha256"]==rows[x["id"]]["lodSha256"] and x["motion"]==rows[x["id"]]["motion"],"LOD or action map changed")
    return r
def launch():
    p=argparse.ArgumentParser()
    p.add_argument("--project",type=Path,default=Path.home()/"BUKLOD-Empire-Local/apps/buklod-empire-unity")
    p.add_argument("--blender",type=Path,default=Path.home()/"EmpireAssetTools/blender-4.5.17/blender-4.5.17-windows-x64/blender.exe")
    p.add_argument("--self-test",action="store_true")
    a=p.parse_args()
    if a.self_test:
        self_test();return
    project=a.project.resolve()
    root,motion,preview,rows,fits,sig=inputs(project)
    target=root/OUT
    if target.exists():
        verify_output(target,sig,rows)
        print("OUTFIT_INTEGRATION_REUSED: 78/78")
        return
    need(a.blender.is_file(),"Existing Blender executable missing")
    with tempfile.TemporaryDirectory(prefix=".outfit-integrate-",dir=root) as temp:
        out=Path(temp)/"ready";out.mkdir()
        log=Path(temp)/"blender.log"
        command=[str(a.blender),"--background","--disable-autoexec",str(preview/"outfit-fit-preview.blend"),
                 "--python-exit-code","20","--python",str(Path(__file__).resolve()),"--",
                 "--worker",str(project),str(out)]
        with log.open("w",encoding="utf-8") as f:
            proc=subprocess.run(command,stdout=f,stderr=subprocess.STDOUT,timeout=1800)
        if proc.returncode:
            msg=log.read_text(encoding="utf-8",errors="replace")
            (root/"outfit-integration-error.log").write_text(msg,encoding="utf-8")
            print(msg[-18000:])
            raise SystemExit("OUTFIT_INTEGRATION_BLOCKED")
        r=verify_output(out,sig,rows)
        shutil.copyfile(log,out/"blender.log")
        need(not target.exists(),"Concurrent integration output")
        os.rename(out,target)
    for h in r["heroes"]:
        print("HERO_OUTFIT_MOUNTS_APPENDED:",h["id"],len(h["mounts"]))
    print("OUTFIT_GEOMETRY_INTEGRATION_PASS: 78/78; native gate remains closed")
    print("RECEIPT:",target/"receipt.json")

def append_accessor(d,b,values,kind,component=5126):
    dims={"SCALAR":1,"VEC2":2,"VEC3":3,"VEC4":4,"MAT4":16}[kind]
    fmt={5126:"f",5123:"H"}[component]
    need(values and all(len(row)==dims and all(math.isfinite(v) for v in row) for row in values),"Bad appended accessor")
    b.extend(b"\0"*(-len(b)%4));offset=len(b)
    payload=b"".join(struct.pack("<"+fmt*dims,*v) for v in values)
    b.extend(payload)
    views=d.setdefault("bufferViews",[]);i=len(views)
    views.append({"buffer":0,"byteOffset":offset,"byteLength":len(payload)})
    a=d.setdefault("accessors",[]);idx=len(a)
    a.append({"bufferView":i,"componentType":component,"count":len(values),"type":kind})
    return idx
def positions(d,b,i):
    a=d["accessors"][i];v=d["bufferViews"][a["bufferView"]]
    need(a["componentType"]==5126 and a["type"]=="VEC3" and "sparse" not in a,"Unsupported exported POSITION")
    stride=v.get("byteStride",12);off=v.get("byteOffset",0)+a.get("byteOffset",0)
    n=a["count"]
    need(n>0 and stride>=12 and off+(n-1)*stride+12<=min(len(b),v.get("byteOffset",0)+v["byteLength"]),"Position buffer range")
    return [struct.unpack_from("<3f",b,off+k*stride) for k in range(n)]
def remap_textures(obj,offset):
    if isinstance(obj,dict):
        for k,v in obj.items():
            if k.lower().endswith("texture") and isinstance(v,dict) and "index" in v:
                v["index"]+=offset
            remap_textures(v,offset)
    elif isinstance(obj,list):
        for v in obj: remap_textures(v,offset)

def append_surface(dst,buf,src,raw,view_cache):
    """Append static exported material/geometry; no donor nodes/skins/animations."""
    need(not src.get("skins") and not src.get("animations"),"Unexpected donor rig or animations")
    allowed={"KHR_materials_unlit","KHR_materials_specular","KHR_materials_ior","KHR_materials_clearcoat","KHR_materials_transmission","KHR_materials_emissive_strength","KHR_texture_transform","KHR_materials_sheen","KHR_materials_volume","KHR_materials_anisotropy"}
    ext=set(src.get("extensionsUsed",[]))|set(src.get("extensionsRequired",[]))
    need(ext<=allowed and not src.get("extensions"),"Unsupported donor extension: "+str(ext-allowed))
    offsets={k:len(dst.get(k,[])) for k in ("bufferViews","accessors","images","samplers","textures","materials")}
    b=buf
    # Copy referenced views only. Reuse exact byte-identical donor views
    # within each hero so both shoulders/boots share the original textures.
    view_map={}
    for i,v in enumerate(copy.deepcopy(src.get("bufferViews",[]))):
        need(v.get("buffer")==0 and not v.get("extensions"),"Unsupported donor buffer view")
        off=v.get("byteOffset",0);length=v["byteLength"]
        need(off>=0 and length>0 and off+length<=len(raw),"Invalid donor buffer view")
        payload=raw[off:off+length]
        meta={k:x for k,x in v.items() if k not in ("buffer","byteOffset","name")}
        key=(hashlib.sha256(payload).digest(),json.dumps(meta,sort_keys=True))
        hit=view_cache.get(key)
        if hit is not None:
            previous=dst["bufferViews"][hit];start=previous.get("byteOffset",0)
            need(b[start:start+length]==payload,"View cache mismatch")
            view_map[i]=hit
            continue
        b.extend(b"\0"*(-len(b)%4));v["byteOffset"]=len(b);b.extend(payload)
        views=dst.setdefault("bufferViews",[])
        view_map[i]=len(views);view_cache[key]=len(views);views.append(v)
    for a in copy.deepcopy(src.get("accessors",[])):
        need("bufferView" in a and "sparse" not in a and not a.get("extensions"),"Unsupported donor accessor")
        a["bufferView"]=view_map[a["bufferView"]]
        dst.setdefault("accessors",[]).append(a)
    for im in copy.deepcopy(src.get("images",[])):
        need("bufferView" in im and "uri" not in im,"External donor texture")
        im["bufferView"]=view_map[im["bufferView"]]
        dst.setdefault("images",[]).append(im)
    dst.setdefault("samplers",[]).extend(copy.deepcopy(src.get("samplers",[])))
    for t in copy.deepcopy(src.get("textures",[])):
        need("source" in t and not t.get("extensions"),"Unsupported donor texture")
        t["source"]+=offsets["images"]
        if "sampler" in t:t["sampler"]+=offsets["samplers"]
        dst.setdefault("textures",[]).append(t)
    for m in copy.deepcopy(src.get("materials",[])):
        remap_textures(m,offsets["textures"])
        dst.setdefault("materials",[]).append(m)
    primitives=[]
    for node in src["nodes"]:
        need("mesh" in node and not node.get("children") and "skin" not in node and
             node.get("translation",[0,0,0])==[0,0,0] and node.get("rotation",[0,0,0,1])==[0,0,0,1] and
             node.get("scale",[1,1,1])==[1,1,1] and "matrix" not in node,"Donor mesh must be baked to model space")
        for p in copy.deepcopy(src["meshes"][node["mesh"]]["primitives"]):
            need(p.get("mode",4)==4 and "material" in p and not p.get("extensions") and not p.get("targets"),"Unsupported surface primitive")
            need("POSITION" in p["attributes"] and "TEXCOORD_0" in p["attributes"] and not any(k.startswith(("JOINTS","WEIGHTS")) for k in p["attributes"]),"Missing UV or unexpected donor skin")
            p["attributes"]={k:v+offsets["accessors"] for k,v in p["attributes"].items()}
            if "indices" in p:p["indices"]+=offsets["accessors"]
            p["material"]+=offsets["materials"]
            primitives.append(p)
    need(primitives,"No exported material-bearing surfaces")
    for key in ("extensionsUsed","extensionsRequired"):
        if src.get(key):dst[key]=sorted(set(dst.get(key,[]))|set(src[key]))
    return primitives
def v3_target_groups(groups,foot,shin,label):
    # V3 copies an evaluated source mesh (including custom deform layers)
    # and appends exactly two target groups in foot/shin order. Blender can
    # preserve donor group names and suffix newly added colliding names.
    # Identify the appended pair, not all names on the copied mesh.
    ordered=sorted(groups)
    def matches(actual,wanted):
        return actual==wanted or (actual.startswith(wanted+".") and
                                  actual[len(wanted)+1:].isdigit())
    need(len(ordered)>=2 and len({i for i,_ in ordered})==len(ordered),
         "Missing V3 group pair: "+label+" "+str(ordered))
    fi,fn=ordered[-2];si,sn=ordered[-1]
    need(fi!=si and matches(fn,foot) and matches(sn,shin),
         "Unexpected appended V3 group pair: "+label+" "+str(ordered))
    return fi,si,len(ordered)-2

def verify_v3_vertex(weights,foot,shin,t,label):
    # Reject missing/incorrect target weights rather than simply accepting
    # a different group count. Donor weights are not exported or rebound.
    a=weights.get(foot,0.);b=weights.get(shin,0.)
    need(all(math.isfinite(x) and 0<=x<=1 for x in (a,b,t)) and
         abs(a-(1-t))<.0002 and abs(b-t)<.0002 and abs(a+b-1)<.0002,
         "V3 target weight mismatch: "+label+" expected="+str((1-t,t))+
         " actual="+str((a,b)))
    return sum(1 for i,w in weights.items() if i not in (foot,shin) and w>1e-6)

def self_test():
    # Tests exercise byte-preserving accessor append and index rebasing;
    # actual Blender and Unity tests are separate.
    d={"buffers":[{"byteLength":0}]};b=bytearray()
    i=append_accessor(d,b,[(1.,2.,3.),(4.,5.,6.)],"VEC3")
    assert positions(d,b,i)==[(1.,2.,3.),(4.,5.,6.)]
    j=append_accessor(d,b,[(0,1,0,0)],"VEC4",5123)
    assert d["accessors"][j]["componentType"]==5123
    m={"pbrMetallicRoughness":{"baseColorTexture":{"index":2}},"extensions":{"KHR_materials_clearcoat":{"clearcoatTexture":{"index":1}}}}
    remap_textures(m,3)
    assert m["pbrMetallicRoughness"]["baseColorTexture"]["index"]==5
    assert m["extensions"]["KHR_materials_clearcoat"]["clearcoatTexture"]["index"]==4
    with tempfile.TemporaryDirectory() as tmp:
        p=Path(tmp)/"test.glb";save_glb(p,d,b);dd,bb=load_glb(p)
        assert positions(dd,bb,i)==[(1.,2.,3.),(4.,5.,6.)]
    donor={"nodes":[{"mesh":0}],"meshes":[{"primitives":[{"attributes":{"POSITION":0,"TEXCOORD_0":1},"material":0}]}],
           "buffers":[{"byteLength":36}],"bufferViews":[{"buffer":0,"byteOffset":0,"byteLength":36}],
           "accessors":[{"bufferView":0,"componentType":5126,"count":3,"type":"VEC3"},
                        {"bufferView":0,"componentType":5126,"count":3,"type":"VEC2"}],
           "materials":[{}]}
    cache={};payload=bytearray(36);first=append_surface(d,b,donor,payload,cache);size=len(b)
    second=append_surface(d,b,donor,payload,cache)
    assert len(b)==size and first[0]["attributes"]["POSITION"]!=second[0]["attributes"]["POSITION"]
    assert d["accessors"][first[0]["attributes"]["POSITION"]]["bufferView"]==d["accessors"][second[0]["attributes"]["POSITION"]]["bufferView"]
    assert v3_target_groups([(0,"Foot.L"),(1,"LowerLeg.L")],"Foot.L","LowerLeg.L","plain")== (0,1,0)
    assert v3_target_groups([(0,"Foot.L"),(1,"Donor"),(2,"Foot.L.001"),(3,"LowerLeg.L")],"Foot.L","LowerLeg.L","copied")== (2,3,2)
    assert verify_v3_vertex({0:.8,2:.25,3:.75},2,3,.75,"copied")==1
    assert verify_v3_vertex({2:1.0},2,3,0.,"endpoint")==0
    for groups in ([(0,"Donor"),(1,"Foot.L")],[(0,"LowerLeg.L"),(1,"Foot.L")]):
        try:v3_target_groups(groups,"Foot.L","LowerLeg.L","negative")
        except RuntimeError:pass
        else:raise AssertionError("Incorrect group pair accepted")
    try:verify_v3_vertex({2:.2,3:.7},2,3,.75,"negative")
    except RuntimeError:pass
    else:raise AssertionError("Incorrect target weights accepted")
    print("OUTFIT_INTEGRATION_SELF_TEST_PASS")
def worker(project,out):
    import bpy
    from mathutils import Matrix,Vector,Quaternion
    root,motion,preview,rows,fits,sig=inputs(project)
    need(Path(bpy.data.filepath).resolve()==(preview/"outfit-fit-preview.blend").resolve(),"Wrong loaded V3 scene")
    for kind in ("full","lod"): (out/kind).mkdir()
    results=[]
    def matrix(n):
        if "matrix" in n:
            return Matrix(tuple(tuple(n["matrix"][c*4+r] for c in range(4)) for r in range(4)))
        t=Vector(n.get("translation",(0,0,0)));x,y,z,w=n.get("rotation",(0,0,0,1))
        return Matrix.LocRotScale(t,Quaternion((w,x,y,z)),Vector(n.get("scale",(1,1,1))))
    def flat(m):return [m[r][c] for c in range(4) for r in range(4)]
    def gl(v):return Vector((v.x,v.z,-v.y))
    for id in sorted(IDS):
        d,b=load_glb(motion/"full"/(id+".glb"))
        original=copy.deepcopy(d);prefix=bytes(b)
        nodes=d["nodes"];parents={}
        for i,n in enumerate(nodes):
            for c in n.get("children",[]):
                need(c not in parents,"Duplicate rig parent");parents[c]=i
        cache={}
        def world(i,stack=()):
            need(i not in stack,"Cyclic rig")
            if i not in cache:cache[i]=(world(parents[i],stack+(i,)) if i in parents else Matrix.Identity(4))@matrix(nodes[i])
            return cache[i]
        joints={j for s in d["skins"] for j in s["joints"]}
        def joint(name):
            found=[i for i in joints if nodes[i].get("name")==name]
            need(len(found)==1,id+": ambiguous imported joint "+name)
            return found[0]
        def path(i):
            return (path(parents[i])+"/" if i in parents else "")+nodes[i]["name"]
        display=bpy.data.objects.get("Review_"+id)
        collection=bpy.data.collections.get("Hero_"+id)
        need(display is not None and collection is not None,"Missing review display")
        arms=[o for o in collection.all_objects if o.type=="ARMATURE"]
        need(len(arms)==1,"Unexpected review rig count")
        arm=arms[0]
        arm.data.pose_position="REST"
        bpy.context.view_layer.update()
        inv=display.matrix_world.inverted()
        def norm(s):return "".join(c.lower() for c in s if c.isalnum())
        def landmark(names):
            for name in names:
                found=[x for x in arm.data.bones if norm(x.name)==norm(name)]
                if len(found)==1:return inv@arm.matrix_world@found[0].head_local
            raise RuntimeError("Missing landmark "+str(names))
        hip=landmark(["Hips","pelvis","Body","Hip"])
        head=landmark(["Head"])
        left=landmark(["UpperArm.L","upperarm_l","LeftArm","LeftUpperArm"])
        right=landmark(["UpperArm.R","upperarm_r","RightArm","RightUpperArm"])
        x=(left-right).normalized();z=x.cross(head-hip).normalized();up=z.cross(x).normalized()
        need(up.length>.99,"Invalid hero anatomical frame")
        origin_gl,up_gl=gl(hip),gl(up)
        mounts=[]
        view_cache={}
        for f in fits[id]["fits"]:
            slot,side=f["slot"],f["side"]
            evidence=f["fitEvidence"];skinned=bool(evidence.get("requiresSkinnedGearIntegration"))
            foot=joint(f["bone"])
            shin=joint(evidence["shinBone"]) if skinned else None
            source_objects=[]
            for name in f["nodes"]:
                obj=bpy.data.objects.get(name)
                need(obj is not None and obj.type=="MESH" and obj.parent==arm and obj.get("candidate_only") and obj.get("original_source")==f["source"],"Unexpected fitted object: "+name)
                source_objects.append(obj)
            clones=[]
            try:
                bpy.ops.object.select_all(action="DESELECT")
                for obj in source_objects:
                    mesh=obj.data.copy()
                    mesh.transform(inv@obj.matrix_world)
                    if skinned:
                        label=id+"/"+slot+"/"+side+"/"+obj.name
                        need(obj.get("skinned_candidate") and any(m.type=="ARMATURE" and m.object==arm and m.use_vertex_groups for m in obj.modifiers),
                             "Missing actual V3 skinned candidate: "+label)
                        groups=[(g.index,g.name) for g in obj.vertex_groups]
                        fi,si,donors=v3_target_groups(groups,f["bone"],evidence["shinBone"],label)
                        ankle=evidence["ankleHeight"];width=max((evidence["cuffHeight"]-ankle)*.5,1e-6)
                        inherited=0
                        for old,v in zip(obj.data.vertices,mesh.vertices):
                            t=max(0.,min(1.,((v.co-hip).dot(up)-ankle)/width));t=t*t*(3-2*t)
                            inherited+=verify_v3_vertex({g.group:g.weight for g in old.groups},fi,si,t,label)
                        print("V3_BOOT_TARGET_WEIGHTS_VERIFIED:",label,"vertices",len(mesh.vertices),
                              "inherited_groups",donors,"excluded_donor_influences",inherited,flush=True)
                    clone=bpy.data.objects.new("Export_"+obj.name,mesh)
                    bpy.context.scene.collection.objects.link(clone)
                    clones.append(clone)
                    # A geometry-only donor must not carry source or preview
                    # deform groups. Rebind only the verified two weights
                    # to the original GLB joint indices below.
                    clone.vertex_groups.clear()
                    clone.matrix_world=Matrix.Identity(4);clone.select_set(True)
                bpy.context.view_layer.objects.active=clones[0]
                with tempfile.TemporaryDirectory(prefix="empire-surface-") as tmp:
                    p=Path(tmp)/"surface.glb"
                    bpy.ops.export_scene.gltf(filepath=str(p),export_format="GLB",use_selection=True,
                        export_animations=False,export_yup=True,export_apply=False)
                    src,raw=load_glb(p)
                    primitives=append_surface(d,b,src,raw,view_cache)
            finally:
                for clone in clones:
                    mesh=clone.data;bpy.data.objects.remove(clone,do_unlink=True)
                    if mesh.users==0:bpy.data.meshes.remove(mesh)
            label="Empire_"+slot+"_"+side
            mesh_index=len(d["meshes"])
            node={"name":label,"mesh":mesh_index}
            if skinned:
                # Preserve the original rest rig. Vertices were exported in
                # original glTF scene space; use exact inverse world binds.
                # Keep the original scene root count unchanged.
                root_joint=foot
                while root_joint in parents:root_joint=parents[root_joint]
                parent=root_joint
                node["matrix"]=flat(world(parent).inverted())
                skin_index=len(d["skins"]);node["skin"]=skin_index
                ibm=append_accessor(d,b,[flat(world(j).inverted()) for j in (foot,shin)],"MAT4")
                d["skins"].append({"name":label+"_skin","joints":[foot,shin],"inverseBindMatrices":ibm})
                used_foot=used_shin=False
                for p in primitives:
                    pts=positions(d,b,p["attributes"]["POSITION"])
                    weights=[]
                    for v in pts:
                        y=(Vector(v)-origin_gl).dot(up_gl)
                        t=max(0.,min(1.,(y-ankle)/width));t=t*t*(3-2*t)
                        used_foot|=t<.99;used_shin|=t>.01
                        weights.append((1-t,t,0.,0.))
                    p["attributes"]["JOINTS_0"]=append_accessor(d,b,[(0,1,0,0)]*len(pts),"VEC4",5123)
                    p["attributes"]["WEIGHTS_0"]=append_accessor(d,b,weights,"VEC4")
                need(used_foot and used_shin,"Missing boot deformation influences")
            else:
                parent=foot
                node["matrix"]=flat(world(parent).inverted())
            need(not any(nodes[c].get("name")==label for c in nodes[parent].get("children",[])),"Duplicate gear name")
            d["meshes"].append({"name":label,"primitives":primitives})
            i=len(nodes);nodes.append(node);nodes[parent].setdefault("children",[]).append(i);parents[i]=parent
            mounts.append({"slot":slot,"side":side,"path":path(i),"kind":"skinned" if skinned else "rigid",
                          "source":f["source"],"sourceSha256":f["sourceSha256"],
                          "visualApproved":False})
        # Every original accessor, mesh, skin, material, animation and raw
        # buffer byte must remain intact. Only append new geometry and links.
        for key in ("accessors","bufferViews","meshes","skins","materials","textures","images","samplers","animations"):
            before=original.get(key,[])
            need(d.get(key,[])[:len(before)]==before,id+": original "+key+" changed")
        for i,n in enumerate(original["nodes"]):
            after=copy.deepcopy(nodes[i]);old_children=n.get("children",[])
            need(after.get("children",[])[:len(old_children)]==old_children,"Original children changed")
            if "children" in n:after["children"]=old_children
            else:after.pop("children",None)
            need(after==n,"Original node changed")
        need(bytes(b[:len(prefix)])==prefix and d["scenes"]==original["scenes"],"Original buffer/scene changed")
        full=out/"full"/(id+".glb");lod=out/"lod"/(id+".glb")
        save_glb(full,d,b);shutil.copyfile(motion/"lod"/(id+".glb"),lod)
        dd,bb=load_glb(full)
        need(dd["animations"]==original["animations"] and bytes(bb[:len(prefix)])==prefix and sha(lod)==rows[id]["lodSha256"],"Output readback mismatch")
        results.append({"id":id,"fullSha256":sha(full),"lodSha256":sha(lod),"motion":rows[id]["motion"],"mounts":mounts})
        print("OUTFIT_SURFACES_APPENDED:",id,len(mounts),flush=True)
    result={"status":"OUTFIT_MOUNTS_APPENDED_NOT_NATIVE_ROSTER","inputs":sig,"heroes":results,"mountCount":sum(len(x["mounts"]) for x in results),"nativeGateOpened":False,
            "remainingSlots":["armor_base_L","armor_base_R","weapon_base","weapon_advanced","shield_base","shield_advanced","jewel_base","jewel_advanced"],
            "visualApproved":False,"unityVerified":False}
    need(result["mountCount"]==78,"Incomplete outfit integration")
    (out/"receipt.json").write_text(json.dumps(result,indent=2),encoding="utf-8")
if __name__=="__main__":
    if "--worker" in sys.argv:
        i=sys.argv.index("--worker");worker(Path(sys.argv[i+1]).resolve(),Path(sys.argv[i+2]).resolve())
    else:launch()
