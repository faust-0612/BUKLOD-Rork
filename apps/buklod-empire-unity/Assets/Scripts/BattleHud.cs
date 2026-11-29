using UnityEngine;
using UnityEngine.UI;
namespace Buklod.Empire {
    public sealed class BattleHud:MonoBehaviour {
        private BattleView view; private MobileBattleInput input;
        private Canvas canvas,trackCanvas;private Sprite circle,reviewControl;
        private RectTransform trackRoot;
        private Image cancelZone;
        private RawImage arenaLogo;
        private Text milestone;
        private readonly Button[] pings=new Button[3];
        private int milestoneSequence,alertSequence;
        private float milestoneUntil;
        private OfflineBattle tacticsMatch;
        private ArenaReviewFoley foley;
        private OfflineBattle controlsMatch;
        private readonly bool[] wasCooling=new bool[3];
        private readonly float[] readyUntil=new float[3];
        private readonly float[] motionEdge=new float[9],motionFrom=new float[9];
        private int previousControl=-1;
        private ArenaAuthoredUi authored;
        internal Sprite ControlPreviewSprite=>authored&&authored.action?authored.action:reviewControl?reviewControl:circle;
        private readonly Image[] buttons=new Image[9],cooldown=new Image[9];
        private readonly Text[] labels=new Text[9];
        private Image knob,health,mana;private Text status;
        private Image healthTrack,manaTrack,xpTrack,xp;private Text objective,dialogueCaption,guideCaption;
        private OfflineBattle guideMatch;private ReviewPracticeGuide guide;private float guideFinishedAt=-1;
        private ReviewHeroDialogue dialogue;
        private ReviewMinimap minimap;private readonly ReviewSkillGlyph[] glyphs=new ReviewSkillGlyph[3];
        private OfflineBattle hudMatch;private int lastLevel;private float healthShown,manaShown,xpShown,announcementUntil,nextObjectiveAt;
        private string announcement="";private bool review;
        private int width,height,layoutRevision=-1;private Rect safeArea;private RectTransform infoRoot;
        private Image ImageAt(string name,Transform parent,Color tint){
            var go=new GameObject(name,typeof(RectTransform),typeof(CanvasRenderer),typeof(Image));go.transform.SetParent(parent,false);
            var i=go.GetComponent<Image>();i.sprite=circle;i.color=tint;i.raycastTarget=false;return i;
        }
        private Text TextAt(string name,Transform parent){
            var go=new GameObject(name,typeof(RectTransform),typeof(CanvasRenderer),typeof(Text));go.transform.SetParent(parent,false);
            var t=go.GetComponent<Text>();t.font=ReviewButtonMotion.HudFont;t.alignment=TextAnchor.MiddleCenter;t.color=Color.white;t.raycastTarget=false;t.horizontalOverflow=HorizontalWrapMode.Overflow;return t;
        }
        private void Awake(){
            view=GetComponent<BattleView>();input=GetComponent<MobileBattleInput>();review=view.IsEditorReview;authored=review?GetComponent<ArenaAuthoredUi>():null;
            var texture=new Texture2D(64,64,TextureFormat.RGBA32,false);
            for(int y=0;y<64;y++)for(int x=0;x<64;x++){float d=Vector2.Distance(new Vector2(x,y),new Vector2(31.5f,31.5f));texture.SetPixel(x,y,new Color(1,1,1,Mathf.Clamp01(31.5f-d)));}
            texture.Apply();circle=Sprite.Create(texture,new Rect(0,0,64,64),Vector2.one*.5f);
            var go=new GameObject("Mobile HUD",typeof(RectTransform),typeof(Canvas));go.transform.SetParent(transform,false);canvas=go.GetComponent<Canvas>();canvas.renderMode=RenderMode.ScreenSpaceOverlay;canvas.sortingOrder=50;
            for(int i=0;i<buttons.Length;i++){
                buttons[i]=ImageAt("Control "+i,canvas.transform,new Color(.11f,.17f,.23f,.76f));
                if(i==0)continue;
                cooldown[i]=ImageAt("Cooldown",buttons[i].transform,new Color(.02f,.02f,.02f,.8f));cooldown[i].type=Image.Type.Filled;cooldown[i].fillMethod=Image.FillMethod.Radial360;
                labels[i]=TextAt("Label",buttons[i].transform);
            }
            knob=ImageAt("Stick",buttons[0].transform,new Color(.5f,.8f,.7f,.8f));
            status=TextAt("Match status",canvas.transform);
            health=ImageAt("Health",canvas.transform,new Color(.2f,.85f,.38f));health.sprite=null;
            mana=ImageAt("Mana",canvas.transform,new Color(.2f,.55f,.95f));mana.sprite=null;
            if(review){mana.color=ReviewButtonMotion.Cyan;BuildReview();}
            infoRoot=new GameObject("Safe HUD information",typeof(RectTransform)).GetComponent<RectTransform>();infoRoot.SetParent(canvas.transform,false);infoRoot.SetAsFirstSibling();
            foreach(var item in new Component[]{healthTrack,manaTrack,xpTrack,health,mana,xp,minimap,status,objective,dialogueCaption,guideCaption})if(item)item.transform.SetParent(infoRoot,false);
            if(review){
                var atlas=Resources.Load<Texture2D>(OfflineSessionMenu.EmpireLogoResource);
                if(atlas){
                    var logo=new GameObject("Arena entrance logo",typeof(RectTransform),typeof(RawImage));
                    logo.transform.SetParent(infoRoot,false);
                    arenaLogo=logo.GetComponent<RawImage>();
                    arenaLogo.texture=atlas;
                    arenaLogo.raycastTarget=false;
                    logo.SetActive(false);
                }
                foley=GetComponent<ArenaReviewFoley>();
                var tracks=new GameObject("HUD static tracks",typeof(RectTransform),typeof(Canvas));
                tracks.transform.SetParent(transform,false);
                trackCanvas=tracks.GetComponent<Canvas>();
                trackCanvas.renderMode=RenderMode.ScreenSpaceOverlay;trackCanvas.sortingOrder=49;
                trackRoot=new GameObject("Safe HUD tracks",typeof(RectTransform)).GetComponent<RectTransform>();
                trackRoot.SetParent(tracks.transform,false);
                foreach(var track in new[]{healthTrack,manaTrack,xpTrack})track.transform.SetParent(trackRoot,false);
                cancelZone=ImageAt("Cancel skill drag",canvas.transform,ReviewButtonMotion.Obsidian);
                var cancelText=TextAt("Cancel icon",cancelZone.transform);
                cancelText.text="X";cancelText.color=Color.white;cancelText.fontSize=26;
                cancelText.rectTransform.anchorMin=Vector2.zero;cancelText.rectTransform.anchorMax=Vector2.one;
                cancelText.rectTransform.offsetMin=cancelText.rectTransform.offsetMax=Vector2.zero;
                cancelZone.gameObject.SetActive(false);
            }
            if(review){
                canvas.gameObject.AddComponent<GraphicRaycaster>();
                var labels=new[]{"ATTACK / GATHER","DEFEND CORE","HELP"};
                for(int i=0;i<pings.Length;i++){
                    var ping=(ArenaPing)i;
                    var graphic=ImageAt(labels[i],infoRoot,ReviewButtonMotion.Obsidian);
                    graphic.sprite=null;graphic.raycastTarget=true;
                    var label=TextAt("Ping label",graphic.transform);
                    label.text=labels[i];label.color=ReviewButtonMotion.Cyan;
                    label.rectTransform.anchorMin=Vector2.zero;label.rectTransform.anchorMax=Vector2.one;
                    label.rectTransform.offsetMin=label.rectTransform.offsetMax=Vector2.zero;
                    pings[i]=graphic.gameObject.AddComponent<Button>();pings[i].targetGraphic=graphic;
                    pings[i].onClick.AddListener(()=>{if(view.Battle!=null&&!view.Paused)view.Battle.SendPlayerPing(ping);});
                }
                milestone=TextAt("Combat milestone",infoRoot);milestone.font=ReviewButtonMotion.DisplayFont;
                milestone.color=ReviewButtonMotion.Gold;ImproveText(milestone);milestone.color=ReviewButtonMotion.Gold;
                var border=milestone.gameObject.AddComponent<Shadow>();border.effectColor=ReviewButtonMotion.Obsidian;
                milestone.gameObject.SetActive(false);
            }
            Layout();
        }
        private static Sprite MakeReviewControl(){
            const int size=128;
            var texture=new Texture2D(size,size,TextureFormat.RGBA32,false);
            texture.name="Review control frame";texture.wrapMode=TextureWrapMode.Clamp;
            var pixels=new Color[size*size];
            for(int y=0;y<size;y++)for(int x=0;x<size;x++){
                float d=Vector2.Distance(new Vector2(x,y),new Vector2(63.5f,63.5f))/63.5f;
                float alpha=Mathf.Clamp01((1-d)*63.5f);
                var fill=Color.Lerp(new Color(.035f,.075f,.105f,.94f),new Color(.13f,.25f,.30f,.94f),y/127f);
                if(d>.82f)fill=Color.Lerp(new Color(.18f,.31f,.34f,.96f),new Color(.76f,.60f,.32f,.98f),Mathf.Clamp01((y/127f)*.8f+.1f));
                if(d>.95f)fill=new Color(.07f,.13f,.16f,.96f);
                fill.a*=alpha;pixels[y*size+x]=fill;
            }
            texture.SetPixels(pixels);texture.Apply(false,true);
            return Sprite.Create(texture,new Rect(0,0,size,size),Vector2.one*.5f);
        }
        private static void ImproveText(Text t){
            var shadow=t.gameObject.AddComponent<Outline>();
            shadow.effectColor=new Color(.015f,.025f,.035f,.95f);
            shadow.effectDistance=new Vector2(1,-1);
            t.color=new Color(.95f,.98f,1);
        }
        private void BuildReview(){
            if(!authored)reviewControl=MakeReviewControl();
            foreach(var button in buttons){button.sprite=ControlPreviewSprite;button.color=Color.white;}
            if(authored){buttons[0].sprite=authored.stickPad;knob.sprite=authored.stickNub;knob.color=Color.white;}
            foreach(var label in labels)if(label)ImproveText(label);
            ImproveText(status);
            healthTrack=ImageAt("Health track",canvas.transform,new Color(.08f,.13f,.13f,.85f));healthTrack.sprite=null;healthTrack.transform.SetAsFirstSibling();
            manaTrack=ImageAt("Mana track",canvas.transform,new Color(.08f,.13f,.13f,.85f));manaTrack.sprite=null;manaTrack.transform.SetAsFirstSibling();
            xpTrack=ImageAt("Experience track",canvas.transform,new Color(.08f,.13f,.13f,.85f));xpTrack.sprite=null;xpTrack.transform.SetAsFirstSibling();
            xp=ImageAt("Experience",canvas.transform,new Color(.96f,.72f,.28f));xp.sprite=null;
            var mapGo=new GameObject("Fog-safe minimap",typeof(RectTransform),typeof(CanvasRenderer),typeof(ReviewMinimap));
            mapGo.transform.SetParent(canvas.transform,false);minimap=mapGo.GetComponent<ReviewMinimap>();minimap.Bind(view);
            objective=TextAt("Objective status",canvas.transform);objective.horizontalOverflow=HorizontalWrapMode.Wrap;ImproveText(objective);
            guideCaption=TextAt("Practice guide",canvas.transform);guideCaption.horizontalOverflow=HorizontalWrapMode.Wrap;ImproveText(guideCaption);guideCaption.gameObject.SetActive(false);
            dialogue=GetComponent<ReviewHeroDialogue>();if(dialogue){dialogueCaption=TextAt("Hero subtitle",canvas.transform);dialogueCaption.horizontalOverflow=HorizontalWrapMode.Wrap;ImproveText(dialogueCaption);}
            for(int i=0;i<3;i++){
                var go=new GameObject("Skill glyph",typeof(RectTransform),typeof(CanvasRenderer),typeof(ReviewSkillGlyph));
                go.transform.SetParent(buttons[i+2].transform,false);go.transform.SetSiblingIndex(0);
                glyphs[i]=go.GetComponent<ReviewSkillGlyph>();glyphs[i].raycastTarget=false;
            }
        }
        private void ReviewLayout(){
            float width=safeArea.width,height=safeArea.height;
            var st=status.rectTransform;st.anchorMin=st.anchorMax=new Vector2(.55f,.94f);st.sizeDelta=new Vector2(width*.63f,height*.065f);
            status.horizontalOverflow=HorizontalWrapMode.Wrap;status.resizeTextForBestFit=true;status.resizeTextMinSize=10;status.resizeTextMaxSize=Mathf.Max(12,(int)(height*.03f));
            var map=minimap.rectTransform;map.anchorMin=new Vector2(.025f,.60f);map.anchorMax=new Vector2(.025f,.60f);map.pivot=Vector2.zero;
            map.anchoredPosition=Vector2.zero;
            float mapWidth=Mathf.Min(width*.18f,height*.31f);
            map.sizeDelta=new Vector2(mapWidth,mapWidth*OfflineBattle.Height/OfflineBattle.Width);
            for(int i=0;i<pings.Length;i++){
                var t=(RectTransform)pings[i].transform;
                t.anchorMin=t.anchorMax=new Vector2(.025f,.60f);t.pivot=new Vector2(0,1);
                t.anchoredPosition=new Vector2(i*(mapWidth/3f+2),-4);
                t.sizeDelta=new Vector2(mapWidth/3f,height*.032f);
                var pingLabel=pings[i].GetComponentInChildren<Text>();
                pingLabel.fontSize=Mathf.Max(8,(int)(height*.015f));pingLabel.resizeTextForBestFit=true;pingLabel.resizeTextMinSize=6;pingLabel.resizeTextMaxSize=pingLabel.fontSize;
                pingLabel.horizontalOverflow=HorizontalWrapMode.Wrap;
            }
            if(arenaLogo){
                var logo=arenaLogo.rectTransform;
                logo.anchorMin=logo.anchorMax=new Vector2(.96f,.93f);
                logo.pivot=Vector2.one;
                logo.sizeDelta=Vector2.one*Mathf.Min(width*.11f,height*.18f);
            }
            var ribbon=milestone.rectTransform;ribbon.anchorMin=new Vector2(.24f,.76f);ribbon.anchorMax=new Vector2(.76f,.84f);
            ribbon.offsetMin=ribbon.offsetMax=Vector2.zero;milestone.fontSize=Mathf.Max(18,(int)(height*.045f));
            var o=objective.rectTransform;o.anchorMin=new Vector2(.22f,.84f);o.anchorMax=new Vector2(.78f,.91f);o.offsetMin=o.offsetMax=Vector2.zero;
            objective.fontSize=Mathf.Max(12,(int)(height*.027f));
            var tutorial=guideCaption.rectTransform;tutorial.anchorMin=new Vector2(.24f,.72f);tutorial.anchorMax=new Vector2(.76f,.83f);tutorial.offsetMin=tutorial.offsetMax=Vector2.zero;
            guideCaption.fontSize=Mathf.Max(12,(int)(height*.028f));guideCaption.color=new Color(.92f,.94f,.61f);
            if(dialogueCaption){var r=dialogueCaption.rectTransform;r.anchorMin=new Vector2(.23f,.16f);r.anchorMax=new Vector2(.77f,.24f);r.offsetMin=r.offsetMax=Vector2.zero;dialogueCaption.fontSize=Mathf.Max(12,(int)(height*.027f));}
            foreach(var bar in new[]{healthTrack,manaTrack,xpTrack,xp}){
                var t=bar.rectTransform;t.anchorMin=t.anchorMax=new Vector2(.025f,bar==healthTrack?.94f:bar==manaTrack?.905f:.875f);
                t.pivot=new Vector2(0,.5f);t.anchoredPosition=Vector2.zero;t.sizeDelta=new Vector2(width*.18f,height*(bar==healthTrack?.018f:bar==manaTrack?.013f:.009f));
            }
            for(int i=0;i<3;i++){
                var r=glyphs[i].rectTransform;r.anchorMin=r.anchorMax=new Vector2(.5f,.57f);r.sizeDelta=buttons[i+2].rectTransform.sizeDelta*.72f;
                labels[i+2].rectTransform.anchorMin=labels[i+2].rectTransform.anchorMax=new Vector2(.5f,.18f);
                labels[i+2].rectTransform.sizeDelta=new Vector2(buttons[i+2].rectTransform.sizeDelta.x,buttons[i+2].rectTransform.sizeDelta.y*.32f);
                labels[i+2].fontSize=Mathf.Max(10,(int)(height*.019f));
            }
        }
        static float Fraction(float v,float max)=>Mathf.Clamp01(v/Mathf.Max(.01f,max));
        private void UpdateGuide(OfflineBattle b){
            if(!guideCaption)return;
            if(guideMatch!=b){guideMatch=b;guide=null;guideFinishedAt=-1;}
            if(view.Paused||b.Finished||b.AutonomousTraining){guideCaption.gameObject.SetActive(false);return;}
            // A completed guide may be explicitly re-enabled for a replay in the same match.
            if(guideFinishedAt>=0&&ReviewPracticeGuide.Enabled){guide=null;guideFinishedAt=-1;}
            if(!ReviewPracticeGuide.Enabled&&guideFinishedAt<0){guide=null;guideCaption.gameObject.SetActive(false);return;}
            var p=b.Player;
            if(guide==null)guide=new ReviewPracticeGuide(p.Position,p.LastAttack,p.State.CastSequence);
            if(p.State.Alive)guide.Observe(p.Position,input.Joystick.sqrMagnitude>.01f,p.LastAttack,p.State.CastSequence);
            if(guide.Step==3&&guideFinishedAt<0){guideFinishedAt=b.Time;ReviewPracticeGuide.SetEnabled(false);}
            bool visible=guideFinishedAt<0||b.Time-guideFinishedAt<8;
            guideCaption.gameObject.SetActive(visible);
            if(visible)guideCaption.text=guide.Hint;
        }
        int rewardCursor;
        string rewardText="";
        float rewardUntil;
        private void ReviewUpdate(OfflineBattle b){
            var p=b.Player;var s=p.State;bool fresh=hudMatch!=b;
            float h=Fraction(s.Health,s.MaxHealth),m=Fraction(s.Mana,s.MaxMana),x=s.Level>=15?1:Fraction(p.Xp,OfflineBattle.ExperienceThreshold(s.Level));
            if(fresh){rewardCursor=0;rewardText="";rewardUntil=0;hudMatch=b;lastLevel=s.Level;healthShown=h;manaShown=m;xpShown=x;announcement="";announcementUntil=0;nextObjectiveAt=0;for(int i=0;i<3;i++)if(SkillCueCatalog.TryGet(s.Kit.Skill((SkillSlot)i).Id,out var cue))glyphs[i].SetCue(cue,BattleEffects.Accent(s.Kit.Id));}
            if(s.Level>lastLevel){lastLevel=s.Level;announcement="LEVEL "+s.Level+(s.Level==6?"  |  ULTIMATE UNLOCKED":"");announcementUntil=b.Time+2.5f;xpShown=x;nextObjectiveAt=0;}
            float rate=1-Mathf.Exp(-12*Time.unscaledDeltaTime);
            healthShown=Mathf.Lerp(healthShown,h,rate);manaShown=Mathf.Lerp(manaShown,m,rate);xpShown=Mathf.Lerp(xpShown,x,rate);
            health.rectTransform.sizeDelta=new Vector2(safeArea.width*.18f*healthShown,safeArea.height*.018f);
            mana.rectTransform.sizeDelta=new Vector2(safeArea.width*.18f*manaShown,safeArea.height*.013f);
            xp.rectTransform.sizeDelta=new Vector2(safeArea.width*.18f*xpShown,safeArea.height*.009f);
            for(int i=0;i<3;i++)if(cooldown[i+2].fillAmount<=.001f)labels[i+2].text=i==2?"ULT":i==0?"S1":"S2";
            if(b.Time>=rewardUntil&&b.Time>=announcementUntil&&string.IsNullOrEmpty(b.JungleWarning)&&
                string.IsNullOrEmpty(b.PlayerAttackFeedback)&&b.RewardFeed.TryReadNext(ref rewardCursor,out var receipt)){
                rewardText=receipt.Summary;
                rewardUntil=b.Time+1.2f;
                nextObjectiveAt=0;
            }
            if(b.Time<nextObjectiveAt&&!fresh&&string.IsNullOrEmpty(b.PlayerAttackFeedback))return;
            nextObjectiveAt=b.Time+.15f;
            if(!string.IsNullOrEmpty(b.JungleWarning)){objective.text=b.JungleWarning;objective.color=ReviewButtonMotion.Alert;return;}
            if(!string.IsNullOrEmpty(b.PlayerAttackFeedback)){objective.text=b.PlayerAttackFeedback;objective.color=new Color(1,.92f,.62f);return;}
            if(b.Time<announcementUntil){objective.text=announcement;objective.color=new Color(1,.82f,.40f);return;}
            if(b.Time<rewardUntil){objective.text=rewardText;objective.color=new Color(.65f,1,.55f);return;}
            objective.color=new Color(.85f,.94f,.91f);
            WildernessCamp nearest=null;float dist=float.PositiveInfinity;
            foreach(var camp in b.Camps){
                if(!camp.Boss||!camp.Alive||!b.IsPositionVisibleTo(p.Team,camp.Position))continue;
                float d=(camp.Position-p.Position).sqrMagnitude;if(d<dist){nearest=camp;dist=d;}
            }
            objective.text=nearest!=null?$"{nearest.Kind}  |  HP {Mathf.CeilToInt(nearest.Health)}/{Mathf.CeilToInt(nearest.MaxHealth)}":$"GENESIS RIFT  |  Relics {p.Relics.Count}  |  Equipment {p.Gear.Count}/6";
        }
        private void Layout(){
            width=Screen.width;height=Screen.height;safeArea=MobileBattleInput.SafeArea;layoutRevision=ArenaControlSettings.Revision;
            infoRoot.anchorMin=Normalized(safeArea.min);infoRoot.anchorMax=Normalized(safeArea.max);infoRoot.offsetMin=infoRoot.offsetMax=Vector2.zero;
            if(trackRoot){
                trackRoot.anchorMin=infoRoot.anchorMin;trackRoot.anchorMax=infoRoot.anchorMax;
                trackRoot.offsetMin=trackRoot.offsetMax=Vector2.zero;
            }
            if(cancelZone){
                var cancel=cancelZone.rectTransform;
                cancel.anchorMin=cancel.anchorMax=Normalized(MobileBattleInput.CancelCenter(safeArea));
                cancel.anchoredPosition=Vector2.zero;cancel.sizeDelta=Vector2.one*MobileBattleInput.CancelRadius(safeArea)*2;
            }
            for(int i=0;i<buttons.Length;i++){var t=buttons[i].rectTransform;t.anchorMin=t.anchorMax=Normalized(MobileBattleInput.PixelCenter(i));t.anchoredPosition=Vector2.zero;t.sizeDelta=Vector2.one*MobileBattleInput.Radius(i)*2;
                if(i==0)continue;cooldown[i].rectTransform.sizeDelta=t.sizeDelta;labels[i].rectTransform.sizeDelta=t.sizeDelta;labels[i].fontSize=Mathf.Max(12,(int)(height*.025f));
            }
            knob.rectTransform.sizeDelta=Vector2.one*MobileBattleInput.Radius(0)*.7f;
            var st=status.rectTransform;st.anchorMin=st.anchorMax=new Vector2(.5f,.94f);st.sizeDelta=new Vector2(safeArea.width*.8f,safeArea.height*.06f);status.fontSize=Mathf.Max(15,(int)(safeArea.height*.033f));
            if(review)ReviewLayout();
            foreach(var bar in new[]{health,mana}){var t=bar.rectTransform;t.anchorMin=t.anchorMax=new Vector2(.025f,bar==health?.94f:.905f);t.pivot=new Vector2(0,.5f);t.anchoredPosition=Vector2.zero;}
        }
        private Vector2 Normalized(Vector2 pixel)=>new Vector2(pixel.x/Mathf.Max(1,width),pixel.y/Mathf.Max(1,height));
        private void Update(){
            if(!view||!canvas)return;
            if(!input)input=GetComponent<MobileBattleInput>();
            // Do not leave gameplay controls visible behind the review lobby or result screen.
            canvas.enabled=!review||view.Battle!=null&&!view.Paused&&!view.Battle.Finished;
            if(trackCanvas)trackCanvas.enabled=canvas.enabled;
            if(!canvas.enabled||!input)return;
            if(width!=Screen.width||height!=Screen.height||safeArea!=MobileBattleInput.SafeArea||layoutRevision!=ArenaControlSettings.Revision)Layout();
            if(arenaLogo){
                float elapsed=view.Battle.Time;
                bool visible=elapsed<OfflineSessionMenu.EmpireLogoDuration;
                if(arenaLogo.gameObject.activeSelf!=visible)arenaLogo.gameObject.SetActive(visible);
                if(visible){
                    arenaLogo.uvRect=OfflineSessionMenu.StartupFrame((int)(elapsed/OfflineSessionMenu.EmpireLogoFrameDuration));
                    arenaLogo.color=new Color(1,1,1,Mathf.Clamp01((OfflineSessionMenu.EmpireLogoDuration-elapsed)/.36f));
                }
            }
            if(dialogueCaption)dialogueCaption.text=dialogue?dialogue.Caption:"";
            if(objective)objective.gameObject.SetActive(ArenaControlSettings.DetailedInfo||view.Battle!=null&&(view.Battle.RewardFeed.Sequence>rewardCursor||view.Battle==hudMatch&&view.Battle.Time<rewardUntil||!string.IsNullOrEmpty(view.Battle.PlayerAttackFeedback)||!string.IsNullOrEmpty(view.Battle.JungleWarning)));
            if(minimap)minimap.gameObject.SetActive(ArenaControlSettings.DetailedInfo);
            var stick=buttons[0].rectTransform;stick.anchorMin=stick.anchorMax=Normalized(input.MovementCenter);
            int pressed=input.ActiveSkill;
            for(int i=1;i<buttons.Length;i++){
                var rect=buttons[i].rectTransform;
                if(pressed!=previousControl&&(i==pressed||i==previousControl)){motionEdge[i]=Time.unscaledTime;motionFrom[i]=rect.localScale.x;}
                if(motionFrom[i]>0)rect.localScale=Vector3.one*ReviewButtonMotion.Evaluate(i==pressed,Time.unscaledTime-motionEdge[i],motionFrom[i]);
            }
            previousControl=pressed;
            if(cancelZone){
                cancelZone.gameObject.SetActive(MobileBattleInput.CanCancelSkill(pressed));
                cancelZone.color=input.AimCancelled?ReviewButtonMotion.Alert:ReviewButtonMotion.Obsidian;
            }
            var b=view.Battle;if(b==null)return;var s=b.Player.State;
            knob.rectTransform.anchoredPosition=input.Joystick*MobileBattleInput.Radius(0)*.6f;
            float attackLeft=b.BasicAttackRemaining(b.Player);
            float attackFill=Mathf.Clamp01(attackLeft/Mathf.Max(.01f,b.BasicAttackCooldown(b.Player)));
            labels[1].text="ATTACK";cooldown[1].fillAmount=attackFill;
            for(int i=2;i<5;i++){var slot=(SkillSlot)(i-2);float remaining=s.Remaining(slot,b.Time);cooldown[i].fillAmount=slot==SkillSlot.Ultimate&&s.Level<6?1:Mathf.Clamp01(remaining/Mathf.Max(.01f,s.Cooldown(slot,b.Time)));labels[i].text=slot==SkillSlot.Ultimate&&s.Level<6?"LV 6":remaining>0?Mathf.CeilToInt(remaining).ToString():i==4?"ULT":"SKILL "+(i-1);}
            bool firstFrame=controlsMatch!=b;controlsMatch=b;
            bool readyChime=false;
            for(int i=0;i<3;i++){
                bool cooling=s.Remaining((SkillSlot)i,b.Time)>.001f;
                bool eligible=s.Alive&&(i!=2||s.Level>=6);
                if(firstFrame||!eligible)readyUntil[i]=0;
                else if(wasCooling[i]&&!cooling){readyUntil[i]=Time.unscaledTime+.15f;readyChime=true;}
                wasCooling[i]=eligible&&cooling;
            }
            if(readyChime&&foley)foley.SkillReady();
            float tacticLeft=Mathf.Max(0,b.Player.TacticReadyAt-b.Time);cooldown[5].fillAmount=tacticLeft/Mathf.Max(1,ArenaTacticalRules.Cooldown(b.Player.Tactic));labels[5].text=tacticLeft>0?Mathf.CeilToInt(tacticLeft).ToString():"TACTIC";
            labels[6].text=b.Player.IsRecalling?Mathf.CeilToInt(b.Player.RecallEnds-b.Time).ToString():"RECALL";cooldown[6].fillAmount=0;
            labels[7].text="MINION";labels[8].text="STRUCTURE";cooldown[7].fillAmount=cooldown[8].fillAmount=attackFill;
            // Feedback is driven by the actual simulation result, not merely a pressed button.
            for(int i=1;i<buttons.Length;i++){
                Color baseTint=review?Color.white:new Color(.11f,.17f,.23f,.76f);
                bool available=!view.Paused&&!b.Finished&&!b.AutonomousTraining&&s.Alive;
                if(i==1||i==7||i==8)available&=s.CanAttack(b.Time);
                else if(i>=2&&i<=5)available&=s.CanCast(b.Time);
                if(!available)baseTint=Color.Lerp(baseTint,new Color(.35f,.39f,.43f,.7f),.65f);
                if(i==view.ControlFeedbackButton&&Time.unscaledTime<view.ControlFeedbackUntil)
                    baseTint=Color.Lerp(baseTint,view.ControlFeedbackAccepted?new Color(.65f,1,.55f,1):new Color(1,.35f,.25f,1),.8f);
                if(i==pressed)baseTint*=new Color(.84f,.84f,.84f,1);
                if(i>=2&&i<=4&&Time.unscaledTime<readyUntil[i-2])
                    baseTint=Color.Lerp(baseTint,ReviewButtonMotion.Gold,Mathf.Clamp01((readyUntil[i-2]-Time.unscaledTime)/.15f));
                buttons[i].color=baseTint;
            }
            int seconds=Mathf.FloorToInt(b.Time);status.text=b.Finished?(b.Winner.HasValue?(b.Winner.Value==ArenaTeam.Lux?"VICTORY":"DEFEAT"):"DRAW"):$"{seconds/60:00}:{seconds%60:00}  Lv {s.Level}  Gold {b.Player.Gold}  K/D/A {b.Player.Kills}/{b.Player.Deaths}/{b.Player.Assists}  Units {b.RemainingUnits(ArenaTeam.Lux)}:{b.RemainingUnits(ArenaTeam.Tenebra)}";
            health.rectTransform.sizeDelta=new Vector2(safeArea.width*.18f*Mathf.Clamp01(s.Health/s.MaxHealth),safeArea.height*.018f);
            mana.rectTransform.sizeDelta=new Vector2(safeArea.width*.18f*Mathf.Clamp01(s.Mana/Mathf.Max(1,s.MaxMana)),safeArea.height*.013f);
            if(review){
                if(tacticsMatch!=b){tacticsMatch=b;milestoneSequence=alertSequence=0;milestoneUntil=0;}
                if(milestoneSequence!=b.MilestoneSequence){milestoneSequence=b.MilestoneSequence;milestone.text=b.Milestone;milestoneUntil=b.Time+2;}
                if(alertSequence!=b.AlertSequence){alertSequence=b.AlertSequence;if(foley)foley.TacticalCue(true);}
                milestone.gameObject.SetActive(b.Time<milestoneUntil);
                foreach(var ping in pings)ping.gameObject.SetActive(ArenaControlSettings.DetailedInfo&&!b.AutonomousTraining);
                ReviewUpdate(b);UpdateGuide(b);
            }
        }
        private void OnDestroy(){if(trackCanvas)Destroy(trackCanvas.gameObject);if(circle){Destroy(circle.texture);Destroy(circle);}if(reviewControl){Destroy(reviewControl.texture);Destroy(reviewControl);}}
    }
}
