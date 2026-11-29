using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;
namespace Buklod.Empire {
    // Feedback only. Pointer routing and action dispatch stay with their existing owners.
    public sealed class ReviewButtonMotion:MonoBehaviour,IPointerDownHandler,IPointerUpHandler,IPointerExitHandler {
        private static Font displayFont,hudFont;
        internal static Font DisplayFont=>displayFont?displayFont:displayFont=LoadFont("EmpireDisplay");
        internal static Font HudFont=>hudFont?hudFont:hudFont=LoadFont("EmpireHud");
        private static Font LoadFont(string asset){
            var font=Resources.Load<Font>(asset);
            return font?font:Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
        }
        internal static readonly Color Obsidian=new Color32(18,21,28,224);
        internal static readonly Color Gold=new Color32(212,175,55,255);
        internal static readonly Color Cyan=new Color32(77,238,234,255);
        internal static readonly Color Alert=new Color32(230,57,70,255);
        Button button;
        Vector3 rest;
        bool pressed;
        float scale=1,edgeAt,from=1;
        void Awake(){button=GetComponent<Button>();rest=transform.localScale;}
        public void OnPointerDown(PointerEventData data){pressed=button&&button.IsInteractable();}
        public void OnPointerUp(PointerEventData data){pressed=false;}
        public void OnPointerExit(PointerEventData data){pressed=false;}
        internal static float Evaluate(bool down,float elapsed,float start){
            if(down)return Mathf.Lerp(start,.92f,Mathf.Clamp01(elapsed/.06f));
            if(elapsed<.06f)return Mathf.Lerp(start,1.03f,Mathf.Clamp01(elapsed/.06f));
            return Mathf.Lerp(1.03f,1,Mathf.Clamp01((elapsed-.06f)/.09f));
        }
        bool previous;
        void Update(){
            bool down=pressed&&button&&button.IsInteractable();
            if(down!=previous){previous=down;from=scale;edgeAt=Time.unscaledTime;}
            if(!previous&&edgeAt==0)return;
            scale=Evaluate(down,Time.unscaledTime-edgeAt,from);
            transform.localScale=rest*scale;
        }
        void OnDisable(){pressed=previous=false;edgeAt=0;from=scale=1;transform.localScale=rest;}
    }
}
