using NUnit.Framework;
using UnityEngine;
namespace Buklod.Empire.Tests {
    public sealed class AuthoredEquipmentPlacementTests {
        [Test] public void PreviewAndResetPreserveNonUnitArtistScale(){
            var root=new GameObject("fixture");
            try{
                var gear=root.AddComponent<ReviewEquipmentVisual>();
                var plate=new GameObject("artist gear");plate.transform.SetParent(root.transform,false);
                var original=new Vector3(.14f,2.2f,.73f);plate.transform.localScale=original;
                var trim=new GameObject("artist trim");trim.transform.SetParent(root.transform,false);
                gear.mounts=new[]{new ReviewEquipmentVisual.Mount{slot="armor",basePlate=plate,advancedTrim=trim}};
                gear.ResetVisual();
                gear.ApplyPreviewLook(3);Assert.IsTrue(plate.activeSelf);Assert.IsTrue(trim.activeSelf);
                Assert.Less((plate.transform.localScale-original*1.08f).sqrMagnitude,1e-8f);
                gear.ApplyPreviewLook(3);gear.ResetVisual();
                Assert.IsFalse(plate.activeSelf);Assert.IsFalse(trim.activeSelf);
                Assert.Less((plate.transform.localScale-original).sqrMagnitude,1e-8f);
            }finally{Object.DestroyImmediate(root);}
        }
    }
}
