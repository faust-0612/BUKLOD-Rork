using System;
using System.Linq;
using UnityEngine;
namespace Buklod.Empire.Editor {
    // Normalize only the imported visual rig. The simulation root remains at the
    // authoritative ground coordinate; root-relative imported curves stay intact.
    internal static class AuthoredHeroPlacement {
        internal const float TargetHeight=1.85f;
        internal static float Factor(Bounds bounds){
            if(!ReviewWeaponTrail.Finite(bounds.center)||!ReviewWeaponTrail.Finite(bounds.size)||bounds.size.y<=.00001f)
                throw new InvalidOperationException("Invalid authored body bounds.");
            float factor=TargetHeight/bounds.size.y;
            if(float.IsNaN(factor)||float.IsInfinity(factor)||factor<=0)
                throw new InvalidOperationException("Invalid authored hero scale.");
            return factor;
        }
        internal static Bounds BodyBounds(GameObject actor){
            var owner=actor.transform.parent;
            var wear=owner?owner.GetComponent<ReviewEquipmentVisual>():null;
            var gear=wear&&wear.authoredReplacement&&wear.mounts!=null
                ?wear.mounts.Where(m=>m!=null).SelectMany(m=>new[]{m.basePlate,m.advancedTrim}).Where(g=>g).Select(g=>g.transform).ToArray()
                :Array.Empty<Transform>();
            var skins=actor.GetComponentsInChildren<SkinnedMeshRenderer>(true).Where(s=>s.sharedMesh&&
                s.name!="Mobile LOD1"&&!s.name.StartsWith("Private LOD ",StringComparison.Ordinal)&&
                !gear.Any(g=>s.transform==g||s.transform.IsChildOf(g))).ToArray();
            if(skins.Length==0)throw new InvalidOperationException("No authored skin for placement.");
            var baked=new Mesh();var result=new Bounds();bool any=false;
            try{
                foreach(var skin in skins){
                    // Unity 6000.3: compensate renderer scale in the baked vertices;
                    // TransformPoint then applies the full hierarchy scale exactly once.
                    baked.Clear();skin.BakeMesh(baked,true);
                    foreach(var v in baked.vertices){
                        var p=skin.transform.TransformPoint(v);
                        if(!ReviewWeaponTrail.Finite(p))throw new InvalidOperationException("Nonfinite authored skin vertex.");
                        if(!any){result=new Bounds(p,Vector3.zero);any=true;}else result.Encapsulate(p);
                    }
                }
            }finally{UnityEngine.Object.DestroyImmediate(baked);}
            if(!any)throw new InvalidOperationException("Empty authored deformation mesh.");
            Factor(result);return result;
        }
        internal static void Normalize(GameObject actor,Transform wrapper){
            if(!actor||!wrapper||actor.transform.parent!=wrapper||wrapper.parent!=null||
                wrapper.position!=Vector3.zero||wrapper.rotation!=Quaternion.identity||wrapper.localScale!=Vector3.one)
                throw new InvalidOperationException("Placement requires an identity simulation wrapper.");
            Bounds bounds=BodyBounds(actor);float factor=Factor(bounds);
            var anchor=new Vector3(bounds.center.x,bounds.min.y,bounds.center.z);
            actor.transform.localScale*=factor;
            actor.transform.localPosition=(actor.transform.localPosition-anchor)*factor;
            // Measure actual deformed geometry after scaling before translating.
            // Correct residual pivot offsets without changing the simulation root.
            var scaled=BodyBounds(actor);
            actor.transform.localPosition-=new Vector3(scaled.center.x,scaled.min.y,scaled.center.z);
            foreach(var group in wrapper.GetComponentsInChildren<LODGroup>(true))group.RecalculateBounds();
            var result=BodyBounds(actor);
            if(Mathf.Abs(result.size.y-TargetHeight)>.005f||Mathf.Abs(result.min.y)>.005f||
               Mathf.Abs(result.center.x)>.005f||Mathf.Abs(result.center.z)>.005f)
                throw new InvalidOperationException($"Authored hero ground alignment failed: {actor.name}; initial={bounds.size.y:R}; factor={factor:R}; final={result.size.y:R}; minY={result.min.y:R}; centerX={result.center.x:R}; centerZ={result.center.z:R}");
            Debug.Log($"AUTHORED_HERO_PLACEMENT_PASS: {actor.name}; height={result.size.y:F5}; ground={result.min.y:F5}");
        }
    }
}
