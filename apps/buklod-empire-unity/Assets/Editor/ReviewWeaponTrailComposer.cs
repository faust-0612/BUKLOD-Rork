using System;
using System.Linq;
using UnityEditor.Build;
using UnityEngine;
namespace Buklod.Empire.Editor {
    internal static class ReviewWeaponTrailComposer {
        // Only the already validated, imported weapon mounts are eligible. A rigid
        // mesh below the grip follows that grip exactly, even without skin weights.
        static bool TryWeaponAnchor(GameObject root,Transform hand,string hero,bool original,out Vector3 far){
            far=Vector3.zero;float best=.0025f;bool found=false;
            var wear=root.GetComponent<ReviewEquipmentVisual>();
            if(!wear||!wear.authoredReplacement)return false;
            var nodes=original
                ?(wear.originalMounts??Array.Empty<ReviewEquipmentVisual.OriginalMount>()).Where(m=>m!=null&&m.slot=="weapon"&&m.visibleWhenUnequipped).Select(m=>m.node)
                :(wear.mounts??Array.Empty<ReviewEquipmentVisual.Mount>()).Where(m=>m!=null&&m.slot=="weapon").SelectMany(m=>new[]{m.basePlate,m.advancedTrim});
            string expected=AuthoredRosterBuildGate.ImportedModelPath(hero);
            foreach(var node in nodes.Where(n=>n&&n.transform.IsChildOf(hand))){
                foreach(var filter in node.GetComponentsInChildren<MeshFilter>(true)){
                    var mesh=filter.sharedMesh;
                    if(!mesh||!mesh.isReadable||!filter.GetComponent<MeshRenderer>()||
                        UnityEditor.AssetDatabase.GetAssetPath(mesh)!=expected)continue;
                    foreach(var vertex in mesh.vertices){
                        var local=hand.InverseTransformPoint(filter.transform.TransformPoint(vertex));
                        float length=hand.TransformVector(local).sqrMagnitude;
                        if(!ReviewWeaponTrail.Finite(local)||float.IsNaN(length)||float.IsInfinity(length)||length<=best||length>4)continue;
                        best=length;far=local;found=true;
                    }
                }
            }
            return found;
        }
        internal static void Attach(GameObject root,string hero,bool requireDerived=false){
            // Authored Jawo equipment is mounted on the left grip in V2.
            // Legacy generated assets retain the original right-hand contract.
            bool left=requireDerived&&hero=="jawo";
            var hands=root.GetComponentsInChildren<Transform>(true).Where(t=>left?ReviewWeaponTrail.IsLeftHand(t.name):ReviewWeaponTrail.IsRightHand(t.name)).ToArray();
            if(hands.Length!=1)throw new BuildFailedException("Weapon trail hand binding mismatch: "+hero);
            var hand=hands[0];Vector3 far=Vector3.zero;float best=.0025f;bool derived=false;
            string source="weighted-hand";
            if(requireDerived&&TryWeaponAnchor(root,hand,hero,true,out far)){
                derived=true;source="original-rigid-weapon";
            }
            // Full-detail mesh only; use bind-space weighted vertices so the anchor follows
            // the imported rig and its coordinate conversion rather than assuming axes.
            if(!derived)foreach(var skin in root.GetComponentsInChildren<SkinnedMeshRenderer>(true).Where(s=>!s.name.StartsWith("Private LOD ",StringComparison.Ordinal)&&s.name!="Mobile LOD1")){
                var mesh=skin.sharedMesh;if(!mesh||!mesh.isReadable)continue;
                int bone=Array.IndexOf(skin.bones,hand);if(bone<0||bone>=mesh.bindposes.Length)continue;
                var vertices=mesh.vertices;var weights=mesh.boneWeights;if(weights.Length!=vertices.Length)continue;
                var bind=mesh.bindposes[bone];
                for(int i=0;i<vertices.Length;i++){
                    var w=weights[i];float influence=(w.boneIndex0==bone?w.weight0:0)+(w.boneIndex1==bone?w.weight1:0)+(w.boneIndex2==bone?w.weight2:0)+(w.boneIndex3==bone?w.weight3:0);
                    if(influence<.85f)continue;var local=bind.MultiplyPoint3x4(vertices[i]);
                    // Imported joints may use centimeters or meters; compare the
                    // final normalized world-space length, not raw bone units.
                    float length=hand.TransformVector(local).sqrMagnitude;
                    if(!ReviewWeaponTrail.Finite(local)||float.IsNaN(length)||float.IsInfinity(length)||length<=best||length>4)continue;
                    best=length;far=local;derived=true;
                }
            }
            if(!derived&&requireDerived&&TryWeaponAnchor(root,hand,hero,false,out far)){
                derived=true;source="replacement-rigid-weapon";
            }
            if(!derived&&requireDerived)throw new BuildFailedException("No eligible imported hand or rigid weapon geometry for private candidate: "+hero+"; grip="+hand.name);
            if(!derived)far=ReviewWeaponTrail.FallbackAnchor(hero);
            root.AddComponent<ReviewWeaponTrail>().Configure(hand,far,derived,left);
            if(derived&&requireDerived)Debug.Log("AUTHORED_WEAPON_TRAIL_PASS: "+hero+"; source="+source+"; grip="+hand.name);
            if(!derived)Debug.LogWarning("Weapon trail uses equipment-dimension anchor, mesh not readable or no suitable weighted vertex: "+hero);
        }
    }
}
