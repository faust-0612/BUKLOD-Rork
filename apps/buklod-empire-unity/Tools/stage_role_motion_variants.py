#!/usr/bin/env python3
"""Append explicit role-motion variants to the completed V2 equipment roster.

No downloads, no rerun of outfit/equipment fitting, no Unity launch, no APK,
no approval manifest. All input meshes and canonical animations are retained.
"""
import argparse
import copy
import json
import os
from pathlib import Path
import shutil
import tempfile
import sys

sys.path.insert(0,str(Path(__file__).resolve().parent))
import integrate_fitted_outfits as prior
import role_motion_retarget as ret
from integrate_combat_gear import LOCK
need,sha,read=prior.need,prior.sha,prior.read
INPUT="authored-combat-gear-integrated-v2"
OUT="authored-combat-gear-role-motion-v3"
# Exact authored clip names verified by the owner's source inventory.
# Their gameplay semantics and hand fit remain subject to visual review.
VARIANTS={
    "phan":{"RoleAttackAdvanced":("Knight","2H_Melee_Attack_Slice")},
    "quin":{"RoleAttackBase":("Rogue","1H_Ranged_Shoot"),"RoleAttackAdvanced":("Rogue","2H_Ranged_Shoot")},
    "ace":{"RoleAttackBase":("Mage","Spellcast_Shoot")},
    "angel":{"RoleAttackBase":("Knight","1H_Melee_Attack_Chop")},
    "ellusur":{"RoleAttackBase":("Barbarian","2H_Melee_Attack_Chop")},
    "vhen":{"RoleAttackBase":("Mage","Spellcast_Shoot")},
    "trudice":{"RoleAttackBase":("Mage","Spellcast_Shoot")},
}
def sources(root):
    lock=read(LOCK); hashes={}
    for a in lock["assets"]:
        if a["id"].startswith("kaykit_"):
            model=a["sourceModel"];digest=a["sourceSha256"]
            need(model not in hashes or hashes[model]==digest,"Conflicting pinned donor model")
            hashes[model]=digest
    required={donor for rows in VARIANTS.values() for donor,_ in rows.values()}
    need(required<=hashes.keys(),"Incomplete donor hashes")
    folder=root/"authored-expansion/heroes/addons/kaykit_character_pack_adventures/Characters/gltf"
    found={}
    for p in folder.rglob("*.glb"):
        if not p.is_file() or not p.resolve().is_relative_to(folder.resolve()):continue
        digest=sha(p)
        for id in required:
            if digest==hashes[id]:found[id]=(p,digest)
    need(set(found)==required,"Missing exact original role-motion donor: "+str(sorted(required-set(found))))
    return found

def preserve(old,b,d,buf):
    for key in ("nodes","meshes","skins","materials","textures","images","samplers","scenes"):
        need(old.get(key)==d.get(key),"Geometry/rig drift: "+key)
    for key in ("accessors","bufferViews","animations"):
        rows=old.get(key,[])
        need(d.get(key,[])[:len(rows)]==rows,"Original data drift: "+key)
    need(bytes(buf[:len(b)])==bytes(b),"Original buffer bytes changed")

def verify_stage(target,receipt,signature):
    r=read(target/"receipt.json")
    need(r["status"]=="ROLE_MOTION_VARIANTS_NOT_BUILD_APPROVED" and r["inputs"]==signature and
         r["combatMountCount"]==78 and r["priorMountCount"]==104 and r["variantCount"]==8 and
         len(r["heroes"])==13,"Invalid role-motion receipt")
    old={h["id"]:h for h in receipt["heroes"]}
    need({h["id"] for h in r["heroes"]}==set(old),"Role-motion roster changed")
    for h in r["heroes"]:
        id=h["id"];o=old[id];folder=target/id
        need(read(folder/"receipt.json")==h and h["mounts"]==o["mounts"] and h["motion"]==o["motion"] and
             h["lodSha256"]==o["lodSha256"] and h["v2FullSha256"]==o["fullSha256"],"Candidate identity changed: "+id)
        for kind in ("full","lod"):
            need(sha(folder/(kind+".glb"))==h[kind+"Sha256"],"Role variant output changed: "+id+"/"+kind)
        need(len(h["roleVariants"])==len(VARIANTS.get(id,{})),"Variant count changed: "+id)
    return r

def prepare(project):
    root=project/"Tools/ReviewOutput";source=root/INPUT
    receipt=read(source/"receipt.json")
    need(receipt["status"]=="COMBAT_GEAR_GEOMETRY_CANDIDATES_NOT_NATIVE_ROSTER" and
         receipt["combatMountCount"]==78 and receipt["priorMountCount"]==104 and
         receipt["preservedV1MountCount"]==34 and not receipt["blockedHeroes"] and
         len(receipt["heroes"])==13 and {h["id"] for h in receipt["heroes"]}==prior.IDS,
         "Complete 182-mount V2 receipt required")
    donors=sources(root)
    signature={"sourceReceiptSha256":sha(source/"receipt.json"),"scriptSha256":sha(Path(__file__)),
               "retargetSha256":sha(Path(ret.__file__)),"donors":{k:v[1] for k,v in donors.items()}}
    target=root/OUT
    if target.exists():
        verify_stage(target,receipt,signature)
        print("ROLE_MOTION_VARIANTS_REUSED: 8/8; all V2 geometry preserved",flush=True)
        return target
    source_data={k:ret.read_glb(v[0].read_bytes()) for k,v in donors.items()}
    with tempfile.TemporaryDirectory(prefix=".role-motion-",dir=root) as tmp:
        out=Path(tmp)/"ready";out.mkdir();heroes=[]
        for h in receipt["heroes"]:
            id=h["id"];folder=source/id
            need(not h["blocked"] and read(folder/"receipt.json")==h and len(h["mounts"])==14 and
                 len(h["motion"])==12,"Incomplete V2 input: "+id)
            for kind in ("full","lod"):
                need(sha(folder/(kind+".glb"))==h[kind+"Sha256"],"Changed V2 input: "+id+"/"+kind)
            d,b=prior.load_glb(folder/"full.glb");old=copy.deepcopy(d);buf=bytearray(b);records=[]
            for slot,(donor,clip) in VARIANTS.get(id,{}).items():
                sd,sb=source_data[donor]
                name,evidence=ret.retarget(d,buf,sd,sb,slot,clip)
                records.append({"slot":slot,"name":name,"donor":donor,
                                "donorSha256":donors[donor][1],**evidence,"visualApproved":False})
            preserve(old,b,d,buf)
            final=out/id;final.mkdir()
            if records:prior.save_glb(final/"full.glb",d,buf)
            else:shutil.copyfile(folder/"full.glb",final/"full.glb")
            shutil.copyfile(folder/"lod.glb",final/"lod.glb")
            dd,bb=prior.load_glb(final/"full.glb");preserve(old,b,dd,bb)
            for v in records:ret.tracks(dd,bb,ret.original_clip(dd,v["name"]))
            result={**h,"v2FullSha256":h["fullSha256"],"fullSha256":sha(final/"full.glb"),
                    "lodSha256":sha(final/"lod.glb"),"roleVariants":records}
            (final/"receipt.json").write_text(json.dumps(result,indent=2),encoding="utf-8")
            heroes.append(result)
            print("ROLE_MOTION_CANDIDATE:",id,len(records),flush=True)
        result={**receipt,"status":"ROLE_MOTION_VARIANTS_NOT_BUILD_APPROVED","inputs":signature,
                "heroes":heroes,"variantCount":sum(len(h["roleVariants"]) for h in heroes),
                "visualApproved":False,"unityVerified":False,"nativeGateOpened":False}
        (out/"receipt.json").write_text(json.dumps(result,indent=2),encoding="utf-8")
        verify_stage(out,receipt,signature)
        need(not target.exists(),"Concurrent role-motion stage")
        os.rename(out,target)
    print("ROLE_MOTION_VARIANTS_STAGED: 8/8; 182 mounts and 156 canonical bindings preserved",flush=True)
    return target

def self_test():
    assert set(VARIANTS)<=prior.IDS
    assert sum(len(x) for x in VARIANTS.values())==8
    assert all(slot in {"RoleAttackBase","RoleAttackAdvanced"} for rows in VARIANTS.values() for slot in rows)
    # Reject accidental changes to the actual prior geometry or binary prefix.
    old={"nodes":[{"name":"original"}],"animations":[{"name":"original"}],"accessors":[],"bufferViews":[]}
    new=copy.deepcopy(old);new["animations"].append({"name":"new"});preserve(old,b"old",new,b"oldnew")
    new["nodes"][0]["name"]="changed"
    try:preserve(old,b"old",new,b"oldnew")
    except RuntimeError:pass
    else:raise AssertionError("Geometry mutation was accepted")
    print("ROLE_MOTION_SOURCE_SELF_TEST_PASS")
if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--project",type=Path,default=Path.home()/"BUKLOD-Empire-Local/apps/buklod-empire-unity")
    p.add_argument("--self-test",action="store_true")
    a=p.parse_args()
    if a.self_test:self_test()
    else:prepare(a.project.resolve())
