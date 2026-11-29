#!/usr/bin/env python3
"""Fit original CC0 outfit geometry to the audited hero rigs for visual review.

Runs in the installed Blender (no download). Creates ONE isolated .blend
review scene, with original hero assets, actual material-bearing boot and
pauldron surfaces, and exact bone attachment candidates. Does not change the
13 motion GLBs, source parts, native manifest, game scene, or APK.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

IDS = set("phan quin van christian lhen ace ellusur jawo mitch niel angel vhen trudice".split())
PIN = "c3468b18871cc8c8"
STAGE = "authored-outfit-fit-preview-v1"
MOTION = "authored-motion-candidates"
SLOTS = ("armor_advanced", "boots_base", "boots_advanced")
SIDES = ("L", "R")

def read_json(p):
    return json.loads(p.read_text(encoding="utf-8-sig"))

def sha(p):
    with p.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def need(ok, reason):
    if not ok:
        raise RuntimeError(reason)

def inputs(project):
    # Blender --python does not guarantee the script directory is on sys.path.
    tools_dir = str(Path(__file__).resolve().parent)
    if tools_dir not in sys.path:
        sys.path.insert(0, tools_dir)
    from stage_authored_outfit_sources import verify_staged
    root = project / "Tools" / "ReviewOutput"
    src = root / "authored-outfit-sources" / PIN
    outfit = verify_staged(src)
    motions = root / MOTION
    receipt = read_json(motions / "receipt.json")
    rows = {x["id"]: x for x in receipt["heroes"]}
    need(receipt["status"] == "MOTION_CANDIDATES_ONLY_NOT_RELEASE_APPROVED" and set(rows) == IDS and len(receipt["heroes"]) == 13, "Unexpected motion receipt")
    for id, row in rows.items():
        need(len(row["motion"]) == 12 and len({x["slot"] for x in row["motion"]}) == 12 and len({x["sourceClip"] for x in row["motion"]}) == 12, id + " motion bindings")
        for kind in ("full", "lod"):
            need(sha(motions / kind / (id + ".glb")) == row[kind + "Sha256"], id + " changed " + kind)
    return root, src, motions, rows, {"outfitReceiptSha256": sha(src / "receipt.json"), "motionReceiptSha256": sha(motions / "receipt.json"), "scriptSha256": sha(Path(__file__))}

def safe_result(dest, signature):
    r = read_json(dest / "receipt.json")
    need(r["inputs"] == signature and r["status"] == "OUTFIT_FIT_CANDIDATES_NOT_VISUALLY_APPROVED", "Existing preview differs; preserve it and use a new review directory")
    need(sha(dest / "outfit-fit-preview.blend") == r["previewSha256"], "Existing review scene changed")
    return r

def launch():
    p = argparse.ArgumentParser()
    p.add_argument("--project", type=Path, default=Path.home() / "BUKLOD-Empire-Local/apps/buklod-empire-unity")
    p.add_argument("--blender", type=Path, default=Path.home() / "EmpireAssetTools/blender-4.5.17/blender-4.5.17-windows-x64/blender.exe")
    a = p.parse_args()
    project = a.project.resolve()
    root, src, motions, rows, signature = inputs(project)
    target = root / STAGE
    if target.exists():
        r = safe_result(target, signature)
        print("OUTFIT_FIT_PREVIEW_REUSED:", r["candidateCount"], "of 78")
        print("REPORT:", target / "receipt.json")
        return
    need(a.blender.is_file(), "Existing Blender not found: " + str(a.blender))
    with tempfile.TemporaryDirectory(prefix=".outfit-fit-", dir=root) as tmp:
        out = Path(tmp) / "ready"
        out.mkdir()
        command = [str(a.blender), "--background", "--factory-startup", "--disable-autoexec",
                   "--python-exit-code", "20", "--python", str(Path(__file__).resolve()), "--",
                   "--fit-worker", str(project), str(out)]
        # Avoid paid builds, repeated downloads and shell interpretation.
        with (Path(tmp) / "blender.log").open("w", encoding="utf-8") as log:
            run = subprocess.run(command, stdout=log, stderr=subprocess.STDOUT, timeout=1800)
        if run.returncode:
            log = (Path(tmp) / "blender.log").read_text(encoding="utf-8", errors="replace")
            print(log[-16000:])
            (root / "outfit-fit-error.log").write_text(log, encoding="utf-8")
            raise SystemExit("OUTFIT_FIT_WORKER_BLOCKED")
        result = safe_result(out, signature)
        (out / "blender.log").write_bytes((Path(tmp) / "blender.log").read_bytes())
        need(not target.exists(), "Concurrent outfit fitting output")
        os.rename(out, target)
    for h in result["heroes"]:
        print("OUTFIT_FIT_CANDIDATE:", h["id"], len(h["fits"]), "of 6", "blockers", len(h["blocked"]))
    print("OUTFIT_FIT_PREVIEW_STAGE:", result["candidateCount"], "of 78; native gate remains closed")
    print("REPORT:", target / "receipt.json")
    print("PREVIEW:", target / "outfit-fit-preview.blend")

def worker(project, out):
    import bpy
    import bmesh
    import math
    from mathutils import Vector, Matrix
    root, src, motions, rows, signature = inputs(project)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    # read_factory_settings resets interpreter scene, not the local source files.
    def norm(s):
        return "".join(ch.lower() for ch in s if ch.isalnum())
    def find_bone(arm, choices):
        for wanted in choices:
            found = [b for b in arm.data.bones if norm(b.name) in
                     (norm(wanted), "def" + norm(wanted), "mixamorig" + norm(wanted))]
            if len(found) == 1:
                return found[0]
            need(len(found) == 0, "Ambiguous bone: " + wanted)
        raise RuntimeError("Missing bone " + str(choices) + "; actual: " + ", ".join(b.name for b in arm.data.bones))
    def bone(arm, part, side=None):
        tag = side or ""
        word = "Left" if side == "L" else "Right"
        if part == "shoulder":
            return find_bone(arm, ["UpperArm." + tag, "upperarm_" + tag, word + "Arm", word + "UpperArm"])
        if part == "elbow":
            return find_bone(arm, ["LowerArm." + tag, "lowerarm_" + tag, word + "ForeArm", "Forearm." + tag])
        if part == "foot":
            return find_bone(arm, ["Foot." + tag, "foot_" + tag, word + "Foot"])
        if part == "hip":
            return find_bone(arm, ["Hips", "pelvis", "Body", "Hip"])
        return find_bone(arm, ["Head"])
    def pos(arm, b):
        return arm.matrix_world @ b.head_local
    def basis(arm):
        l, r, hip, head = (pos(arm, bone(arm, "shoulder", "L")), pos(arm, bone(arm, "shoulder", "R")),
                           pos(arm, bone(arm, "hip")), pos(arm, bone(arm, "head")))
        x = (l - r).normalized()
        z = x.cross(head - hip).normalized()
        y = z.cross(x).normalized()
        need(min(x.length, y.length, z.length) > .9, "Degenerate anatomical frame")
        return hip, (x, y, z)
    def coordinates(v, frame):
        origin, axes = frame
        return Vector(tuple((v - origin).dot(a) for a in axes))
    def world(v, frame):
        origin, axes = frame
        return origin + sum((a * v[i] for i, a in enumerate(axes)), Vector((0,0,0)))
    def bounds(points):
        need(len(points) >= 3, "Insufficient real geometry")
        lo = Vector(tuple(min(v[i] for v in points) for i in range(3)))
        hi = Vector(tuple(max(v[i] for v in points) for i in range(3)))
        need(min(hi-lo) > 1e-7 and all(math.isfinite(x) for x in (*lo,*hi)), "Degenerate geometry bounds")
        return lo, hi
    def import_model(p, name):
        old = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=str(p))
        objs = [o for o in bpy.data.objects if o not in old]
        arms = [o for o in objs if o.type == "ARMATURE"]
        if len(arms) != 1:
            for obj in objs:
                bpy.data.objects.remove(obj, do_unlink=True)
            raise RuntimeError(name + ": expected one armature")
        arm = arms[0]
        arm.data.pose_position = "REST"
        bpy.context.view_layer.update()
        return objs, arm
    def is_clothing(mat, design):
        if not mat:
            return False
        tags = [mat.name]
        if mat.use_nodes and mat.node_tree:
            for n in mat.node_tree.nodes:
                if n.type == "TEX_IMAGE" and n.image:
                    tags.extend([n.image.name, n.image.filepath])
        # Explicit original garment material, never the underlying skin atlas.
        return any(("t_" + design.lower() + "_") in t.lower() for t in tags) and not any("t_regular_" in t.lower() for t in tags)
    def remove(objs):
        for ob in objs:
            bpy.data.objects.remove(ob, do_unlink=True)
    def templates(filename, design):
        """Copy actual material-bearing side components; preserve UV and material slots.
        Do not fabricate missing mirrored geometry or clip across the centerline.
        """
        objs, arm = import_model(src / filename, filename)
        result = {s: [] for s in SIDES}
        try:
            frame = basis(arm)
            dep = bpy.context.evaluated_depsgraph_get()
            for obj in [o for o in objs if o.type == "MESH"]:
                evaluated = obj.evaluated_get(dep)
                raw = bpy.data.meshes.new_from_object(evaluated, preserve_all_data_layers=True, depsgraph=dep)
                try:
                    raw.transform(evaluated.matrix_world)
                    coords = [coordinates(v.co,frame) for v in raw.vertices]
                    garment = [f for f in raw.polygons if f.material_index < len(raw.materials) and is_clothing(raw.materials[f.material_index],design)]
                    if not garment:
                        continue
                    cross = [f for f in garment if min(coords[i].x for i in f.vertices) < -1e-5 and max(coords[i].x for i in f.vertices) > 1e-5]
                    need(not cross, filename + ": garment crosses anatomical midline; needs artist separation")
                    for side in SIDES:
                        sign = 1 if side == "L" else -1
                        keep = {f.index for f in garment if sign * sum(coords[i].x for i in f.vertices)/len(f.vertices) > 1e-5}
                        if not keep:
                            continue
                        mesh = raw.copy()
                        bm = bmesh.new()
                        try:
                            bm.from_mesh(mesh)
                            bm.faces.ensure_lookup_table()
                            bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index not in keep], context="FACES")
                            bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
                            bm.to_mesh(mesh)
                        finally:
                            bm.free()
                        mesh.update()
                        need(len(mesh.polygons)>0 and len(mesh.uv_layers)>0, filename + ": missing authored surfaces/UVs")
                        for v in mesh.vertices:
                            v.co = coordinates(v.co, frame)
                        result[side].append(mesh)
                finally:
                    bpy.data.meshes.remove(raw)
        finally:
            remove(objs)
        need(any(result.values()), filename + ": no separable original garment material faces")
        return result
    sources = {}
    source_errors = []
    for variant in ("Female","Male"):
        for slot, suffix, design in [
            ("boots_base","Peasant_Feet","Peasant"),
            ("boots_advanced","Ranger_Feet" if variant == "Female" else "Ranger_Feet_Boots","Ranger"),
            ("armor_advanced","Ranger_Acc_Pauldrons" if variant == "Female" else "Ranger_Acc_Pauldron","Ranger")]:
            name = variant + "_" + suffix + ".gltf"
            try:
                sources[(variant,slot)] = (name,templates(name,design))
                print("ORIGINAL_GARMENT_SURFACE_READY:",name,flush=True)
            except Exception as e:
                source_errors.append({"source":name,"reason":str(e)})
                print("GARMENT_SOURCE_BLOCKED:",name,str(e),flush=True)
    # No guess that a controller joint actually deforms skin. Retain evidence.
    def body_points(objs, arm, frame):
        points = []
        weighted = set()
        for obj in objs:
            if obj.type != "MESH" or not any(m.type == "ARMATURE" and m.object == arm for m in obj.modifiers):
                continue
            groups = {g.index:g.name for g in obj.vertex_groups}
            for v in obj.data.vertices:
                used = {groups[g.group] for g in v.groups if g.weight > .01 and g.group in groups and groups[g.group] in arm.data.bones}
                if used:
                    weighted.update(used)
                    points.append((coordinates(obj.matrix_world @ v.co,frame),used))
        need(len(points)>=20,"Missing actual weighted hero body")
        return points,weighted
    def target_region(points, arm, frame, slot, side):
        sign = 1 if side == "L" else -1
        if slot.startswith("boots"):
            foot = bone(arm,"foot",side)
            p = coordinates(pos(arm,foot),frame)
            hip = coordinates(pos(arm,bone(arm,"hip")),frame)
            height = abs(hip.y-p.y)
            need(height>1e-6,"Degenerate hip/foot distance")
            region = [v for v,_ in points if sign*v.x > 0 and v.y < p.y + height*.24 and abs(v.x-p.x) < height*.30]
            return foot,region
        shoulder,elbow = bone(arm,"shoulder",side),bone(arm,"elbow",side)
        p,q = coordinates(pos(arm,shoulder),frame),coordinates(pos(arm,elbow),frame)
        length = (q-p).length
        need(length>1e-6,"Degenerate upper arm length")
        region = [v for v,weights in points if shoulder.name in weights and sign*v.x > 0 and (v-p).length < length*.70]
        return shoulder,region
    def fit_options(arm,frame,points,slot):
        targets = {}
        for side in SIDES:
            b,region=target_region(points,arm,frame,slot,side)
            lo,hi=bounds(region)
            targets[side]=(b,lo,hi)
        options=[]
        for variant in ("Female","Male"):
            if (variant,slot) not in sources:
                continue
            name, sides=sources[(variant,slot)]
            if not all(sides[side] for side in SIDES):
                continue
            fits=[]
            for side in SIDES:
                mesh_list=sides[side]
                slo,shi=bounds([v.co for m in mesh_list for v in m.vertices])
                b,lo,hi=targets[side]
                ratios=[(hi[i]-lo[i])/(shi[i]-slo[i]) for i in range(3)]
                # Uniform scaling keeps the author's geometry proportions.
                if min(ratios)<=0 or max(ratios)/min(ratios)>3.0:
                    break
                scale=max(ratios)*1.04
                center=(hi+lo)*.5
                if slot=="armor_advanced":
                    center.y+=(hi.y-lo.y)*.12
                fits.append((side,b,mesh_list,(shi+slo)*.5,center,scale,ratios))
            if len(fits)==2:
                score=sum(math.log(max(f[6])/min(f[6])) for f in fits)
                options.append((score,name,fits))
        need(options,slot+": no bilateral original garment with plausible shape fit")
        return min(options,key=lambda x:(x[0],x[1]))
    report=[]
    for index,id in enumerate(sorted(rows)):
        objs=[]
        row={"id":id,"fits":[],"blocked":[],"baseArmorTier":"NOT_AVAILABLE_IN_STANDARD_PACK"}
        try:
            objs,arm=import_model(motions/"full"/(id+".glb"),id)
            frame=basis(arm)
            points,weighted=body_points(objs,arm,frame)
            col=bpy.data.collections.new("Hero_"+id)
            bpy.context.scene.collection.children.link(col)
            for o in objs:
                for c in list(o.users_collection):
                    c.objects.unlink(o)
                col.objects.link(o)
            gear_col=bpy.data.collections.new("Fitted_outfit_candidates_"+id)
            col.children.link(gear_col)
            for slot in SLOTS:
                try:
                    score,filename,fits=fit_options(arm,frame,points,slot)
                    for side,b,mesh_list,sc,tc,scale,ratios in fits:
                        nodes=[]
                        for k,template in enumerate(mesh_list):
                            mesh=template.copy()
                            for v in mesh.vertices:
                                v.co=world((v.co-sc)*scale+tc,frame)
                            name=id+"_"+slot+"_"+side+"_"+str(k)
                            ob=bpy.data.objects.new(name,mesh)
                            gear_col.objects.link(ob)
                            ob.parent=arm
                            ob.parent_type="BONE"
                            ob.parent_bone=b.name
                            ob.matrix_world=Matrix.Identity(4)
                            ob["original_source"]=filename
                            ob["candidate_only"]=True
                            nodes.append(name)
                        row["fits"].append({"slot":slot,"side":side,"source":filename,"sourceSha256":sha(src/filename),
                            "bone":b.name,"weightedMount":b.name in weighted,"uniformScale":scale,
                            "shapeRatios":ratios,"nodes":nodes,"visualApproved":False})
                except Exception as e:
                    row["blocked"].append({"slot":slot,"reason":str(e)})
            # Separate hero collections spatially without altering input GLBs.
            # Each model is uniformly displayed at approximately the same height.
            lo,hi=bounds([v for v,_ in points])
            height=hi.y-lo.y
            display=bpy.data.objects.new("Review_"+id,None)
            col.objects.link(display)
            for ob in objs:
                if not ob.parent:
                    mat=ob.matrix_world.copy()
                    ob.parent=display
                    ob.matrix_world=mat
            factor=2.5/height
            display.scale=(factor,)*3
            display.location=((index%5)*4.0,(index//5)*4.0,0)
            bpy.context.view_layer.update()
        except Exception as e:
            row["blocked"].append({"slot":"hero","reason":str(e)})
            if objs:
                remove(objs)
        report.append(row)
        print("OUTFIT_FIT_HERO:",id,len(row["fits"]),flush=True)
    # Save one preview scene, never overwrite source GLBs or native manifest.
    preview=out/"outfit-fit-preview.blend"
    # One self-contained scene; packing retains original texture files after atomic move.
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(preview))
    need(preview.is_file() and preview.stat().st_size>0,"Preview save failed")
    count=sum(len(x["fits"]) for x in report)
    result={"status":"OUTFIT_FIT_CANDIDATES_NOT_VISUALLY_APPROVED","inputs":signature,
            "candidateCount":count,"expectedPreviewMounts":78,"sourceErrors":source_errors,"heroes":report,
            "previewSha256":sha(preview),"baseArmorTierAvailable":False,
            "nativeGateOpened":False,"originalMotionGLBsMutated":False,"visualApproved":False}
    (out/"receipt.json").write_text(json.dumps(result,indent=2),encoding="utf-8")
    print("OUTFIT_FIT_WORKER_DONE:",count,flush=True)

if __name__ == "__main__":
    if "--fit-worker" in sys.argv:
        i=sys.argv.index("--fit-worker")
        worker(Path(sys.argv[i+1]).resolve(),Path(sys.argv[i+2]).resolve())
    else:
        launch()
