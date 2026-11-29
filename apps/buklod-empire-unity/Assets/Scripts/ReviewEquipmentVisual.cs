using System;
using System.Collections.Generic;
using UnityEngine;
namespace Buklod.Empire {
    // Match-local presentation only. No permanent evolution, BP, item creation or stat changes.
    public sealed class ReviewEquipmentVisual:MonoBehaviour {
        [Serializable] public sealed class Mount {
            public string slot;
            public GameObject basePlate,advancedTrim;
            // Actual authored geometry is a replacement tier, not trim.
            public bool baseTwoHanded,advancedTwoHanded;
        }
        [Serializable] public sealed class OriginalMount {
            public string slot;
            public GameObject node;
            public bool visibleWhenUnequipped;
            public bool twoHanded;
        }
        public Mount[] mounts;
        public bool authoredReplacement;
        public OriginalMount[] originalMounts;
        int[] last;
        readonly Dictionary<Material,Material> glowMaterials=new Dictionary<Material,Material>();
        readonly HashSet<GameObject> preparedGlow=new HashSet<GameObject>();
        internal static Material AccentMaterial(Material source){
            if(!source||!source.HasProperty("_EmissionColor"))return null;
            var tint=source.HasProperty("_BaseColor")?source.GetColor("_BaseColor"):Color.white;
            var copy=new Material(source){name=source.name+" Review Accent"};
            copy.EnableKeyword("_EMISSION");
            copy.SetColor("_EmissionColor",Color.Lerp(tint,new Color(.78f,.58f,.26f),.35f)*.13f);
            return copy;
        }
        void PrepareWeaponGlow(GameObject node){
            if(!preparedGlow.Add(node))return;
            foreach(var renderer in node.GetComponentsInChildren<Renderer>(true)){
                if(!(renderer is MeshRenderer||renderer is SkinnedMeshRenderer))continue;
                var slots=renderer.sharedMaterials;
                bool changed=false;
                for(int i=0;i<slots.Length;i++){
                    var source=slots[i];if(!source)continue;
                    if(!glowMaterials.TryGetValue(source,out var accent)){
                        accent=AccentMaterial(source);
                        glowMaterials.Add(source,accent);
                    }
                    if(accent){slots[i]=accent;changed=true;}
                }
                if(changed)renderer.sharedMaterials=slots;
            }
        }
        void OnDestroy(){foreach(var material in glowMaterials.Values)if(material){if(Application.isPlaying)Destroy(material);else DestroyImmediate(material);}}
        Vector3[] authoredScales;
        public static int Tier(BattleUnit unit,string slot){
            if(unit==null||unit.Kind!=BattleTargetKind.Hero||unit.State.Kit==null||string.IsNullOrEmpty(slot))return 0;
            int tier=0;
            if(unit.Relics.TryGetValue(slot,out var relic)&&relic!=null&&!relic.Consumable&&relic.Hero==unit.State.Kit.Id&&relic.Slot==slot)tier=Mathf.Clamp(relic.Tier,1,4);
            bool owned=false;
            switch(slot){
                case "weapon":owned=unit.Gear.Contains("blade")||unit.Gear.Contains("sealbreaker")||unit.Gear.Contains("giantbane");break;
                case "shield":owned=unit.Gear.Contains("aegis");break;
                case "armor":owned=unit.Gear.Contains("armor")||unit.Gear.Contains("vitality");break;
                case "boots":owned=unit.Gear.Contains("boots");break;
                case "jewel":owned=unit.Gear.Contains("wisdom");break;
            }
            return Mathf.Max(tier,owned?1:0);
        }
        void CaptureScales(){
            if(authoredScales!=null&&authoredScales.Length==mounts.Length)return;
            authoredScales=new Vector3[mounts.Length];
            for(int i=0;i<mounts.Length;i++)authoredScales[i]=mounts[i]!=null&&mounts[i].basePlate?mounts[i].basePlate.transform.localScale:Vector3.one;
        }
        // Pure policy functions used by both previews and actual battle presentation.
        public static bool ShowBase(int tier,bool replacement)=>tier>0&&(!replacement||tier<3);
        public static bool ShowAdvanced(int tier)=>tier>=3;
        public static bool UsesTwoHands(Mount weapon,int tier)=>weapon!=null&&tier>0&&
            (tier>=3?weapon.advancedTwoHanded:weapon.baseTwoHanded);
        public static string AuthoredAttackAction(string hero,int tier){
            switch(hero){
                case "mitch":return tier>=3?"AttackAdvanced":"AttackBase";
                case "niel":return "AttackBase";
                case "christian":return tier>0&&tier<3?"AttackBase":"Attack";
                case "phan":return tier>=3?"AttackAdvanced":"Attack";
                case "quin":return tier>=3?"AttackAdvanced":tier>0?"AttackBase":"Attack";
                case "ace":case "angel":case "ellusur":case "vhen":return tier>0?"AttackBase":"Attack";
                case "trudice":return tier>0&&tier<3?"AttackBase":"Attack";
                default:return "Attack";
            }
        }
        public string AttackActionForCurrentLook(string hero){
            if(!authoredReplacement)return "Attack";
            var w=Weapon();
            int tier=w!=null&&w.advancedTrim&&w.advancedTrim.activeSelf?3:
                w!=null&&w.basePlate&&w.basePlate.activeSelf?1:0;
            return AuthoredAttackAction(hero,tier);
        }
        int PreviewTier(Mount m,int level)=>m!=null&&(level>=2||level==1&&(m.slot=="armor"||m.slot=="weapon"))?
            (level>=3?3:Mathf.Max(1,level)):0;
        Mount Weapon(){
            if(mounts!=null)foreach(var m in mounts)if(m!=null&&m.slot=="weapon")return m;
            return null;
        }
        bool OriginalUsesTwoHands(int weaponTier){
            if(!authoredReplacement||weaponTier>0||originalMounts==null)return false;
            foreach(var m in originalMounts)if(m!=null&&m.slot=="weapon"&&m.visibleWhenUnequipped&&m.twoHanded)return true;
            return false;
        }
        void ApplyOriginals(int weaponTier,int shieldTier,int jewelTier,bool hideShield){
            if(!authoredReplacement||originalMounts==null)return;
            foreach(var m in originalMounts){
                if(m==null||!m.node)continue;
                int tier=m.slot=="weapon"?weaponTier:m.slot=="shield"?shieldTier:m.slot=="jewel"?jewelTier:0;
                bool visible=m.visibleWhenUnequipped&&tier<=0&&!(hideShield&&m.slot=="shield");
                if(m.node.activeSelf!=visible)m.node.SetActive(visible);
            }
        }
        void ApplyMount(Mount m,int i,int tier,float legacyScale){
            if(m.basePlate){
                bool active=ShowBase(tier,authoredReplacement);
                if(m.basePlate.activeSelf!=active)m.basePlate.SetActive(active);
                m.basePlate.transform.localScale=authoredScales[i]*(authoredReplacement?1f:legacyScale);
            }
            if(m.advancedTrim){
                bool active=ShowAdvanced(tier);
                if(active&&m.slot=="weapon")PrepareWeaponGlow(m.advancedTrim);
                if(m.advancedTrim.activeSelf!=active)m.advancedTrim.SetActive(active);
            }
        }
        public void ApplyPreviewLook(int level){
            if(mounts==null)return;
            CaptureScales();last=null;
            var weapon=Weapon();
            int weaponTier=PreviewTier(weapon,level);
            bool hideShield=authoredReplacement&&(UsesTwoHands(weapon,weaponTier)||OriginalUsesTwoHands(weaponTier));
            for(int i=0;i<mounts.Length;i++){
                var m=mounts[i];if(m==null)continue;
                int tier=hideShield&&m.slot=="shield"?0:PreviewTier(m,level);
                ApplyMount(m,i,tier,1+.04f*Mathf.Max(0,level-1));
            }
            ApplyOriginals(weaponTier,level>=2?level:0,level>=2?level:0,hideShield);
        }
        public void Apply(BattleUnit unit){
            if(mounts==null)return;
            CaptureScales();
            if(last==null||last.Length!=mounts.Length){last=new int[mounts.Length];for(int i=0;i<last.Length;i++)last[i]=-1;}
            int weaponTier=Tier(unit,"weapon");
            bool hideShield=authoredReplacement&&(UsesTwoHands(Weapon(),weaponTier)||OriginalUsesTwoHands(weaponTier));
            for(int i=0;i<mounts.Length;i++){
                var m=mounts[i];if(m==null)continue;
                int tier=hideShield&&m.slot=="shield"?0:Tier(unit,m.slot);
                if(last[i]==tier)continue;last[i]=tier;
                ApplyMount(m,i,tier,1+.045f*Mathf.Max(0,tier-1));
            }
            ApplyOriginals(weaponTier,Tier(unit,"shield"),Tier(unit,"jewel"),hideShield);
        }
        public void ResetVisual(){last=null;Apply(null);}
    }
}
