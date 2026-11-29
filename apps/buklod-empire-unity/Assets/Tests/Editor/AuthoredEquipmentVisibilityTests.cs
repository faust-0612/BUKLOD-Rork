using NUnit.Framework;
using UnityEngine;

namespace Buklod.Empire.Tests {
    public sealed class AuthoredEquipmentVisibilityTests {
        [Test] public void AuthoredTiersReplaceWhileLegacyTrimRemainsAdditive(){
            for(int tier=0;tier<=4;tier++){
                Assert.AreEqual(tier>0&&tier<3,ReviewEquipmentVisual.ShowBase(tier,true));
                Assert.AreEqual(tier>0,ReviewEquipmentVisual.ShowBase(tier,false));
                Assert.AreEqual(tier>=3,ReviewEquipmentVisual.ShowAdvanced(tier));
            }
        }
        static GameObject Node(GameObject root,string name){
            var node=new GameObject(name);
            node.transform.SetParent(root.transform,false);
            return node;
        }
        [Test] public void AuthoredPreviewUsesOriginalScaleAndSuppressesConflictingProps(){
            var root=new GameObject("Authored equipment test");
            try{
                var visual=root.AddComponent<ReviewEquipmentVisual>();
                visual.authoredReplacement=true;
                var weapon=new ReviewEquipmentVisual.Mount{
                    slot="weapon",basePlate=Node(root,"base sword"),
                    advancedTrim=Node(root,"advanced staff"),advancedTwoHanded=true};
                var shield=new ReviewEquipmentVisual.Mount{
                    slot="shield",basePlate=Node(root,"base shield"),advancedTrim=Node(root,"advanced shield")};
                var original=Node(root,"original weapon");
                var originalShield=Node(root,"original shield");
                var hiddenVariant=Node(root,"unused weapon variant");
                var scale=new Vector3(.8f,1.1f,.95f);
                weapon.basePlate.transform.localScale=scale;
                visual.mounts=new[]{weapon,shield};
                visual.originalMounts=new[]{
                    new ReviewEquipmentVisual.OriginalMount{slot="weapon",node=original,visibleWhenUnequipped=true},
                    new ReviewEquipmentVisual.OriginalMount{slot="shield",node=originalShield,visibleWhenUnequipped=true},
                    new ReviewEquipmentVisual.OriginalMount{slot="weapon",node=hiddenVariant,visibleWhenUnequipped=false}};
                visual.ApplyPreviewLook(0);
                Assert.IsTrue(original.activeSelf);
                Assert.IsTrue(originalShield.activeSelf);
                Assert.IsFalse(hiddenVariant.activeSelf);
                Assert.IsFalse(weapon.basePlate.activeSelf);
                visual.ApplyPreviewLook(2);
                Assert.IsTrue(weapon.basePlate.activeSelf);
                Assert.IsTrue(shield.basePlate.activeSelf);
                Assert.IsFalse(original.activeSelf);
                Assert.IsFalse(originalShield.activeSelf);
                Assert.AreEqual(scale,weapon.basePlate.transform.localScale);
                visual.ApplyPreviewLook(3);
                Assert.IsFalse(weapon.basePlate.activeSelf);
                Assert.IsTrue(weapon.advancedTrim.activeSelf);
                Assert.IsFalse(shield.basePlate.activeSelf);
                Assert.IsFalse(shield.advancedTrim.activeSelf);
                Assert.IsFalse(originalShield.activeSelf);
                Assert.AreEqual(scale,weapon.basePlate.transform.localScale);
                visual.ResetVisual();
                Assert.IsFalse(weapon.advancedTrim.activeSelf);
                Assert.IsFalse(shield.advancedTrim.activeSelf);
                Assert.IsTrue(original.activeSelf);
                Assert.IsTrue(originalShield.activeSelf);
                Assert.IsFalse(hiddenVariant.activeSelf);
            }finally{Object.DestroyImmediate(root);}
        }
    }
}
