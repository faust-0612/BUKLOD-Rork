using System;
using System.Collections.Generic;
using System.Linq;
using UnityEditor;
using UnityEditor.Build;
using UnityEngine;
namespace Buklod.Empire.Editor {
    internal static class AuthoredHeroIntegration {
        internal static bool IsHero(string id)=>AuthoredRosterBuildGate.Active&&HeroKitCatalog.All.Any(x=>x.Id==id);
        internal static void ValidateClip(GameObject root,AnimationClip clip,string hero){
            var curves=AnimationUtility.GetCurveBindings(clip).Where(x=>x.type==typeof(Transform)).ToArray();
            if(curves.Length==0||curves.Any(x=>!string.IsNullOrEmpty(x.path)&&!root.transform.Find(x.path)))
                throw new BuildFailedException("Imported authored motion has unbound rig curves: "+hero+"/"+clip.name);
        }
        // Source gear meshes are artist-positioned under the real rig. Keep their authored
        // transforms/materials; only toggle their visibility based on existing match state.
        internal static void AttachEquipment(GameObject root,string id,GameObject owner){
            var specs=AuthoredRosterBuildGate.Gear(id);
            var used=new HashSet<GameObject>();
            var mounts=new List<ReviewEquipmentVisual.Mount>();
            foreach(var spec in specs){
                var plate=Find(root,spec.basePath,used);var trim=Find(root,spec.advancedPath,used);
                if(plate.transform.IsChildOf(trim.transform)||trim.transform.IsChildOf(plate.transform))
                    throw new BuildFailedException("Nested gear tiers cannot be toggled independently: "+id);
                mounts.Add(new ReviewEquipmentVisual.Mount{slot=spec.slot,basePlate=plate,advancedTrim=trim});
            }
            foreach(var m in mounts){m.basePlate.SetActive(false);m.advancedTrim.SetActive(false);}
            owner.AddComponent<ReviewEquipmentVisual>().mounts=mounts.ToArray();
            ValidateEquipment(owner,id);
        }
        static GameObject Find(GameObject root,string path,HashSet<GameObject> used){
            var node=root.transform.Find(path);
            if(!node||node==root.transform||!used.Add(node.gameObject))throw new BuildFailedException("Missing or reused authored gear node: "+path);
            // Require a rigid mesh node under an actual weighted joint, not an arbitrary
            // root or a separately generated primitive. A gear node cannot be a skin.
            var filter=node.GetComponent<MeshFilter>();var render=node.GetComponent<MeshRenderer>();
            if(!filter||!filter.sharedMesh||filter.sharedMesh.vertexCount<3||!render||render.sharedMaterials.Length==0||
               render.sharedMaterials.Any(x=>!x)||node.GetComponentsInChildren<SkinnedMeshRenderer>(true).Length!=0||
               node.GetComponentsInChildren<Collider>(true).Length!=0||node.GetComponentsInChildren<Animator>(true).Length!=0)
                throw new BuildFailedException("Invalid authored rigid gear: "+path);
            var bones=new HashSet<Transform>(root.GetComponentsInChildren<SkinnedMeshRenderer>(true).SelectMany(x=>x.bones));
            bool bound=false;for(var parent=node.parent;parent&&parent!=root.transform;parent=parent.parent)if(bones.Contains(parent)){bound=true;break;}
            if(!bound)throw new BuildFailedException("Authored gear not attached to weighted joint: "+path);
            if(string.IsNullOrEmpty(AssetDatabase.GetAssetPath(filter.sharedMesh)))throw new BuildFailedException("Gear must use imported mesh: "+path);
            return node.gameObject;
        }
        internal static void ValidateEquipment(GameObject root,string id){
            var component=root.GetComponent<ReviewEquipmentVisual>();var specs=AuthoredRosterBuildGate.Gear(id);
            var animator=root.GetComponentInChildren<Animator>(true);
            if(!animator)throw new BuildFailedException("Missing authored animation root: "+id);
            var rig=animator.gameObject;
            if(!component||component.mounts==null||component.mounts.Length!=specs.Length)throw new BuildFailedException("Authored gear mounts missing: "+id);
            var used=new HashSet<GameObject>();
            string expected=CandidateReviewComposer.Out+"/Models/"+id+".glb";
            for(int i=0;i<specs.Length;i++){
                var row=specs[i];var mount=component.mounts[i];
                var plate=Find(rig,row.basePath,used);var trim=Find(rig,row.advancedPath,used);
                if(mount==null||mount.slot!=row.slot||mount.basePlate!=plate||mount.advancedTrim!=trim||plate.activeSelf||trim.activeSelf||
                    AssetDatabase.GetAssetPath(plate.GetComponent<MeshFilter>().sharedMesh)!=expected||
                    AssetDatabase.GetAssetPath(trim.GetComponent<MeshFilter>().sharedMesh)!=expected)
                    throw new BuildFailedException("Authored gear dependency or visibility mismatch: "+id+"/"+row.slot);
            }
        }
    }
}
