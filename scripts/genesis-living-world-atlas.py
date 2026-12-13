#!/usr/bin/env python3
"""Offline Genesis sprite candidate pipeline. Blender 4.2+ for rendering.
No network, no Unity, no app-tree writes or automatic asset approval.
"""
import argparse
import hashlib
import json
import math
import re
import struct
import sys
from pathlib import Path

ID = re.compile(r"[a-z0-9][a-z0-9-]{0,47}$")
SHA = re.compile(r"[0-9a-f]{64}$")
ROLES = {"hero", "villager", "farmer", "builder", "guard", "animal"}
ACTIONS = {"idle", "walk", "work", "plant", "harvest", "carry", "build", "patrol", "graze", "fly", "rest"}
HERO_IDS = set("phan quin van christian lhen ace ellusur jawo mitch niel angel vhen trudice".split())
MAX_BYTES = 128 * 1024 * 1024

def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()

def require(ok, message):
    if not ok:
        raise ValueError(message)

def local_file(root, value):
    require(isinstance(value, str) and value, "Missing local input path")
    p = (root / value).resolve()
    require(p.is_relative_to(root) and p.is_file(), "Missing or out-of-root input: " + value)
    return p

def glb_json(path):
    require(20 <= path.stat().st_size <= MAX_BYTES, "Invalid GLB size: " + path.name)
    with path.open("rb") as f:
        magic, version, length = struct.unpack("<4sII", f.read(12))
        n, kind = struct.unpack("<I4s", f.read(8))
        require(magic == b"glTF" and version == 2 and length == path.stat().st_size, "Invalid GLB header")
        require(kind == b"JSON" and 0 < n <= min(length-20, 16*1024*1024), "Invalid GLB JSON chunk")
        data = json.loads(f.read(n))
    require(data.get("asset", {}).get("version") == "2.0", "Not glTF 2")
    for item in data.get("buffers", []) + data.get("images", []):
        require("uri" not in item or item["uri"].startswith("data:"), "External buffer/image forbidden")
    require(bool(data.get("meshes")) and bool(data.get("skins")), "Missing actual skinned mesh")
    return data

def validate_manifest(manifest_path):
    root = manifest_path.parent.resolve()
    data = json.loads(manifest_path.read_text(encoding="utf-8"))
    require(data.get("schemaVersion") == 1, "Invalid manifest version")
    rows = data.get("assets")
    require(isinstance(rows, list) and 0 < len(rows) <= 64, "No approved input assets or invalid count")
    ids = set()
    results = []
    for row in rows:
        aid = row.get("id", "")
        require(isinstance(aid,str) and ID.fullmatch(aid) and aid not in ids, "Invalid/duplicate asset ID")
        ids.add(aid)
        role = row.get("role")
        require(role in ROLES, aid + ": invalid role")
        require(role != "hero" or aid in HERO_IDS, aid + ": unknown canonical hero")
        require(row.get("license") in ("CC0-1.0", "CC-BY-4.0"), aid + ": unapproved license")
        require(isinstance(row.get("author"),str) and row["author"].strip() and row.get("sourceUrl","").startswith("https://"), aid + ": incomplete provenance")
        require(row.get("mainRedistributionApproved") is True, aid + ": MAIN derivative redistribution not approved")
        for name in ("licenseEvidence", "identityEvidence"):
            evidence = local_file(root, row.get(name))
            require(SHA.fullmatch(row.get(name+"Sha256","")) and digest(evidence) == row[name+"Sha256"], aid + ": evidence hash mismatch: " + name)
        file = local_file(root, row.get("file"))
        require(file.suffix.lower() == ".glb" and SHA.fullmatch(row.get("sha256","")) and digest(file) == row["sha256"], aid + ": exact GLB hash mismatch")
        model = glb_json(file)
        clips = row.get("clips")
        require(isinstance(clips,dict) and {"idle","walk"}.issubset(clips) and set(clips)<=ACTIONS, aid + ": idle and walk required")
        require(len(set(clips.values())) == len(clips), aid + ": distinct motion clips required")
        animations = model.get("animations",[])
        for label, clip in clips.items():
            matches = [a for a in animations if a.get("name") == clip]
            require(len(matches)==1 and bool(matches[0].get("channels")), aid + ": missing/ambiguous exact clip: " + str(clip))
        names = [n.get("name") for n in model.get("nodes",[]) if "mesh" in n]
        visible = row.get("visibleNodes")
        require(isinstance(visible,list) and visible and len(set(visible))==len(visible) and all(isinstance(n,str) and names.count(n)==1 for n in visible), aid + ": explicit unambiguous visible mesh nodes required")
        require(isinstance(row.get("frontYaw"),(int,float)) and math.isfinite(row["frontYaw"]) and -360<=row["frontYaw"]<=360, aid + ": model front yaw required")
        results.append((row,file))
    return results

def select_clip(objects, name):
    """Activate exact imported NLA tracks only; never guess or rename a clip."""
    spans = []
    for obj in objects:
        ad = obj.animation_data
        if ad is None:
            continue
        tracks = list(ad.nla_tracks)
        matches = [t for t in tracks if t.name == name or (len(t.strips)==1 and t.strips[0].action and t.strips[0].action.name==name)]
        require(len(matches)<=1, "Ambiguous imported NLA track: "+obj.name+" / "+name)
        for track in tracks:
            track.mute = track not in matches
            track.is_solo = False
        if matches:
            ad.action = None
            for strip in matches[0].strips:
                require(strip.action is not None, "Empty animation strip")
                spans.append((float(strip.frame_start),float(strip.frame_end)))
        elif ad.action is not None and ad.action.name == name:
            spans.append(tuple(float(x) for x in ad.action.frame_range))
        else:
            ad.action = None
    require(spans, "Exact imported animation not accessible: "+name)
    start,end = min(x[0] for x in spans),max(x[1] for x in spans)
    require(end-start>=1, "Zero-length imported animation: "+name)
    return [start+(end-start)*i/8 for i in range(8)]

def render_asset(row, source, out):
    import bpy
    import numpy as np
    from mathutils import Vector
    require(bpy.app.version >= (4,2,0), "Blender 4.2+ required")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.render.film_transparent = True
    scene.render.resolution_x = scene.render.resolution_y = 128
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.fps = 24
    bpy.ops.import_scene.gltf(filepath=str(source))
    objects = list(scene.objects)
    meshes = [o for o in objects if o.type=="MESH"]
    requested = set(row["visibleNodes"])
    visible = [o for o in meshes if o.name in requested]
    require({o.name for o in visible} == requested, "Blender mesh names do not match approved visible nodes")
    require(any(any(m.type=="ARMATURE" for m in o.modifiers) for o in visible), "Visible meshes have no actual rig")
    for o in meshes:
        o.hide_render = o not in visible
    # Preserve imported materials, rig transforms and exact animation channels.
    world = bpy.data.worlds.new("Genesis neutral studio")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value=(.18,.21,.28,1)
    world.node_tree.nodes["Background"].inputs[1].default_value=.6
    camera_data=bpy.data.cameras.new("AtlasCamera")
    cam=bpy.data.objects.new("AtlasCamera",camera_data)
    scene.collection.objects.link(cam)
    scene.camera=cam
    camera_data.type="ORTHO"
    camera_data.clip_end=100000
    # For each explicit camera direction, hold framing across all approved clips.
    def frame_set(frame):
        scene.frame_set(math.floor(frame),subframe=frame-math.floor(frame))
        bpy.context.view_layer.update()
    def bounds(right,up,view):
        dg=bpy.context.evaluated_depsgraph_get()
        points=[]
        for mesh in visible:
            ev=mesh.evaluated_get(dg)
            points.extend(ev.matrix_world@Vector(v) for v in ev.bound_box)
        require(points, "No evaluated geometry")
        return [(min(p.dot(axis) for p in points),max(p.dot(axis) for p in points)) for axis in (right,up,view)]
    products=[]
    for direction,yaw in (("right",row["frontYaw"]+45),("left",row["frontYaw"]-45)):
        angle=math.radians(yaw)
        view=Vector((math.sin(angle),-math.cos(angle),.85)).normalized()
        rotation=(-view).to_track_quat("-Z","Y")
        right=rotation@Vector((1,0,0));up=rotation@Vector((0,1,0))
        sampled=[]
        for clip in row["clips"].values():
            for frame in select_clip(objects,clip):
                frame_set(frame);sampled.append(bounds(right,up,view))
        box=[(min(b[i][0] for b in sampled),max(b[i][1] for b in sampled)) for i in range(3)]
        scale=max(box[0][1]-box[0][0],box[1][1]-box[1][0])*1.20
        require(math.isfinite(scale) and scale>0, "Invalid camera bounds")
        target=right*((box[0][0]+box[0][1])/2)+up*((box[1][0]+box[1][1])/2)+view*((box[2][0]+box[2][1])/2)
        cam.location=target+view*max(scale*4,1)
        cam.rotation_euler=rotation.to_euler();camera_data.ortho_scale=scale
        camera_data.clip_start=max(scale*.001,.0001)
        lights=[]
        for j,(offset,power) in enumerate(((right-up*.3+view,900),(-right+up+view*.4,500),(up-view,650))):
            light=bpy.data.lights.new("AtlasLight"+str(j),"AREA")
            obj=bpy.data.objects.new(light.name,light);scene.collection.objects.link(obj)
            lights.append(obj);obj.location=target+offset.normalized()*scale*2
            obj.rotation_euler=(target-obj.location).to_track_quat("-Z","Y").to_euler()
            light.energy=power*scale*scale;light.shape="DISK";light.size=scale
        for label,clip in row["clips"].items():
            frames=select_clip(objects,clip)
            atlas=np.zeros((256,512,4),dtype=np.float32)
            hashes=set()
            frame_path=out/".frame.png"
            for index,frame in enumerate(frames):
                frame_set(frame)
                scene.render.filepath=str(frame_path)
                bpy.ops.render.render(write_still=True)
                image=bpy.data.images.load(str(frame_path),check_existing=False)
                try:
                    pixels=np.empty(128*128*4,dtype=np.float32)
                    image.pixels.foreach_get(pixels)
                    rgba=pixels.reshape(128,128,4)
                    alpha=rgba[:,:,3]>.01
                    require(alpha.any(), "Blank rendered frame")
                    require(not (alpha[0,:].any() or alpha[-1,:].any() or alpha[:,0].any() or alpha[:,-1].any()), "Clipped sprite frame")
                    hashes.add(hashlib.sha256(rgba.tobytes()).hexdigest())
                    # Blender image rows start at the bottom; atlas row zero is top.
                    y=(1-index//4)*128;x=(index%4)*128
                    atlas[y:y+128,x:x+128,:]=rgba
                finally:
                    bpy.data.images.remove(image)
                    frame_path.unlink(missing_ok=True)
            require(len(hashes)>1, "Static duplicate frames: "+label)
            sheet=out/(row["id"]+"-"+label+"-"+direction+".png")
            image=bpy.data.images.new(sheet.stem,width=512,height=256,alpha=True)
            try:
                image.pixels.foreach_set(atlas.ravel())
                image.filepath_raw=str(sheet);image.file_format="PNG";image.save()
            finally:
                bpy.data.images.remove(image)
            products.append({"id":row["id"]+"-"+label+"-"+direction,"actorId":row["id"],"role":row["role"],
                "action":label,"sourceClip":clip,"direction":direction,"file":sheet.name,"sha256":digest(sheet),
                "sizeBytes":sheet.stat().st_size,"width":512,"height":256,"frameSize":128,
                "columns":4,"rows":2,"frames":8,"fps":8,"sourceSha256":row["sha256"],
                "author":row["author"],"sourceUrl":row["sourceUrl"],"license":row["license"],
                "licenseEvidenceSha256":row["licenseEvidenceSha256"],"identityEvidenceSha256":row["identityEvidenceSha256"]})
        for light in lights:
            bpy.data.objects.remove(light,do_unlink=True)
    return products

def inspect_inputs(roots):
    """Read only explicitly selected asset folders. Never approve discovered files."""
    files = set()
    for root in roots:
        root = root.resolve()
        require(root.is_dir(), "Missing inventory root: "+str(root))
        for item in root.rglob("*.glb"):
            path = item.resolve()
            if path.is_relative_to(root) and path.is_file():
                files.add(path)
            require(len(files)<=512, "Inventory exceeds 512 GLBs; narrow the roots")
    rows=[]
    for path in sorted(files):
        try:
            model=glb_json(path)
            rows.append({"file":str(path),"sha256":digest(path),"bytes":path.stat().st_size,
                "animations":[a.get("name") for a in model.get("animations",[])],
                "meshNodes":[n.get("name") for n in model.get("nodes",[]) if "mesh" in n],
                "mainRedistributionApproved":False,"status":"UNREVIEWED_INPUT"})
        except (ValueError, OSError, struct.error, KeyError, TypeError) as e:
            rows.append({"file":str(path),"status":"REJECTED_INPUT","reason":str(e)})
    return {"schemaVersion":1,"status":"DISCOVERY_ONLY_NOT_APPROVED","assets":rows}

def main(argv=None):
    p=argparse.ArgumentParser()
    p.add_argument("--manifest",type=Path)
    p.add_argument("--inventory",type=Path,nargs="+")
    p.add_argument("--output",type=Path)
    p.add_argument("--check",action="store_true")
    args=p.parse_args(argv)
    if args.inventory:
        require(args.manifest is None and args.output is None and not args.check,"Inventory is read-only and separate from rendering")
        print(json.dumps(inspect_inputs(args.inventory),indent=2))
        return
    require(args.manifest is not None,"Manifest required for preflight/render")
    rows=validate_manifest(args.manifest.resolve())
    print("ATLAS_INPUT_PREFLIGHT_PASS",len(rows),flush=True)
    if args.check:
        return
    require(args.output is not None,"Fresh output directory required")
    out=args.output.resolve()
    # Private candidate output only, never write to a tracked app tree.
    require(not out.exists(),"Output must not exist")
    require(not any((parent/".git").exists() for parent in [out,*out.parents]),"Output must be outside Git worktree")
    out.mkdir(parents=True)
    products=[]
    for row,source in rows:
        products.extend(render_asset(row,source,out))
    receipt={"schemaVersion":1,"status":"RENDERED_CANDIDATE_VISUAL_APPROVAL_REQUIRED","inputManifestSha256":digest(args.manifest.resolve()),"assets":products}
    (out/"candidate-atlas-registry.json").write_text(json.dumps(receipt,indent=2)+"\n",encoding="utf-8")
    print("ATLAS_RENDER_CANDIDATE_PASS",len(products),flush=True)

if __name__=="__main__":
    main(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else sys.argv[1:])
