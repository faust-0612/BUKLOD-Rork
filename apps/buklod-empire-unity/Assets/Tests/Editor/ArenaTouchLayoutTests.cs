using NUnit.Framework;
using UnityEngine;
namespace Buklod.Empire.Tests {
    public class ArenaTouchLayoutTests {
        [Test] public void EmpireFontsImportWithSymmetricHudDigits(){
            var hud=UnityEngine.Resources.Load<UnityEngine.Font>("EmpireHud");
            var display=UnityEngine.Resources.Load<UnityEngine.Font>("EmpireDisplay");
            Assert.NotNull(hud);
            Assert.NotNull(display);
            const int size=24;
            hud.RequestCharactersInTexture("0123456789",size,UnityEngine.FontStyle.Normal);
            Assert.True(hud.GetCharacterInfo('0',out var zero,size,UnityEngine.FontStyle.Normal));
            for(char digit='1';digit<='9';digit++){
                Assert.True(hud.GetCharacterInfo(digit,out var info,size,UnityEngine.FontStyle.Normal));
                Assert.AreEqual(zero.advance,info.advance);
            }
        }
        [Test] public void CancelZoneStaysInsideTheSafeArea(){
            var safe=new UnityEngine.Rect(45,15,1100,620);
            var center=MobileBattleInput.CancelCenter(safe);
            Assert.True(MobileBattleInput.InCancelZone(safe,center));
            Assert.False(MobileBattleInput.InCancelZone(safe,safe.center));
            Assert.False(MobileBattleInput.CanCancelSkill(1));
            Assert.True(MobileBattleInput.CanCancelSkill(4));
        }
        [Test] public void ButtonMotionCompressesAndSettlesAtRest(){
            Assert.AreEqual(.92f,ReviewButtonMotion.Evaluate(true,.06f,1),.0001f);
            Assert.AreEqual(1.03f,ReviewButtonMotion.Evaluate(false,.06f,.92f),.0001f);
            Assert.AreEqual(1f,ReviewButtonMotion.Evaluate(false,.15f,.92f),.0001f);
        }
        [Test] public void SafeAreaOffsetsAreHonored(){
            var area=ArenaTouchLayout.Safe(new Rect(100,20,1800,880),2000,900);
            Assert.That(ArenaTouchLayout.Center(area,new Vector2(.5f,.5f)),Is.EqualTo(new Vector2(1000,460)));
        }
        [Test] public void FloatingStickCannotLeaveSafeArea(){
            var area=new Rect(100,20,1800,880);
            Assert.That(ArenaTouchLayout.ClampCenter(area,area.min,80),Is.EqualTo(new Vector2(180,100)));
            Assert.That(ArenaTouchLayout.Stick(Vector2.zero,80),Is.EqualTo(Vector2.zero));
            Assert.That(ArenaTouchLayout.Stick(new Vector2(200,0),80),Is.EqualTo(Vector2.right));
        }
        [Test] public void NearestActionWins(){
            var area=new Rect(0,0,1600,900);
            var points=new[]{Vector2.zero,new Vector2(.85f,.2f),new Vector2(.8f,.2f)};
            Assert.That(ArenaTouchLayout.Nearest(area,points,ArenaTouchLayout.Center(area,points[2])),Is.EqualTo(2));
        }
    }
}
