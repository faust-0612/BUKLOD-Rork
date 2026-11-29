using System;
using System.Collections.Generic;
using System.Linq;
using UnityEditor;
using UnityEditor.Build;
using UnityEngine;
namespace Buklod.Empire.Editor {
    internal static class AuthoredHeroIntegration {
        internal static bool IsHero(string id)=>AuthoredRosterBuildGate.Active&&HeroKitCatalog.All.Any(x=>x.Id==id);
        // Exact original KayKit clips documented by the licensed roster audit.
        // Preserve the original canonical mappings; add independent tier states.
        internal static Dictionary<string,string> AttackVariants(string id){
            var result=new Dictionary<string,string>(StringComparer.Ordinal);
            switch(id){
                case "mitch":result.Add("AttackBase","1H_Ranged_Shoot");result.Add("AttackAdvanced","2H_Ranged_Shoot");break;
                case "niel":case "christian":result.Add("AttackBase","1H_Melee_Attack_Chop");break;
                case "phan":result.Add("AttackAdvanced","EmpireRetarget_RoleAttackAdvanced");break;
                case "quin":result.Add("AttackBase","EmpireRetarget_RoleAttackBase");result.Add("AttackAdvanced","EmpireRetarget_RoleAttackAdvanced");break;
                case "ace":case "angel":case "ellusur":case "vhen":case "trudice":
                    result.Add("AttackBase","EmpireRetarget_RoleAttackBase");break;
            }
            return result;
        }
        internal static Dictionary<string,AnimationClip> ResolveAttackVariants(string id,AnimationClip[] imported){
            var result=new Dictionary<string,AnimationClip>(StringComparer.Ordinal);
            foreach(var pair in AttackVariants(id)){
                var clips=imported.Where(c=>c&&c.name==pair.Value&&Finite(c.length)&&c.length>0).ToArray();
                if(clips.Length!=1)throw new BuildFailedException("Missing exact authored stance clip: "+id+"/"+pair.Key+" <- "+pair.Value);
                result.Add(pair.Key,clips[0]);
            }
            return result;
        }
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
                var plate=Find(root,spec.basePath,spec.baseKind,id,used);var trim=Find(root,spec.advancedPath,spec.advancedKind,id,used);
                if(plate.transform.IsChildOf(trim.transform)||trim.transform.IsChildOf(plate.transform))
                    throw new BuildFailedException("Nested gear tiers cannot be toggled independently: "+id);
                mounts.Add(new ReviewEquipmentVisual.Mount{slot=spec.slot,basePlate=plate,advancedTrim=trim,baseTwoHanded=spec.baseTwoHanded,advancedTwoHanded=spec.advancedTwoHanded});
            }
            foreach(var m in mounts){m.basePlate.SetActive(false);m.advancedTrim.SetActive(false);}
            var component=owner.AddComponent<ReviewEquipmentVisual>();
            component.mounts=mounts.ToArray();
            component.authoredReplacement=true;
            component.originalMounts=AuthoredRosterBuildGate.OriginalGear(id).Select(spec=>{
                var node=FindOriginal(root,spec,id,used);
                node.SetActive(spec.visibleWhenUnequipped);
                return new ReviewEquipmentVisual.OriginalMount{slot=spec.slot,node=node,visibleWhenUnequipped=spec.visibleWhenUnequipped,twoHanded=spec.twoHanded};
            }).ToArray();
            ValidateEquipment(owner,id);
        }
        internal static Transform[] GearRoots(GameObject root,string id){
            return AuthoredRosterBuildGate.Gear(id).SelectMany(g=>new[]{g.basePath,g.advancedPath}).Select(path=>{
                var t=root.transform.Find(path);
                if(!t||t==root.transform)throw new BuildFailedException("Missing authored gear root: "+id+"/"+path);
                return t;
            }).ToArray();
        }
        internal static bool Within(Transform node,Transform[] gear)=>
            gear.Any(g=>node==g||node.IsChildOf(g));
        internal static SkinnedMeshRenderer[] BodySkins(GameObject root,string id){
            var gear=GearRoots(root,id);
            return root.GetComponentsInChildren<SkinnedMeshRenderer>(true)
                .Where(s=>!Within(s.transform,gear)).ToArray();
        }
        static bool Finite(float v)=>!float.IsNaN(v)&&!float.IsInfinity(v);
        static bool ValidMaterials(Renderer r)=>r.sharedMaterials.Length>0&&r.sharedMaterials.All(m=>m);
        static bool PositiveWeight(float weight)=>Finite(weight)&&weight>0f;
        // Map only actual positive-weight influences, not every joint listed
        // in a glTF skin. A boot cannot introduce an independent skeleton.
        static HashSet<Transform> WeightedBones(SkinnedMeshRenderer skin,string label){
            var mesh=skin.sharedMesh;
            if(!mesh||!mesh.isReadable||mesh.vertexCount<3||skin.bones.Length==0||
               skin.bones.Any(b=>!b)||skin.bones.Distinct().Count()!=skin.bones.Length||
               mesh.bindposes.Length!=skin.bones.Length)
                throw new BuildFailedException("Invalid readable imported skin: "+label);
            foreach(var pose in mesh.bindposes)
                for(int i=0;i<16;i++)if(!Finite(pose[i]))
                    throw new BuildFailedException("Nonfinite bind pose: "+label);
            var counts=mesh.GetBonesPerVertex();
            var weights=mesh.GetAllBoneWeights();
            if(counts.Length!=mesh.vertexCount)throw new BuildFailedException("Skin vertex weight count mismatch: "+label);
            var result=new HashSet<Transform>();
            int offset=0;
            for(int v=0;v<counts.Length;v++){
                int count=counts[v];
                if(count==0||offset+count>weights.Length)throw new BuildFailedException("Unweighted skin vertex: "+label);
                float sum=0f;
                for(int j=0;j<count;j++){
                    var w=weights[offset++];
                    if(!Finite(w.weight)||w.weight<0f||w.boneIndex<0||w.boneIndex>=skin.bones.Length)
                        throw new BuildFailedException("Invalid skin influence: "+label);
                    sum+=w.weight;
                    if(PositiveWeight(w.weight))result.Add(skin.bones[w.boneIndex]);
                }
                if(Mathf.Abs(sum-1f)>.01f)throw new BuildFailedException("Skin weights not normalized: "+label);
            }
            if(offset!=weights.Length||result.Count==0)throw new BuildFailedException("Skin influence buffer mismatch: "+label);
            return result;
        }
        static bool ImportedFrom(Mesh mesh,string expected)=>
            mesh&&AssetDatabase.GetAssetPath(mesh)==expected;
        static void ValidateSkinnedBoot(GameObject root,Transform node,string id,string expected){
            var body=BodySkins(root,id).Where(s=>ImportedFrom(s.sharedMesh,expected)).ToArray();
            if(body.Length==0)throw new BuildFailedException("Missing original body skin: "+id);
            var roots=GearRoots(root,id);
            var bodyBones=new HashSet<Transform>(body.SelectMany(s=>WeightedBones(s,id+"/body")));
            var bootSkins=node.GetComponentsInChildren<SkinnedMeshRenderer>(true);
            var allRenderers=node.GetComponentsInChildren<Renderer>(true);
            if(bootSkins.Length==0||allRenderers.Length!=bootSkins.Length)
                throw new BuildFailedException("Skinned boot must contain only imported skinned surfaces: "+node.name);
            var usedBones=new HashSet<Transform>();
            foreach(var skin in bootSkins){
                if(!ImportedFrom(skin.sharedMesh,expected)||!ValidMaterials(skin)||
                   skin.bones.Any(b=>!b||!b.IsChildOf(root.transform)||Within(b,roots))||
                   (skin.rootBone&&(!skin.rootBone.IsChildOf(root.transform)||Within(skin.rootBone,roots))))
                    throw new BuildFailedException("Skinned boot asset or rig mismatch: "+node.name);
                var influences=WeightedBones(skin,id+"/"+node.name);
                if(!influences.IsSubsetOf(bodyBones))
                    throw new BuildFailedException("Boot uses unrelated or nondeforming body bone: "+node.name);
                // Compare imported inverse bind poses in common model space.
                // Different mesh-local origins are permitted; rest rig drift is not.
                var poses=skin.sharedMesh.bindposes;
                foreach(var b in influences){
                    int index=Array.IndexOf(skin.bones,b);
                    bool compatible=false;
                    foreach(var reference in body){
                        int j=Array.IndexOf(reference.bones,b);
                        if(j<0)continue;
                        var expectedPose=reference.sharedMesh.bindposes[j]*
                            reference.transform.worldToLocalMatrix*skin.transform.localToWorldMatrix;
                        bool same=true;
                        for(int k=0;k<16;k++)
                            if(!Finite(expectedPose[k])||Mathf.Abs(poses[index][k]-expectedPose[k])>.001f){same=false;break;}
                        if(same){compatible=true;break;}
                    }
                    if(!compatible)throw new BuildFailedException("Boot inverse bind pose drift: "+node.name+"/"+b.name);
                }
                usedBones.UnionWith(influences);
            }
            if(usedBones.Count<2)throw new BuildFailedException("Skinned boot lacks independent foot/shin influences: "+node.name);
        }
        static GameObject Find(GameObject root,string path,string kind,string id,HashSet<GameObject> used){
            var node=root.transform.Find(path);
            if(!node||node==root.transform||!used.Add(node.gameObject))throw new BuildFailedException("Missing or reused authored gear node: "+path);
            if(node.GetComponentsInChildren<Collider>(true).Length!=0||node.GetComponentsInChildren<Animator>(true).Length!=0)
                throw new BuildFailedException("Gear contains independent gameplay or animation components: "+path);
            string expected=AuthoredRosterBuildGate.ImportedModelPath(id);
            if(kind=="skinned"){
                ValidateSkinnedBoot(root,node,id,expected);
                return node.gameObject;
            }
            // glTF importers may split a multipart mesh by primitive/material.
            // Accept only original rigid imported surfaces under this exact
            // independent mount root, never a body joint or another gear root.
            var renderers=node.GetComponentsInChildren<Renderer>(true);
            if(renderers.Length==0||renderers.Any(r=>!(r is MeshRenderer)||!ValidMaterials(r)||
               !r.GetComponent<MeshFilter>()||!ImportedFrom(r.GetComponent<MeshFilter>().sharedMesh,expected)||
               r.GetComponent<MeshFilter>().sharedMesh.vertexCount<3))
                throw new BuildFailedException("Invalid authored rigid gear: "+path);
            var bones=new HashSet<Transform>(BodySkins(root,id).SelectMany(x=>x.bones));
            if(bones.Any(b=>b&&(b==node||b.IsChildOf(node))))
                throw new BuildFailedException("Gear root contains a body joint: "+path);
            bool bound=false;for(var parent=node.parent;parent&&parent!=root.transform;parent=parent.parent)if(bones.Contains(parent)){bound=true;break;}
            if(!bound)throw new BuildFailedException("Authored gear not attached to weighted joint: "+path);
            return node.gameObject;
        }
        static GameObject FindOriginal(GameObject root,AuthoredRosterBuildGate.OriginalGearRow spec,string id,HashSet<GameObject> used){
            var node=root.transform.Find(spec.path);
            if(!node||node==root.transform||!used.Add(node.gameObject))
                throw new BuildFailedException("Missing original equipment prop: "+id+"/"+spec.path);
            if(node.GetComponentsInChildren<SkinnedMeshRenderer>(true).Length!=0||
               node.GetComponentsInChildren<Animator>(true).Length!=0||
               node.GetComponentsInChildren<Collider>(true).Length!=0)
                throw new BuildFailedException("Original prop visibility cannot disable body/rig/gameplay: "+spec.path);
            var bones=new HashSet<Transform>(BodySkins(root,id).SelectMany(s=>s.bones).Where(b=>b));
            if(bones.Any(b=>b==node||b.IsChildOf(node)))
                throw new BuildFailedException("Original prop contains a body joint: "+spec.path);
            var renderers=node.GetComponentsInChildren<Renderer>(true);
            string expected=AuthoredRosterBuildGate.ImportedModelPath(id);
            if(renderers.Length==0||renderers.Any(r=>!(r is MeshRenderer)||!ValidMaterials(r)||
                !r.GetComponent<MeshFilter>()||!ImportedFrom(r.GetComponent<MeshFilter>().sharedMesh,expected)))
                throw new BuildFailedException("Original prop must be an imported rigid mesh: "+spec.path);
            return node.gameObject;
        }
        internal static void ValidateEquipment(GameObject root,string id){
            var component=root.GetComponent<ReviewEquipmentVisual>();var specs=AuthoredRosterBuildGate.Gear(id);
            var animator=root.GetComponentInChildren<Animator>(true);
            if(!animator)throw new BuildFailedException("Missing authored animation root: "+id);
            var rig=animator.gameObject;
            if(!component||!component.authoredReplacement||component.mounts==null||component.mounts.Length!=specs.Length)throw new BuildFailedException("Authored gear mounts missing: "+id);
            var used=new HashSet<GameObject>();
            for(int i=0;i<specs.Length;i++){
                var row=specs[i];var mount=component.mounts[i];
                var plate=Find(rig,row.basePath,row.baseKind,id,used);var trim=Find(rig,row.advancedPath,row.advancedKind,id,used);
                if(mount==null||mount.slot!=row.slot||mount.basePlate!=plate||mount.advancedTrim!=trim||mount.baseTwoHanded!=row.baseTwoHanded||mount.advancedTwoHanded!=row.advancedTwoHanded||plate.activeSelf||trim.activeSelf)
                    throw new BuildFailedException("Authored gear dependency or visibility mismatch: "+id+"/"+row.slot);
            }
            var originals=AuthoredRosterBuildGate.OriginalGear(id);
            if(component.originalMounts==null||component.originalMounts.Length!=originals.Length)
                throw new BuildFailedException("Missing original equipment visibility bindings: "+id);
            for(int i=0;i<originals.Length;i++){
                var row=originals[i];var m=component.originalMounts[i];
                var node=FindOriginal(rig,row,id,used);
                if(m==null||m.slot!=row.slot||m.node!=node||m.visibleWhenUnequipped!=row.visibleWhenUnequipped||m.twoHanded!=row.twoHanded||
                   node.activeSelf!=row.visibleWhenUnequipped)
                    throw new BuildFailedException("Original prop visibility binding mismatch: "+id+"/"+row.path);
            }
        }
    }
}
