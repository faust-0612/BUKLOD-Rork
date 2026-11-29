using System.Linq;
using NUnit.Framework;
using UnityEngine;
namespace Buklod.Empire.Tests {
    public sealed class ReviewConfirmedCombatTests {
        [Test] public void EquipmentAccentPreservesSourceMaterial(){
            var shader=UnityEngine.Shader.Find("Universal Render Pipeline/Lit");
            Assert.NotNull(shader);
            var source=new UnityEngine.Material(shader);
            UnityEngine.Material accent=null;
            try{
                var before=source.GetColor("_EmissionColor");
                accent=ReviewEquipmentVisual.AccentMaterial(source);
                Assert.NotNull(accent);
                Assert.AreEqual(before,source.GetColor("_EmissionColor"));
                Assert.True(accent.IsKeywordEnabled("_EMISSION"));
                Assert.Greater(accent.GetColor("_EmissionColor").maxColorComponent,0);
            }finally{
                if(accent)UnityEngine.Object.DestroyImmediate(accent);
                UnityEngine.Object.DestroyImmediate(source);
            }
        }
        [Test] public void ProjectileReceiptsAreBoundedAndRejectInvalidInput(){
            var feed=new ReviewProjectileFeed();
            feed.Add("invalid",Vector2.zero,Vector2.one,0,false);Assert.AreEqual(0,feed.Sequence);
            for(int i=0;i<20;i++)feed.Add("phan",Vector2.zero,Vector2.one,i,false);
            Assert.False(feed.TryGet(4,out _));Assert.True(feed.TryGet(5,out var row));Assert.AreEqual(5,row.Sequence);
            Assert.True(feed.TryGet(20,out row));Assert.AreEqual(19,row.Time);
        }
        [Test] public void DirectedSkillReceiptRequiresARealVisibleHit(){
            var b=new OfflineBattle("trudice");
            Assert.False(b.CastPlayer(SkillSlot.Primary,Vector2.right));
            Assert.AreEqual(0,b.ProjectileFeed.Sequence);
            var enemy=b.Units.First(u=>u.Team!=b.Player.Team&&u.Kind==BattleTargetKind.Hero);
            var position=typeof(BattleUnit).GetProperty(nameof(BattleUnit.Position));
            position.SetValue(b.Player,new Vector2(150,110));
            position.SetValue(enemy,b.Player.Position+Vector2.right*4);
            float before=enemy.State.Health;
            Assert.True(b.CastPlayer(SkillSlot.Primary,Vector2.right));
            Assert.Less(enemy.State.Health,before);
            Assert.True(b.ProjectileFeed.TryGet(1,out var receipt));
            Assert.True(receipt.Skill);
            Assert.AreEqual(enemy.Position,receipt.To);
        }
        [TestCase("pigment_bolt",SkillAimShape.Cone,13f)]
        [TestCase("groundbreaker",SkillAimShape.Circle,6f)]
        [TestCase("conviction_dash",SkillAimShape.Line,5.5f)]
        [TestCase("foundation_wall",SkillAimShape.Placement,4f)]
        [TestCase("turning_page",SkillAimShape.None,0f)]
        public void AimGuideUsesSkillGeometry(string id,object expected,float distance){
            Assert.AreEqual(expected,HeroSkillRules.AimShape(id,out float range));
            Assert.AreEqual(distance,range);
        }
        [Test] public void HeavyFeedbackRequiresCriticalOrSignificantHealthLoss(){
            Assert.False(BattleView.IsHeavyImpact(false,.19f));
            Assert.True(BattleView.IsHeavyImpact(false,.20f));
            Assert.True(BattleView.IsHeavyImpact(true,.01f));
        }
        [Test] public void PresentationMathIsFiniteAndBounded(){
            Assert.AreEqual(0,ReviewCombatOverlay.Fraction(float.NaN,100));
            Assert.AreEqual(1,ReviewCombatOverlay.Fraction(200,100));
            Assert.AreEqual(0,ReviewCombatOverlay.DamageNumber(-5));
            Assert.AreEqual(99999,ReviewCombatOverlay.DamageNumber(1e8f));
            Assert.AreEqual(Vector3.zero,ReviewProjectileEffects.Point(Vector3.zero,Vector3.one,0,false));
            Assert.LessOrEqual(Vector3.Distance(Vector3.one,ReviewProjectileEffects.Point(Vector3.zero,Vector3.one,1,true)),.00001f);
        }
    }
}
