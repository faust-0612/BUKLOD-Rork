using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using UnityEditor;
using UnityEditor.Build;
using UnityEngine;

namespace Buklod.Empire.Editor {
    // A private offline APK must not silently regenerate the previous procedural roster.
    // Missing authored inputs stop the build before scene assembly, not after APK compilation.
    internal static class AuthoredRosterBuildGate {
        const string Source="Tools/ReviewOutput/authored-roster";
        const string Generated=CandidateReviewComposer.Out+"/Models";
        [Serializable] internal sealed class Row {
            public string id,fullSha256,lodSha256,author,sourceUrl,license,licenseEvidence,identityEvidence;
            public GearRow[] gear;
            // Explicit original rigid prop visibility mapping; no inference
            // from node names or hiding body skins.
            public OriginalGearRow[] originalGear;
            public MotionRow[] motion;
            public string motionEvidence;
        }
        [Serializable] internal sealed class MotionRow {
            public string slot,sourceClip;
        }
        [Serializable] internal sealed class GearRow {
            public string slot,basePath,advancedPath;
            // Missing/empty kind preserves the original rigid-only contract.
            public string baseKind,advancedKind;
            public bool baseTwoHanded,advancedTwoHanded;
        }
        [Serializable] internal sealed class OriginalGearRow {
            public string slot,path;
            public bool visibleWhenUnequipped;
        }
        [Serializable] internal sealed class Manifest {
            public string status;
            public Row[] heroes;
        }
        static Dictionary<string,Row> rows;
        internal static bool Active=>rows!=null;
        internal const string GeometryReviewModels="Assets/__BuklodAuthoredGeometryReview";
        static bool geometryReview;
        internal static bool IsGeometryReview=>geometryReview;
        sealed class Lease:IDisposable {public void Dispose(){rows=null;geometryReview=false;}}
        internal static string ImportedModelPath(string id)=>(geometryReview?GeometryReviewModels:Generated)+"/"+id+".glb";
        // Editor-only diagnostic scope. It cannot authorize a build or the
        // actual production candidate source directory.
        internal static IDisposable BeginGeometryReview(Row[] candidates){
            if(Active||BuildPipeline.isBuildingPlayer||candidates==null||candidates.Length!=HeroKitCatalog.All.Count)
                throw new BuildFailedException("Invalid isolated geometry review scope.");
            var result=new Dictionary<string,Row>(StringComparer.Ordinal);
            foreach(var r in candidates){
                if(r==null||!HeroKitCatalog.All.Any(h=>h.Id==r.id)||!IsHash(r.fullSha256)||!IsHash(r.lodSha256)||
                   !ValidGear(r.gear)||r.originalGear==null||!ValidOriginalGear(r.originalGear,r.gear)||
                   !ValidMotionMap(r.motion,r.motionEvidence)||r.motion==null||result.ContainsKey(r.id))
                    throw new BuildFailedException("Invalid isolated review row.");
                result.Add(r.id,r);
            }
            rows=result;geometryReview=true;return new Lease();
        }
        static string Hash(string path){
            if(!File.Exists(path))throw new BuildFailedException("Missing authored hero input: "+path);
            using(var f=File.OpenRead(path))using(var sha=SHA256.Create())
                return BitConverter.ToString(sha.ComputeHash(f)).Replace("-","").ToLowerInvariant();
        }
        static bool IsHash(string h)=>h!=null&&h.Length==64&&h.All(c=>c>='0'&&c<='9'||c>='a'&&c<='f');
        internal static bool ValidRow(Row r){
            if(r==null||!HeroKitCatalog.All.Any(h=>h.Id==r.id)||!IsHash(r.fullSha256)||!IsHash(r.lodSha256)||r.fullSha256==r.lodSha256||
               string.IsNullOrWhiteSpace(r.author)||string.IsNullOrWhiteSpace(r.licenseEvidence)||string.IsNullOrWhiteSpace(r.identityEvidence)||
               (r.license!="CC0-1.0"&&r.license!="CC-BY-4.0"))return false;
            return Uri.TryCreate(r.sourceUrl,UriKind.Absolute,out var uri)&&uri.Scheme=="https"&&string.IsNullOrEmpty(uri.UserInfo);
        }
        internal static bool ValidGear(GearRow[] gear){
            if(gear==null||gear.Length!=7||gear.Any(x=>x==null||string.IsNullOrWhiteSpace(x.slot)))return false;
            var counts=gear.GroupBy(x=>x.slot).ToDictionary(x=>x.Key,x=>x.Count(),StringComparer.Ordinal);
            if(counts.Count!=5||!counts.TryGetValue("armor",out var a)||a!=2||!counts.TryGetValue("boots",out var b)||b!=2||!new[]{"weapon","shield","jewel"}.All(x=>counts.TryGetValue(x,out var n)&&n==1))return false;
            if(gear.Any(x=>!ValidGearKind(x.slot,x.baseKind)||!ValidGearKind(x.slot,x.advancedKind)||
                (x.slot!="weapon"&&(x.baseTwoHanded||x.advancedTwoHanded))))return false;
            var paths=gear.SelectMany(x=>new[]{x.basePath,x.advancedPath}).ToArray();
            if(paths.Any(p=>string.IsNullOrWhiteSpace(p)||p.StartsWith("/")||p.Contains("\\\\")||p.Split('/').Any(part=>string.IsNullOrWhiteSpace(part)||part=="."||part==".."))||paths.Distinct(StringComparer.Ordinal).Count()!=paths.Length)return false;
            return !paths.Any(p=>paths.Any(q=>q!=p&&q.StartsWith(p+"/",StringComparison.Ordinal)));
        }
        internal static bool ValidOriginalGear(OriginalGearRow[] originals,GearRow[] gear){
            // Existing manifests omit this mapping; full integration must
            // explicitly audit original equipment to avoid duplicate props.
            if(originals==null)return true;
            if(originals.Any(x=>x==null||!(x.slot=="weapon"||x.slot=="shield"||x.slot=="jewel")||
                string.IsNullOrWhiteSpace(x.path)||x.path.StartsWith("/")||x.path.Contains("\\")||
                x.path.Split('/').Any(p=>string.IsNullOrWhiteSpace(p)||p=="."||p=="..")))return false;
            var paths=originals.Select(x=>x.path).ToArray();
            if(paths.Distinct(StringComparer.Ordinal).Count()!=paths.Length)return false;
            var all=paths.Concat(gear.SelectMany(x=>new[]{x.basePath,x.advancedPath})).ToArray();
            return all.Distinct(StringComparer.Ordinal).Count()==all.Length&&
                !all.Any(p=>all.Any(q=>q!=p&&q.StartsWith(p+"/",StringComparison.Ordinal)));
        }
        internal static OriginalGearRow[] OriginalGear(string id){
            if(!Active||!rows.TryGetValue(id,out var row)||!ValidGear(row.gear)||!ValidOriginalGear(row.originalGear,row.gear))
                throw new BuildFailedException("Invalid original gear visibility map: "+id);
            return row.originalGear??Array.Empty<OriginalGearRow>();
        }
        internal static bool ValidGearKind(string slot,string kind)=>
            string.IsNullOrEmpty(kind)||kind=="rigid"||(slot=="boots"&&kind=="skinned");
        // Optional explicit bindings allow original licensed clip names to remain
        // unchanged on disk. A supplied map must cover every canonical slot and
        // must not assign the same source clip to two actions.
        internal static bool ValidMotionMap(MotionRow[] motion,string evidence){
            if(motion==null)return string.IsNullOrWhiteSpace(evidence);
            var slots=CandidateReviewComposer.HeroClips;
            return motion.Length==slots.Length&&!string.IsNullOrWhiteSpace(evidence)&&
                motion.All(x=>x!=null&&!string.IsNullOrWhiteSpace(x.slot)&&!string.IsNullOrWhiteSpace(x.sourceClip)&&
                    x.sourceClip==x.sourceClip.Trim()&&slots.Contains(x.slot,StringComparer.Ordinal))&&
                motion.Select(x=>x.slot).Distinct(StringComparer.Ordinal).Count()==slots.Length&&
                motion.Select(x=>x.sourceClip).Distinct(StringComparer.Ordinal).Count()==slots.Length;
        }
        internal static Dictionary<string,AnimationClip> ResolveMotion(string id,string[] required,AnimationClip[] imported){
            if(!Active||!rows.TryGetValue(id,out var row)||!ValidMotionMap(row.motion,row.motionEvidence))
                throw new BuildFailedException("Invalid authored motion mapping: "+id);
            return BindMotion(required,imported,row.motion,id);
        }
        internal static Dictionary<string,AnimationClip> BindMotion(string[] required,AnimationClip[] imported,MotionRow[] motion,string id){
            var result=new Dictionary<string,AnimationClip>(StringComparer.Ordinal);
            var used=new HashSet<AnimationClip>();
            foreach(var slot in required){
                string source=motion==null?slot:motion.Single(x=>x.slot==slot).sourceClip;
                var matches=imported.Where(x=>x&&x.name==source&&x.length>0&&!float.IsNaN(x.length)&&!float.IsInfinity(x.length)).ToArray();
                if(matches.Length!=1||!used.Add(matches[0]))
                    throw new BuildFailedException("Expected one independent original motion: "+id+"/"+slot+" <- "+source);
                result.Add(slot,matches[0]);
            }
            return result;
        }
        internal static GearRow[] Gear(string id){
            if(!Active||!rows.TryGetValue(id,out var row)||!ValidGear(row.gear))throw new BuildFailedException("Missing authored equipment mapping: "+id);
            return row.gear;
        }
        static string Full(string id)=>Source+"/full/"+id+".glb";
        static string Lod(string id)=>Source+"/lod/"+id+".glb";
        internal static IDisposable Begin(){
            if(Active)throw new BuildFailedException("Authored roster scope already active.");
            string manifest=Source+"/manifest.json";
            if(!File.Exists(manifest))throw new BuildFailedException("NEW HERO ROSTER REQUIRED BEFORE APK: "+manifest+". The old generated heroes must not be rebuilt as a visual upgrade.");
            var m=JsonUtility.FromJson<Manifest>(File.ReadAllText(manifest));
            if(m==null||m.status!="AUTHORED_ROSTER_PRIVATE_CANDIDATE"||m.heroes==null||m.heroes.Length!=HeroKitCatalog.All.Count)
                throw new BuildFailedException("All 13 authored hero inputs required.");
            var result=new Dictionary<string,Row>(StringComparer.Ordinal);
            var hashes=new HashSet<string>(StringComparer.Ordinal);
            foreach(var r in m.heroes){
                if(!ValidRow(r)||!ValidGear(r.gear)||!ValidOriginalGear(r.originalGear,r.gear)||!ValidMotionMap(r.motion,r.motionEvidence)||result.ContainsKey(r.id)||!hashes.Add(r.fullSha256)||!hashes.Add(r.lodSha256))
                    throw new BuildFailedException("Invalid, duplicated, or undocumented authored hero.");
                if(Hash(Full(r.id))!=r.fullSha256||Hash(Lod(r.id))!=r.lodSha256)
                    throw new BuildFailedException("Authored hero hash mismatch: "+r.id);
                // The existing generated baseline remains the comparison, never a fallback.
                if(Hash("Tools/ReviewOutput/heroes/"+r.id+".glb")==r.fullSha256||
                   Hash("Tools/ReviewOutput/hero-lod/"+r.id+".glb")==r.lodSha256)
                    throw new BuildFailedException("Unchanged legacy hero geometry input: "+r.id);
                result.Add(r.id,r);
            }
            rows=result;return new Lease();
        }
        internal static string FullPath(string id){
            if(!Active)return null;
            if(geometryReview)throw new BuildFailedException("Diagnostic scope cannot source a build.");
            if(!rows.TryGetValue(id,out var row)||Hash(Full(id))!=row.fullSha256)
                throw new BuildFailedException("Authored hero source changed: "+id);
            return Full(id);
        }
        internal static void CopyLods(string target){
            if(!Active||geometryReview)throw new BuildFailedException("Missing build-authorized authored roster scope.");
            foreach(var pair in rows)if(Hash(Lod(pair.Key))!=pair.Value.lodSha256)
                throw new BuildFailedException("Authored LOD source changed: "+pair.Key);
            foreach(var pair in rows)File.Copy(Lod(pair.Key),target+"/"+pair.Key+"_lod1.glb",true);
        }
        internal static void ValidateDependencies(HashSet<string> dependencies){
            if(!Active||geometryReview)throw new BuildFailedException("APK/preflight requires a non-diagnostic authored roster scope.");
            var catalog=AssetDatabase.LoadAssetAtPath<BattleVisualCatalog>(CandidateReviewComposer.Out+"/OfflineReviewCatalog.asset");
            if(!catalog)throw new BuildFailedException("Offline review catalog missing.");
            foreach(var pair in rows){
                string id=pair.Key,full=Generated+"/"+id+".glb",lod=Generated+"/"+id+"_lod1.glb";
                if(!dependencies.Contains(full)||!dependencies.Contains(lod)||Hash(full)!=pair.Value.fullSha256||Hash(lod)!=pair.Value.lodSha256)
                    throw new BuildFailedException("New authored models not serialized in the actual APK scene: "+id);
                var hero=catalog.heroes.SingleOrDefault(h=>h.id==id);
                if(hero==null||!hero.prefab)throw new BuildFailedException("Missing actual hero prefab: "+id);
                var animator=hero.prefab.GetComponentInChildren<Animator>(true);
                if(!animator)throw new BuildFailedException("Missing actual hero animator: "+id);
                var skins=AuthoredHeroIntegration.BodySkins(animator.gameObject,id);
                if(!skins.Any(s=>s.sharedMesh&&AssetDatabase.GetAssetPath(s.sharedMesh)==full)||
                   !skins.Any(s=>s.sharedMesh&&AssetDatabase.GetAssetPath(s.sharedMesh)==lod))
                    throw new BuildFailedException("Hero prefab still references legacy or unrelated skin: "+id);
                AuthoredHeroIntegration.ValidateEquipment(hero.prefab,id);
                foreach(var suffix in new[]{".tga","-full.tga"})
                    if(!dependencies.Contains(CandidateReviewComposer.Out+"/Portraits/"+id+suffix))
                        throw new BuildFailedException("New roster portrait dependency missing: "+id);
            }
            string material=CandidateReviewComposer.Out+"/ReviewPremiumSkillSurface.mat";
            var mat=AssetDatabase.LoadAssetAtPath<Material>(material);
            if(!dependencies.Contains(material)||!mat||!mat.shader||mat.shader.name!="BUKLOD/PremiumSkillSurface"||
               !mat.shader.isSupported||ShaderUtil.ShaderHasError(mat.shader))
                throw new BuildFailedException("New cinematic skill surfaces not serialized in APK scene.");
            Debug.Log("BUKLOD_AUTHORED_ROSTER_DEPENDENCIES_PASS — 13 exact source/LOD pairs bound to gameplay and portraits. No visual approval inferred.");
        }
    }
}
