using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using UnityEditor;
using UnityEditor.Build;
using UnityEngine;
using Object=UnityEngine.Object;

namespace Buklod.Empire.Editor {
    // Diagnostic only. No scene/catalog/prefab used by an APK is modified.
    internal static class AuthoredNativeGeometryReview {
        const string Input="Tools/ReviewOutput/authored-native-geometry-review/input.json";
        const string Source="Tools/ReviewOutput/authored-combat-gear-role-motion-v3";
        const string Report="Tools/ReviewOutput/authored-native-geometry-review/receipt.json";
        const string Models=AuthoredRosterBuildGate.GeometryReviewModels;
        [Serializable] sealed class Inputs {public string status,sourceReceiptSha256;public AuthoredRosterBuildGate.Row[] heroes;}
        [Serializable] sealed class Result {public string id,status,error;public int clips,poses,gearMounts,bodyLods,attackVariants;public string fullSha256,lodSha256;}
        [Serializable] sealed class Receipt {public string status,inputSha256;public Result[] heroes;public int passed;public bool visualApproved,productionApproved,nativeBuildGateOpened;}
        static string Hash(string path){using(var f=File.OpenRead(path))using(var h=SHA256.Create())return BitConverter.ToString(h.ComputeHash(f)).Replace("-","").ToLowerInvariant();}
        static void Need(bool ok,string msg){if(!ok)throw new BuildFailedException(msg);}
        static bool Finite(float f)=>!float.IsNaN(f)&&!float.IsInfinity(f);
        sealed class Pose {
            readonly Transform[] nodes;readonly Vector3[] p,s;readonly Quaternion[] q;
            public Pose(GameObject root){nodes=root.GetComponentsInChildren<Transform>(true);p=nodes.Select(t=>t.localPosition).ToArray();s=nodes.Select(t=>t.localScale).ToArray();q=nodes.Select(t=>t.localRotation).ToArray();}
            public void Reset(){for(int i=0;i<nodes.Length;i++){nodes[i].localPosition=p[i];nodes[i].localRotation=q[i];nodes[i].localScale=s[i];}}
            public void Validate(){foreach(var t in nodes){var m=t.localToWorldMatrix;for(int j=0;j<16;j++)Need(Finite(m[j]),"Nonfinite pose "+t.name);}}
        }
        static void Import(string source,string dest,string hash){
            Need(Hash(source)==hash,"Changed candidate "+source);
            File.Copy(source,dest,false);
            AssetDatabase.ImportAsset(dest,ImportAssetOptions.ForceSynchronousImport|ImportAssetOptions.ForceUpdate);
            Need(AssetDatabase.LoadAssetAtPath<GameObject>(dest)!=null,"GLB import failed "+dest);
        }
        static void TestVisibility(ReviewEquipmentVisual visual,int level){
            visual.ApplyPreviewLook(level);
            var weapon=visual.mounts.Single(m=>m.slot=="weapon");
            int tier=level>=3?3:level;
            bool two=ReviewEquipmentVisual.UsesTwoHands(weapon,tier)||(tier==0&&visual.originalMounts.Any(m=>m.slot=="weapon"&&m.visibleWhenUnequipped&&m.twoHanded));
            foreach(var m in visual.mounts){
                int expected=level>=2||level==1&&(m.slot=="armor"||m.slot=="weapon")?tier:0;
                if(m.slot=="shield"&&two)expected=0;
                Need(m.basePlate.activeSelf==ReviewEquipmentVisual.ShowBase(expected,true)&&m.advancedTrim.activeSelf==ReviewEquipmentVisual.ShowAdvanced(expected),"Equipment tier visibility mismatch "+m.slot);
                Need(!(m.basePlate.activeSelf&&m.advancedTrim.activeSelf),"Duplicate equipment tier "+m.slot);
            }
            foreach(var m in visual.originalMounts){
                int expected=m.slot=="weapon"?tier:level>=2?tier:0;
                bool active=m.visibleWhenUnequipped&&expected==0&&!(m.slot=="shield"&&two);
                Need(m.node.activeSelf==active,"Original prop visibility mismatch "+m.node.name);
            }
        }
        public static void Run(){
            Need(!BuildPipeline.isBuildingPlayer,"Diagnostic cannot execute in a build.");
            var input=JsonUtility.FromJson<Inputs>(File.ReadAllText(Input));
            Need(input!=null&&input.status=="AUTHORED_GEOMETRY_DIAGNOSTIC_ONLY"&&
                 input.sourceReceiptSha256==Hash(Source+"/receipt.json"),"Invalid source receipt");
            Need(!Directory.Exists(Models)&&!AssetDatabase.IsValidFolder(Models),"Review folder already exists; preserve and inspect it");
            AssetDatabase.CreateFolder("Assets","__BuklodAuthoredGeometryReview");
            Need(AssetDatabase.IsValidFolder(Models),"Cannot create isolated review folder");
            var results=new List<Result>();
            try{
                using(AuthoredRosterBuildGate.BeginGeometryReview(input.heroes)){
                    foreach(var row in input.heroes){
                        var result=new Result{id=row.id,status="BLOCKED",fullSha256=row.fullSha256,lodSha256=row.lodSha256};
                        GameObject wrapper=null,instance=null;Mesh baked=null;
                        try{
                            string full=Models+"/"+row.id+".glb",low=Models+"/"+row.id+"_lod1.glb";
                            Import(Source+"/"+row.id+"/full.glb",full,row.fullSha256);
                            Import(Source+"/"+row.id+"/lod.glb",low,row.lodSha256);
                            var model=AssetDatabase.LoadAssetAtPath<GameObject>(full);
                            instance=(GameObject)PrefabUtility.InstantiatePrefab(model);
                            Need(instance!=null,"Instantiation failed");
                            if(PrefabUtility.IsPartOfPrefabInstance(instance))PrefabUtility.UnpackPrefabInstance(instance,PrefabUnpackMode.Completely,InteractionMode.AutomatedAction);
                            var imported=AssetDatabase.LoadAllAssetsAtPath(full).OfType<AnimationClip>().Where(c=>c.length>0).ToArray();
                            var clips=AuthoredRosterBuildGate.ResolveMotion(row.id,CandidateReviewComposer.HeroClips,imported);
                            result.clips=clips.Count;
                            var variants=AuthoredHeroIntegration.ResolveAttackVariants(row.id,imported);
                            result.attackVariants=variants.Count;
                            foreach(var pair in variants)clips.Add(pair.Key,pair.Value);
                            foreach(var clip in clips.Values)AuthoredHeroIntegration.ValidateClip(instance,clip,row.id);
                            foreach(var animator in instance.GetComponentsInChildren<Animator>(true))
                                if(animator.gameObject!=instance)Object.DestroyImmediate(animator);
                            if(!instance.GetComponent<Animator>())instance.AddComponent<Animator>();
                            HeroLodReviewImporter.Attach(instance,row.id,Models);
                            result.bodyLods=instance.GetComponent<LODGroup>().GetLODs().Length;
                            wrapper=new GameObject(row.id+" diagnostic");instance.transform.SetParent(wrapper.transform,false);
                            AuthoredHeroIntegration.AttachEquipment(instance,row.id,wrapper);
                            AuthoredHeroPlacement.Normalize(instance,wrapper.transform);
                            ReviewWeaponTrailComposer.Attach(wrapper,row.id,true);
                            var visual=wrapper.GetComponent<ReviewEquipmentVisual>();
                            result.gearMounts=visual.mounts.Length*2;
                            for(int level=0;level<=3;level++)TestVisibility(visual,level);
                            visual.ResetVisual();AuthoredHeroIntegration.ValidateEquipment(wrapper,row.id);
                            var pose=new Pose(instance);baked=new Mesh();
                            var skins=instance.GetComponentsInChildren<SkinnedMeshRenderer>(true);
                            Need(skins.Length>0,"No imported skins");
                            foreach(var clip in clips.Values){
                                // Sample exact imported action on the actual shared
                                // rig, with each mutually exclusive gear tier.
                                foreach(var tier in new[]{1,3}){
                                    TestVisibility(visual,tier);
                                    foreach(var t in new[]{0f,.25f,.5f,.75f,.99f}){
                                        pose.Reset();clip.SampleAnimation(instance,clip.length*t);pose.Validate();
                                        foreach(var skin in skins){
                                            if(!skin.gameObject.activeInHierarchy)continue;
                                            baked.Clear();skin.BakeMesh(baked);baked.RecalculateBounds();
                                            var extent=baked.bounds.size;
                                            Need(baked.vertexCount==skin.sharedMesh.vertexCount&&baked.vertexCount>0&&
                                                 Finite(extent.sqrMagnitude)&&extent.sqrMagnitude>1e-10f&&
                                                 extent.magnitude<=Mathf.Max(.01f,skin.sharedMesh.bounds.size.magnitude)*5f,
                                                 "Invalid deformation "+clip.name+"/"+skin.name);
                                        }
                                        result.poses++;
                                    }
                                }
                            }
                            pose.Reset();visual.ResetVisual();
                            result.status="NATIVE_GEOMETRY_DIAGNOSTIC_PASS";
                            Debug.Log("NATIVE_HERO_GEOMETRY_PASS "+row.id+" clips="+result.clips+" poses="+result.poses);
                        }catch(Exception e){result.error=e.GetType().Name+": "+e.Message;Debug.LogWarning("NATIVE_HERO_GEOMETRY_BLOCKED "+row.id+" "+result.error);}
                        finally{
                            if(baked)Object.DestroyImmediate(baked);
                            if(wrapper)Object.DestroyImmediate(wrapper);else if(instance)Object.DestroyImmediate(instance);
                        }
                        results.Add(result);
                    }
                }
            }finally{
                // Only remove the folder created by this diagnostic.
                AssetDatabase.DeleteAsset(Models);
                var receipt=new Receipt{status="NATIVE_GEOMETRY_DIAGNOSTIC_ONLY",inputSha256=Hash(Input),heroes=results.ToArray(),
                    passed=results.Count(r=>r.status=="NATIVE_GEOMETRY_DIAGNOSTIC_PASS"),visualApproved=false,productionApproved=false,nativeBuildGateOpened=false};
                File.WriteAllText(Report,JsonUtility.ToJson(receipt,true));
            }
            Need(results.Count==13&&results.All(r=>r.status=="NATIVE_GEOMETRY_DIAGNOSTIC_PASS"),"Some heroes failed native geometry diagnostic; inspect "+Report);
        }
    }
}
