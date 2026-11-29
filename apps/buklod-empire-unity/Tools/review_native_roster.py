#!/usr/bin/env python3
"""Prepare and run a native Unity geometry diagnostic, never a player build."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import shutil

sys.path.insert(0,str(Path(__file__).resolve().parent))
import integrate_fitted_outfits as prior
need,sha,read=prior.need,prior.sha,prior.read
SOURCE="authored-combat-gear-role-motion-v3"
REVIEW="authored-native-geometry-review"
# Explicit default original props for diagnostic only. All alternate original
# variants remain hidden. Role/animation semantics remain an open review.
DEFAULTS={
    "ace":set(),"angel":{"Cleric_Staff"},"christian":{"2H_Axe"},
    "ellusur":set(),"jawo":{"Ranger_Bow"},"lhen":{"1H_Wand"},
    "mitch":{"1H_Crossbow"},"niel":{"Knife"},"phan":{"Warrior_Sword"},
    "quin":{"Rogue_Dagger"},"trudice":{"Wizard_Staff"},
    "van":{"1H_Sword","Rectangle_Shield"},"vhen":set(),
}
def prepare(project):
    root=project/"Tools/ReviewOutput"
    from stage_role_motion_variants import prepare as prepare_role_motion
    stage=prepare_role_motion(project)
    need(stage==root/SOURCE,"Unexpected role-motion stage")
    receipt=read(stage/"receipt.json")
    need(receipt["status"]=="ROLE_MOTION_VARIANTS_NOT_BUILD_APPROVED" and receipt["variantCount"]==8 and
         receipt["combatMountCount"]==78 and receipt["priorMountCount"]==104 and
         receipt["preservedV1MountCount"]==34 and not receipt["blockedHeroes"] and
         len(receipt["heroes"])==13 and {h["id"] for h in receipt["heroes"]}==prior.IDS,
         "Complete V2 geometry receipt required")
    rows=[]
    for h in receipt["heroes"]:
        id=h["id"];folder=stage/id
        need(not h["blocked"] and read(folder/"receipt.json")==h and len(h["mounts"])==14 and
             len(h["motion"])==12,"Incomplete candidate: "+id)
        for kind in ("full","lod"):
            need(sha(folder/(kind+".glb"))==h[kind+"Sha256"],"Changed candidate bytes: "+id+"/"+kind)
        d,b=prior.load_glb(folder/"full.glb")
        nodes=d["nodes"];parent={}
        for i,n in enumerate(nodes):
            for c in n.get("children",[]):need(c not in parent,"Duplicate node parent");parent[c]=i
        def path(i):return (path(parent[i])+"/" if i in parent else "")+nodes[i]["name"]
        paths={path(i):i for i in range(len(nodes))}
        mounts={(m["slot"],m.get("side","")):m for m in h["mounts"]}
        need(len(mounts)==14 and all(m["path"] in paths for m in h["mounts"]),"Missing unique mount paths")
        gear=[]
        for slot,side in [("armor","L"),("armor","R"),("boots","L"),("boots","R"),("weapon",""),("shield",""),("jewel","")]:
            a=mounts[(slot+"_base",side)];z=mounts[(slot+"_advanced",side)]
            gear.append(dict(slot=slot,basePath=a["path"],advancedPath=z["path"],baseKind=a["kind"],
                             advancedKind=z["kind"],baseTwoHanded=a.get("twoHanded",False),advancedTwoHanded=z.get("twoHanded",False)))
        originals=[]
        for p in h["originalProps"]:
            need(p["path"] in paths and "mesh" in nodes[paths[p["path"]]] and "skin" not in nodes[paths[p["path"]]],"Original prop identity changed")
            name=p["name"];slot="shield" if "shield" in name.lower() or "spellbook" in name.lower() else ("jewel" if "necklace" in name.lower() else "weapon")
            two=slot=="weapon" and (name.startswith("2H_") or name in {"Ranger_Bow","Cleric_Staff","Wizard_Staff"})
            originals.append(dict(slot=slot,path=p["path"],visibleWhenUnequipped=name in DEFAULTS[id],twoHanded=two))
        need(DEFAULTS[id]<={p["name"] for p in h["originalProps"]},"Missing explicit original prop selection: "+id)
        # Include every path known to the assembly; do not silently approve
        # unknown embedded equipment or change the hero's action mapping.
        rows.append(dict(id=id,fullSha256=h["fullSha256"],lodSha256=h["lodSha256"],
                         gear=gear,originalGear=originals,motion=h["motion"],
                         motionEvidence="GEOMETRY DIAGNOSTIC ONLY; "+h["motionReview"]))
    out=root/REVIEW;out.mkdir(exist_ok=True)
    data=dict(status="AUTHORED_GEOMETRY_DIAGNOSTIC_ONLY",sourceReceiptSha256=sha(stage/"receipt.json"),heroes=rows)
    tmp=out/"input.tmp";tmp.write_text(json.dumps(data,indent=2),encoding="utf-8");os.replace(tmp,out/"input.json")
    print("NATIVE_GEOMETRY_REVIEW_INPUT_PASS: 13 heroes; 182 mounts; 156 bindings",flush=True)
    return out

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--project",type=Path,default=Path.home()/"BUKLOD-Empire-Local/apps/buklod-empire-unity")
    ap.add_argument("--unity",type=Path)
    ap.add_argument("--prepare-only",action="store_true")
    a=ap.parse_args();project=a.project.resolve();out=prepare(project)
    if a.prepare_only:return
    version=(project/"ProjectSettings/ProjectVersion.txt").read_text().splitlines()[0].split(":",1)[1].strip()
    locations=[Path(os.environ.get("ProgramFiles","C:/Program Files"))/"Unity/Hub/Editor"/version/"Editor/Unity.exe",
               Path("C:/Program Files/Unity/Hub/Editor")/version/"Editor/Unity.exe",
               Path("C:/Program Files/Unity/Editor/Unity.exe")]
    if os.environ.get("UNITY_EDITOR_PATH"):locations.insert(0,Path(os.environ["UNITY_EDITOR_PATH"]))
    unity=a.unity or next((p for p in locations if p.is_file()),None)
    need(unity is not None and unity.is_file(),"Unity executable not found; specify --unity with the existing editor path")
    need(not (project/"Temp/UnityLockfile").exists(),"Close the currently open Unity project before batch review")
    report=out/"receipt.json"
    # Retain any earlier evidence; a failed launch must never be reported as a previous pass.
    if report.exists():
        old=out/("prior-"+sha(report)[:16]+".json")
        if not old.exists():shutil.copyfile(report,old)
        report.unlink()
    log=out/"unity.log"
    cmd=[str(unity),"-batchmode","-nographics","-quit","-projectPath",str(project),"-executeMethod",
         "Buklod.Empire.Editor.AuthoredNativeGeometryReview.Run","-logFile",str(log)]
    result=subprocess.run(cmd,timeout=2400)
    if not report.exists():
        if log.exists():
            log_text=log.read_text(encoding="utf-8",errors="replace")
            # Prefer actionable compiler errors instead of huge Roslyn reference lists.
            errors=list(dict.fromkeys(line.strip() for line in log_text.splitlines() if ": error CS" in line))
            if errors:
                print("UNITY_COMPILER_ERRORS:",len(errors))
                for error in errors:print(error)
            else:print(log_text[-16000:])
        raise SystemExit("NATIVE_REVIEW_BLOCKED_BEFORE_REPORT: "+str(log))
    r=read(report)
    print("NATIVE_GEOMETRY_REVIEW_RESULT:",r["passed"],"of 13")
    for row in r["heroes"]:
        print("NATIVE_HERO:",row["id"],row["status"],row.get("error",""))
    print("RECEIPT:",report)
    print("LOG:",log)
    if result.returncode or r["passed"]!=13:raise SystemExit(2)
if __name__=="__main__":main()
