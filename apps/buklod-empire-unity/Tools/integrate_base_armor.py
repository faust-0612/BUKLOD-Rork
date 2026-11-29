#!/usr/bin/env python3
"""Integrate the distinct Aelcrit CC-BY base pauldrons without re-fitting V3.

Uses the owner-downloaded GLB and optional original archive. Appends only
licensed source surfaces to the 13 already integrated hero GLBs. A bounded
fit uses the existing advanced shoulder envelope; visual/animation acceptance
and the full native roster are separate. Never alters the verified inputs.
"""
import argparse
import copy
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import zipfile

sys.path.insert(0,str(Path(__file__).resolve().parent))
import integrate_fitted_outfits as prev

AUTHOR="Aelcrit"
URL="https://sketchfab.com/3d-models/shoulder-pads-07626f464049462e8f4863021b682a58"
LICENSE="CC-BY-4.0"
LICENSE_URL="https://creativecommons.org/licenses/by/4.0/"
OUT="authored-base-armor-integrated"
need,sha,read=prev.need,prev.sha,prev.read
def source_info(path,archive):
    d,b=prev.load_glb(path)
    need(d.get("asset",{}).get("version")=="2.0" and not d.get("skins") and not d.get("animations"),"Expected static shoulder armor GLB")
    triangles=0
    for mesh in d["meshes"]:
        for p in mesh["primitives"]:
            need(p.get("mode",4)==4 and "POSITION" in p["attributes"] and "material" in p,"Expected real triangle surfaces/materials")
            n=d["accessors"][p.get("indices",p["attributes"]["POSITION"])]["count"]
            need(n>=3 and n%3==0,"Invalid triangle primitive")
            triangles+=n//3
    need(triangles==792,"Source triangle count differs from published model: "+str(triangles))
    need(all("bufferView" in im and "uri" not in im for im in d.get("images",[])),"Source textures must be embedded")
    result={"title":"Shoulder pads","author":AUTHOR,"sourceUrl":URL,"license":LICENSE,"licenseUrl":LICENSE_URL,
            "sourceSha256":sha(path),"triangles":triangles,"imageCount":len(d.get("images",[])),
            "nodeNames":[n.get("name","") for n in d.get("nodes",[])],
            "materialNames":[m.get("name","") for m in d.get("materials",[])],
            "modifications":"Separated or reflected authored shoulder surfaces as needed; anatomical fitting and rigid attachment to existing hero joints. No generated substitute geometry."}
    if archive and archive.is_file():
        with zipfile.ZipFile(archive) as z:
            files=[i for i in z.infolist() if not i.is_dir()]
            need(len(files)<=1000 and sum(i.file_size for i in files)<=500*1024*1024,"Unexpected archive size")
            result["archiveSha256"]=sha(archive)
            result["archiveEntries"]=[{"name":i.filename,"bytes":i.file_size} for i in files]
            # No extraction and no execution of archive content.
    return result

def inputs(project,path,archive):
    root,motion,preview,rows,fits,sig=prev.inputs(project)
    integrated=root/prev.OUT
    old=prev.verify_output(integrated,sig,rows)
    info=source_info(path,archive)
    signature={"scriptSha256":sha(Path(__file__)),"priorReceiptSha256":sha(integrated/"receipt.json"),
               "previewSha256":sig["previewSha256"],"sourceSha256":info["sourceSha256"],
               "archiveSha256":info.get("archiveSha256")}
    return root,preview,integrated,rows,fits,old,info,signature

def verify(target,old,sig):
    r=read(target/"receipt.json")
    need(r["status"]=="BASE_ARMOR_APPENDED_NOT_NATIVE_ROSTER" and r["inputs"]==sig and
         r["baseArmorMountCount"]==26 and r["mountCount"]==104,"Invalid base armor receipt")
    prior={x["id"]:x for x in old["heroes"]}
    need(len(r["heroes"])==13 and {x["id"] for x in r["heroes"]}==prev.IDS,"Invalid roster")
    for h in r["heroes"]:
        id=h["id"];o=prior[id]
        for kind in ("full","lod"):
            need(sha(target/kind/(id+".glb"))==h[kind+"Sha256"],"Changed output "+id+"/"+kind)
        need(h["lodSha256"]==o["lodSha256"] and h["motion"]==o["motion"] and h["mounts"][:6]==o["mounts"] and
             {(x["slot"],x["side"]) for x in h["mounts"][6:]}=={("armor_base","L"),("armor_base","R")},"Prior output not preserved")
    return r

def launch():
    p=argparse.ArgumentParser()
    p.add_argument("--project",type=Path,default=Path.home()/"BUKLOD-Empire-Local/apps/buklod-empire-unity")
    p.add_argument("--source",type=Path,default=Path.home()/"Downloads/shoulder_pads.glb")
    p.add_argument("--archive",type=Path,default=Path.home()/"Downloads/shoulder_pads.zip")
    p.add_argument("--blender",type=Path,default=Path.home()/"EmpireAssetTools/blender-4.5.17/blender-4.5.17-windows-x64/blender.exe")
    p.add_argument("--self-test",action="store_true")
    a=p.parse_args()
    if a.self_test:
        self_test();return
    project=a.project.resolve();path=a.source.resolve();archive=a.archive.resolve()
    root,preview,integrated,rows,fits,old,info,sig=inputs(project,path,archive)
    print("BASE_ARMOR_SOURCE_VALIDATED:",info["triangles"],info["sourceSha256"],flush=True)
    target=root/OUT
    if target.exists():
        verify(target,old,sig);print("BASE_ARMOR_INTEGRATION_REUSED: 26/26");return
    need(a.blender.is_file(),"Existing Blender executable missing")
    with tempfile.TemporaryDirectory(prefix=".base-armor-",dir=root) as tmp:
        tmp=Path(tmp);out=tmp/"ready";out.mkdir();log=tmp/"blender.log"
        cmd=[str(a.blender),"--background","--disable-autoexec",str(preview/"outfit-fit-preview.blend"),
             "--python-exit-code","20","--python",str(Path(__file__).resolve()),"--","--worker",
             str(project),str(path),str(archive),str(out)]
        with log.open("w",encoding="utf-8") as f:
            proc=subprocess.run(cmd,stdout=f,stderr=subprocess.STDOUT,timeout=1800)
        if proc.returncode:
            text=log.read_text(encoding="utf-8",errors="replace")
            (root/"base-armor-integration-error.log").write_text(text,encoding="utf-8")
            print(text[-18000:]);raise SystemExit("BASE_ARMOR_INTEGRATION_BLOCKED")
        r=verify(out,old,sig)
        shutil.copyfile(log,out/"blender.log")
        need(not target.exists(),"Concurrent output")
        os.rename(out,target)
    for h in r["heroes"]:print("BASE_ARMOR_APPENDED:",h["id"],2)
    print("BASE_ARMOR_INTEGRATION_PASS: 26/26; cumulative outfit mounts 104/104; native gate remains closed")
    print("RECEIPT:",target/"receipt.json")

def scale_for(source,target):
    need(all(math.isfinite(v) and v>1e-8 for v in (*source,*target)),"Degenerate source or shoulder envelope")
    raw=[t/s for s,t in zip(source,target)]
    ref=sorted(raw)[1]
    # Moderate adaptation only, not arbitrary reshaping.
    scales=[min(ref*1.5,max(ref/1.5,v)) for v in raw]
    ext=[s*k for s,k in zip(source,scales)]
    need(all(.70*t<=e<=1.25*t for t,e in zip(target,ext)),
         "Original armor proportions incompatible: source="+str(source)+" target="+str(target)+" ratios="+str(raw))
    return scales,ext

def self_test():
    s,e=scale_for([1,2,1],[2,4,2])
    assert s==[2,2,2] and e==[2,4,2]
    try:scale_for([1,1,1],[1,1,30])
    except RuntimeError:pass
    else:raise AssertionError("Extreme deformation accepted")
    print("BASE_ARMOR_SELF_TEST_PASS")

def worker(project,path,archive,out):
    import bpy
    import bmesh
    from mathutils import Matrix,Vector,Quaternion
    root,preview,integrated,rows,fits,old,info,sig=inputs(project,path,archive)
    need(Path(bpy.data.filepath).resolve()==(preview/"outfit-fit-preview.blend").resolve(),"Wrong V3 scene")
    def bounds(points):
        need(len(points)>=3,"No actual mesh points")
        lo=Vector(tuple(min(p[i] for p in points) for i in range(3)))
        hi=Vector(tuple(max(p[i] for p in points) for i in range(3)))
        need(min(hi-lo)>1e-8,"Degenerate armor extent")
        return lo,hi
    def flat(m):return [m[r][c] for c in range(4) for r in range(4)]
    def mat(n):
        if "matrix" in n:return Matrix(tuple(tuple(n["matrix"][c*4+r] for c in range(4)) for r in range(4)))
        x,y,z,w=n.get("rotation",(0,0,0,1))
        return Matrix.LocRotScale(Vector(n.get("translation",(0,0,0))),Quaternion((w,x,y,z)),Vector(n.get("scale",(1,1,1))))
    C=Matrix(((1,0,0,0),(0,0,1,0),(0,-1,0,0),(0,0,0,1)))
    oldobjs=set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    imported=[o for o in bpy.data.objects if o not in oldobjs]
    need(imported and all(o.type in ("MESH","EMPTY") for o in imported),"Unexpected source object type")
    bpy.context.view_layer.update()
    dep=bpy.context.evaluated_depsgraph_get()
    raw=[]
    for o in imported:
        if o.type!="MESH":continue
        e=o.evaluated_get(dep)
        m=bpy.data.meshes.new_from_object(e,preserve_all_data_layers=True,depsgraph=dep)
        m.transform(e.matrix_world)
        need(len(m.polygons)>0 and len(m.materials)>0 and all(x is not None for x in m.materials),"Missing original armor material")
        raw.append(m)
    for o in imported:bpy.data.objects.remove(o,do_unlink=True)
    need(raw,"No original shoulder mesh")
    for m in raw:m.calc_loop_triangles()
    need(sum(len(m.loop_triangles) for m in raw)==792,"Imported triangle count changed")
    pts=[v.co.copy() for m in raw for v in m.vertices]
    lo,hi=bounds(pts)
    # A bilateral source is split only along a genuinely empty vertical plane.
    # Never cut a face or turn an entire connected two-sided piece into a pad.
    candidates=[]
    for axis in (0,1):
        center=(lo[axis]+hi[axis])*.5;eps=(hi[axis]-lo[axis])*1e-5
        side_faces={s:[] for s in ("L","R")};count={"L":0,"R":0};cross=False
        for m in raw:
            groups={s:[] for s in ("L","R")}
            for f in m.polygons:
                vals=[m.vertices[i].co[axis]-center for i in f.vertices]
                if min(vals)>eps:side="L"
                elif max(vals)<-eps:side="R"
                else:cross=True;break
                groups[side].append(f.index);count[side]+=len(f.vertices)-2
            if cross:break
            for side,indices in groups.items():
                if indices:side_faces[side].append((m,indices))
        if not cross and min(count.values())>0 and max(count.values())/min(count.values())<=1.35:
            candidates.append((axis,side_faces,count))
    need(len(candidates)<=1,"Ambiguous bilateral source axis: "+str([x[0] for x in candidates]))
    if candidates:
        axis,side_faces,counts=candidates[0]
        reflected=False
        print("SOURCE_BILATERAL_PAULDRONS:",axis,counts,flush=True)
    else:
        # Only an actual connected single pad can be reflected. Use welded
        # positions to avoid counting UV seams as disconnected surfaces.
        need(len(raw)==1,"Cannot safely separate source pads; source object bounds="+str((list(lo),list(hi))))
        bm=bmesh.new()
        try:
            bm.from_mesh(raw[0])
            bmesh.ops.remove_doubles(bm,verts=list(bm.verts),dist=max(hi-lo)*1e-6)
            remaining=set(bm.verts);components=0
            while remaining:
                components+=1;stack=[remaining.pop()]
                while stack:
                    v=stack.pop()
                    for e in v.link_edges:
                        other=e.other_vert(v)
                        if other in remaining:remaining.remove(other);stack.append(other)
            need(components==1,"Ambiguous disconnected shoulder geometry; components="+str(components))
        finally:bm.free()
        axis=0;side_faces={"L":[(raw[0],[f.index for f in raw[0].polygons])],"R":[(raw[0],[f.index for f in raw[0].polygons])]}
        reflected=True
        print("SOURCE_UNILATERAL_PAULDRON: original geometry reflected for right side",flush=True)
    rot=Matrix.Identity(4) if axis==0 else Matrix.Rotation(-math.pi/2,4,"Z")
    donors={}
    for side in ("L","R"):
        meshes=[]
        for rawmesh,indices in side_faces[side]:
            m=rawmesh.copy()
            bm=bmesh.new()
            try:
                bm.from_mesh(m);bm.faces.ensure_lookup_table();keep=set(indices)
                bmesh.ops.delete(bm,geom=[f for f in bm.faces if f.index not in keep],context="FACES")
                bmesh.ops.delete(bm,geom=[v for v in bm.verts if not v.link_faces],context="VERTS")
                bm.to_mesh(m)
            finally:bm.free()
            m.transform(rot)
            if reflected and side=="R":
                m.transform(Matrix.Diagonal((-1.,1.,1.,1.)));m.flip_normals()
            m.update();meshes.append(m)
        low,high=bounds([v.co for m in meshes for v in m.vertices])
        center=(low+high)*.5
        ext=list(high-low)
        clones=[]
        try:
            bpy.ops.object.select_all(action="DESELECT")
            for i,m in enumerate(meshes):
                m.transform(Matrix.Translation(-center))
                # Source textures require their original UVs. For a truly
                # solid material, a neutral UV layer is harmless and allows
                # the shared embedded-surface importer to retain its contract.
                if not m.uv_layers:
                    textured=any(mat.use_nodes and any(n.type=="TEX_IMAGE" for n in mat.node_tree.nodes) for mat in m.materials)
                    need(not textured,"Textured source has no UVs")
                    m.uv_layers.new(name="UnusedSolidMaterialUV")
                ob=bpy.data.objects.new("Aelcrit_"+side+"_"+str(i),m)
                bpy.context.scene.collection.objects.link(ob);clones.append(ob)
                ob.select_set(True)
            bpy.context.view_layer.objects.active=clones[0]
            with tempfile.TemporaryDirectory(prefix="base-pauldron-") as tmp:
                p=Path(tmp)/"pad.glb"
                bpy.ops.export_scene.gltf(filepath=str(p),export_format="GLB",use_selection=True,
                    export_animations=False,export_yup=True,export_apply=False)
                d,b=prev.load_glb(p)
            donors[side]=(d,b,ext)
        finally:
            for ob in clones:bpy.data.objects.remove(ob,do_unlink=True)
    results=[]
    for kind in ("full","lod"):(out/kind).mkdir()
    prior={h["id"]:h for h in old["heroes"]}
    for id in sorted(prev.IDS):
        d,b=prev.load_glb(integrated/"full"/(id+".glb"))
        original=copy.deepcopy(d);prefix=bytes(b)
        nodes=d["nodes"];parents={}
        for i,n in enumerate(nodes):
            for c in n.get("children",[]):
                need(c not in parents,"Duplicate parent");parents[c]=i
        cache={}
        def world(i,stack=()):
            need(i not in stack,"Cyclic rig")
            if i not in cache:cache[i]=(world(parents[i],stack+(i,)) if i in parents else Matrix.Identity(4))@mat(nodes[i])
            return cache[i]
        def nodepath(i):
            return (nodepath(parents[i])+"/" if i in parents else "")+nodes[i]["name"]
        joints={j for s in d["skins"] for j in s["joints"]}
        display=bpy.data.objects.get("Review_"+id);col=bpy.data.collections.get("Hero_"+id)
        need(display is not None and col is not None,"Missing exact V3 display")
        arms=[o for o in col.all_objects if o.type=="ARMATURE"]
        need(len(arms)==1,"Missing exact V3 rig")
        arm=arms[0];arm.data.pose_position="REST"
        bpy.context.view_layer.update();inv=display.matrix_world.inverted()
        def norm(s):return "".join(c.lower() for c in s if c.isalnum())
        def point(names):
            for name in names:
                found=[q for q in arm.data.bones if norm(q.name)==norm(name)]
                if len(found)==1:return inv@arm.matrix_world@found[0].head_local
            raise RuntimeError("Missing anatomical landmark: "+str(names))
        hip=point(["Hips","pelvis","Body","Hip"]);head=point(["Head"])
        l=point(["UpperArm.L","upperarm_l","LeftArm","LeftUpperArm"])
        r=point(["UpperArm.R","upperarm_r","RightArm","RightUpperArm"])
        x=(l-r).normalized();y=(head-hip).cross(x).normalized();z=x.cross(y).normalized()
        need(min(x.length,y.length,z.length)>.99,"Invalid anatomical frame")
        frame=Matrix((x,y,z)).transposed().to_4x4()
        def coords(v):return Vector(((v-hip).dot(x),(v-hip).dot(y),(v-hip).dot(z)))
        mounts=copy.deepcopy(prior[id]["mounts"]);view_cache={}
        for side in ("L","R"):
            fit=next(f for f in fits[id]["fits"] if f["slot"]=="armor_advanced" and f["side"]==side)
            need(fit["weightedMount"],"Advanced pad does not attach to a weighted shoulder")
            j=[i for i in joints if nodes[i].get("name")==fit["bone"]]
            need(len(j)==1,"Ambiguous actual shoulder joint");parent=j[0]
            target=[]
            for name in fit["nodes"]:
                ob=bpy.data.objects.get(name)
                need(ob is not None and ob.type=="MESH" and ob.parent==arm and ob.parent_bone==fit["bone"],"Invalid advanced pad evidence")
                target.extend(coords(inv@ob.matrix_world@v.co) for v in ob.data.vertices)
            low,high=bounds(target);center=(high+low)*.5
            src,raw,extent=donors[side]
            target_extent=list(high-low)
            scales,fitted=scale_for(extent,target_extent)
            # Keep the base pad seated against the same lower edge as the
            # verified advanced candidate, not floating above the shoulder.
            center.z=low.z+fitted[2]*.5
            anchor=hip+x*center.x+y*center.y+z*center.z
            transform=Matrix.Translation(anchor)@frame@Matrix.Diagonal((*scales,1.))
            gl=C@transform@C.inverted()
            primitives=prev.append_surface(d,b,src,raw,view_cache)
            label="Empire_armor_base_"+side
            need(not any(nodes[c].get("name")==label for c in nodes[parent].get("children",[])),"Duplicate base armor mount")
            mesh_index=len(d["meshes"]);d["meshes"].append({"name":label,"primitives":primitives})
            i=len(nodes);nodes.append({"name":label,"mesh":mesh_index,"matrix":flat(world(parent).inverted()@gl)})
            nodes[parent].setdefault("children",[]).append(i);parents[i]=parent
            mounts.append({"slot":"armor_base","side":side,"path":nodepath(i),"kind":"rigid",
                "source":"Shoulder pads","sourceSha256":info["sourceSha256"],"author":AUTHOR,"license":LICENSE,
                "sourceUrl":URL,"licenseUrl":LICENSE_URL,"reflected":reflected and side=="R",
                "sourceExtent":extent,"targetExtent":target_extent,"fittedExtent":fitted,"scale":scales,"visualApproved":False})
        for key in ("accessors","bufferViews","meshes","skins","materials","textures","images","samplers","animations"):
            before=original.get(key,[])
            need(d.get(key,[])[:len(before)]==before,"Original "+key+" changed: "+id)
        for i,n in enumerate(original["nodes"]):
            after=copy.deepcopy(nodes[i]);children=n.get("children",[])
            need(after.get("children",[])[:len(children)]==children,"Original node links changed")
            if "children" in n:after["children"]=children
            else:after.pop("children",None)
            need(after==n,"Original node changed")
        need(bytes(b[:len(prefix)])==prefix and original["scenes"]==d["scenes"],"Original geometry buffer/scene changed")
        full=out/"full"/(id+".glb");lod=out/"lod"/(id+".glb")
        prev.save_glb(full,d,b);shutil.copyfile(integrated/"lod"/(id+".glb"),lod)
        dd,bb=prev.load_glb(full)
        need(dd["animations"]==original["animations"] and bytes(bb[:len(prefix)])==prefix and sha(lod)==prior[id]["lodSha256"],"Readback mismatch")
        results.append({"id":id,"fullSha256":sha(full),"lodSha256":sha(lod),"motion":prior[id]["motion"],"mounts":mounts})
        print("BASE_ARMOR_GEOMETRY_APPENDED:",id,2,flush=True)
    receipt={"status":"BASE_ARMOR_APPENDED_NOT_NATIVE_ROSTER","inputs":sig,"source":info,"heroes":results,
             "baseArmorMountCount":sum(len(h["mounts"])-6 for h in results),"mountCount":sum(len(h["mounts"]) for h in results),
             "remainingSlots":["weapon_base","weapon_advanced","shield_base","shield_advanced","jewel_base","jewel_advanced"],
             "nativeGateOpened":False,"visualApproved":False,"unityVerified":False}
    need(receipt["baseArmorMountCount"]==26 and receipt["mountCount"]==104,"Incomplete base armor assembly")
    (out/"receipt.json").write_text(json.dumps(receipt,indent=2),encoding="utf-8")
    (out/"ATTRIBUTION.txt").write_text("Shoulder pads by Aelcrit\n"+URL+"\n"+LICENSE+" "+LICENSE_URL+"\n"+info["modifications"]+"\n",encoding="utf-8")

if __name__=="__main__":
    if "--worker" in sys.argv:
        i=sys.argv.index("--worker");worker(*(Path(x).resolve() for x in sys.argv[i+1:i+5]))
    else:launch()
