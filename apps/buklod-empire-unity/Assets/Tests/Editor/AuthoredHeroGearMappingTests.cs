using System;
using System.Linq;
using System.Reflection;
using NUnit.Framework;
namespace Buklod.Empire.Tests {
    public sealed class AuthoredHeroGearMappingTests {
        [Test] public void ExactSevenIndependentArtistMountsRequired(){
            var gate=AppDomain.CurrentDomain.GetAssemblies().Select(a=>a.GetType("Buklod.Empire.Editor.AuthoredRosterBuildGate",false)).First(t=>t!=null);
            var row=gate.GetNestedType("GearRow",BindingFlags.NonPublic);
            var method=gate.GetMethod("ValidGear",BindingFlags.NonPublic|BindingFlags.Static);
            var slots=new[]{"weapon","shield","armor","armor","boots","boots","jewel"};
            var array=Array.CreateInstance(row,7);
            for(int i=0;i<7;i++){
                var x=Activator.CreateInstance(row,true);row.GetField("slot").SetValue(x,slots[i]);
                row.GetField("basePath").SetValue(x,"Rig/Bone"+i+"/Base");row.GetField("advancedPath").SetValue(x,"Rig/Bone"+i+"/Advanced");array.SetValue(x,i);
            }
            bool Check()=>(bool)method.Invoke(null,new object[]{array});
            Assert.IsTrue(Check());
            row.GetField("advancedPath").SetValue(array.GetValue(0),"Rig/Bone0/Base/Child");Assert.IsFalse(Check());
            row.GetField("advancedPath").SetValue(array.GetValue(0),"Rig/Bone1/Base");Assert.IsFalse(Check());
            row.GetField("advancedPath").SetValue(array.GetValue(0),"Rig/../Invalid");Assert.IsFalse(Check());
        }
    }
}
