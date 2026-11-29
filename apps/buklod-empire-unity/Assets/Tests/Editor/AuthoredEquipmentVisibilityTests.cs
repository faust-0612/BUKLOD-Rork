using System.Linq;
using System.Reflection;
using NUnit.Framework;
using UnityEngine;

namespace Buklod.Empire.Tests {
    public sealed class AuthoredEquipmentVisibilityTests {
        [Test] public void RigidLodSurfaceRequiresUniqueMatchingFullRigPath(){
            var importer=System.AppDomain.CurrentDomain.GetAssemblies()
                .Select(a=>a.GetType("Buklod.Empire.Editor.HeroLodReviewImporter"))
                .Single(a=>a!=null);
            var match=importer.GetMethod("HasMatchingRigidSurface",BindingFlags.Static|BindingFlags.NonPublic);
            Assert.NotNull(match);
            var high=new GameObject("Full");
            var low=new GameObject("LOD");
            var mesh=new Mesh{subMeshCount=1};
            try{
                var fullFace=Node(high,"Face");
                fullFace.AddComponent<MeshFilter>().sharedMesh=mesh;
                fullFace.AddComponent<MeshRenderer>();
                low.AddComponent<MeshFilter>().sharedMesh=mesh;
                var renderer=low.AddComponent<MeshRenderer>();
                Assert.True((bool)match.Invoke(null,new object[]{high.transform,"Face",renderer}));
                Assert.False((bool)match.Invoke(null,new object[]{high.transform,"Missing",renderer}));
                var duplicate=Node(high,"Face");
                duplicate.AddComponent<MeshFilter>().sharedMesh=mesh;
                duplicate.AddComponent<MeshRenderer>();
                Assert.False((bool)match.Invoke(null,new object[]{high.transform,"Face",renderer}));
            }finally{
                UnityEngine.Object.DestroyImmediate(high);
                UnityEngine.Object.DestroyImmediate(low);
                UnityEngine.Object.DestroyImmediate(mesh);
            }
        }
        [Test] public void AuthoredTiersReplaceWhileLegacyTrimRemainsAdditive(){
            for(int tier=0;tier<=4;tier++){
                Assert.AreEqual(tier>0&&tier<3,ReviewEquipmentVisual.ShowBase(tier,true));
                Assert.AreEqual(tier>0,ReviewEquipmentVisual.ShowBase(tier,false));
                Assert.AreEqual(tier>=3,ReviewEquipmentVisual.ShowAdvanced(tier));
            }
        }
        [TestCase("mitch",0,"AttackBase")]
        [TestCase("mitch",2,"AttackBase")]
        [TestCase("mitch",3,"AttackAdvanced")]
        [TestCase("niel",0,"AttackBase")]
        [TestCase("niel",4,"AttackBase")]
        [TestCase("christian",0,"Attack")]
        [TestCase("christian",1,"AttackBase")]
        [TestCase("christian",3,"Attack")]
        [TestCase("phan",3,"AttackAdvanced")]
        [TestCase("quin",0,"Attack")]
        [TestCase("quin",1,"AttackBase")]
        [TestCase("quin",4,"AttackAdvanced")]
        [TestCase("angel",2,"AttackBase")]
        [TestCase("trudice",3,"Attack")]
        public void AuthoredAttackStateFollowsWeaponStance(string hero,int tier,string action){
            Assert.AreEqual(action,ReviewEquipmentVisual.AuthoredAttackAction(hero,tier));
        }
        [TestCase("hand.r",true)]
        [TestCase("Fist.R",true)]
        [TestCase("hand.l",false)]
        [TestCase("Fist.L",false)]
        [TestCase("handslot.r",false)]
        public void AuthoredHandAliasesAreExact(string name,bool right){
            Assert.AreEqual(right,ReviewWeaponTrail.IsRightHand(name));
        }
        [Test] public void OriginalTwoHandedWeaponSuppressesShieldUntilReplaced(){
            var root=new GameObject("Original two handed test");
            try{
                var visual=root.AddComponent<ReviewEquipmentVisual>();visual.authoredReplacement=true;
                var weapon=new ReviewEquipmentVisual.Mount{slot="weapon",basePlate=Node(root,"base"),advancedTrim=Node(root,"advanced"),advancedTwoHanded=true};
                var shield=new ReviewEquipmentVisual.Mount{slot="shield",basePlate=Node(root,"shield base"),advancedTrim=Node(root,"shield advanced")};
                var original=Node(root,"original two handed");var originalShield=Node(root,"original shield");
                visual.mounts=new[]{weapon,shield};
                visual.originalMounts=new[]{new ReviewEquipmentVisual.OriginalMount{slot="weapon",node=original,visibleWhenUnequipped=true,twoHanded=true},new ReviewEquipmentVisual.OriginalMount{slot="shield",node=originalShield,visibleWhenUnequipped=true}};
                visual.ResetVisual();Assert.True(original.activeSelf);Assert.False(originalShield.activeSelf);
                visual.ApplyPreviewLook(2);Assert.False(original.activeSelf);Assert.True(shield.basePlate.activeSelf);
                visual.ApplyPreviewLook(3);Assert.False(shield.basePlate.activeSelf);Assert.False(shield.advancedTrim.activeSelf);
                visual.ResetVisual();Assert.True(original.activeSelf);Assert.False(originalShield.activeSelf);
            }finally{Object.DestroyImmediate(root);}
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
