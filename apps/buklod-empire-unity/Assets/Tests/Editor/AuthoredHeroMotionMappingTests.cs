using System;
using System.Linq;
using System.Reflection;
using NUnit.Framework;
namespace Buklod.Empire.Tests {
    public sealed class AuthoredHeroMotionMappingTests {
        static readonly string[] Slots={"Idle","Walk","Run","Attack","Skill","Primary","Secondary","Ultimate","LegacyUltimate","Hit","Death","Victory"};
        [Test] public void ExplicitMapRequiresTwelveDistinctExactBindingsAndEvidence(){
            var gate=AppDomain.CurrentDomain.GetAssemblies().Select(a=>a.GetType("Buklod.Empire.Editor.AuthoredRosterBuildGate",false)).First(t=>t!=null);
            var row=gate.GetNestedType("MotionRow",BindingFlags.NonPublic);
            var method=gate.GetMethod("ValidMotionMap",BindingFlags.NonPublic|BindingFlags.Static);
            var array=Array.CreateInstance(row,Slots.Length);
            for(int i=0;i<Slots.Length;i++){
                var x=Activator.CreateInstance(row,true);
                row.GetField("slot").SetValue(x,Slots[i]);
                row.GetField("sourceClip").SetValue(x,"Original_"+Slots[i]);
                array.SetValue(x,i);
            }
            bool Check(Array a,string evidence)=>(bool)method.Invoke(null,new object[]{a,evidence});
            Assert.IsTrue(Check(null,null));
            Assert.IsFalse(Check(null,"orphan evidence"));
            Assert.IsFalse(Check(Array.CreateInstance(row,0),"review"));
            Assert.IsTrue(Check(array,"actual reviewed motion record"));
            Assert.IsFalse(Check(array,""));
            row.GetField("sourceClip").SetValue(array.GetValue(1),"Original_Idle");
            Assert.IsFalse(Check(array,"review"));
            row.GetField("sourceClip").SetValue(array.GetValue(1),"Original_Walk ");
            Assert.IsFalse(Check(array,"review"));
            row.GetField("sourceClip").SetValue(array.GetValue(1),"Original_Walk");
            row.GetField("slot").SetValue(array.GetValue(1),"Idle");
            Assert.IsFalse(Check(array,"review"));
            row.GetField("slot").SetValue(array.GetValue(1),"Walk");
            Assert.IsTrue(Check(array,"review"));
        }
    }
}
