import React,{useCallback,useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Pressable,Text,TextInput,View} from 'react-native';
import * as Crypto from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import {decode} from 'base64-arraybuffer';
import {router,useFocusEffect} from 'expo-router';
import {supabase} from '@/lib/supabase';

type Lesson={id:string;kind:'canonical'|'release';stage:number;title:string};
type Learner={id:string;name:string;next_start:string|null};
type Session={id:string;lesson_id?:string;lesson_kind?:Lesson['kind'];enrollment_id?:string|null;role:'mentor'|'mentee';lesson_title:string;started_at:string;ended_at:string|null;state:'active'|'ended_pending_evidence';join_code:string|null;checked_in_at:string|null;attendance_confirmed_at:string|null;attendance_count:number|null;deadline:string|null;evidence_submitted_at:string|null;checkpoint_at:string|null};
type Context={can_teach:boolean;lessons:Lesson[];learners:Learner[];sessions:Session[]};
type Verification={evidence_validated:boolean;confirmed:boolean;verified:boolean;verified_count:number|null;reward_state:string};
const withoutKey=<T,>(values:Record<string,T>,id:string)=>Object.fromEntries(Object.entries(values).filter(([key])=>key!==id));
const verificationReceipt=(value:unknown):Verification|null=>{
 if(!value||typeof value!=='object')return null;
 const data=value as Partial<Verification>;
 if(typeof data.verified!=='boolean'||typeof data.confirmed!=='boolean'||typeof data.evidence_validated!=='boolean')return null;
 return {verified:data.verified,confirmed:data.confirmed,evidence_validated:data.evidence_validated,
  verified_count:typeof data.verified_count==='number'&&Number.isSafeInteger(data.verified_count)&&data.verified_count>=0?data.verified_count:null,
  reward_state:typeof data.reward_state==='string'?data.reward_state:''};
};
const green='#185D38';
const fmt=(v:string|null)=>v?new Date(v).toLocaleString():'';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function Action({label,onPress,disabled=false}:{label:string;onPress:()=>void;disabled?:boolean}){
 return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={{backgroundColor:green,borderRadius:8,padding:10,opacity:disabled ? 0.5 : 1}}><Text style={{color:'#fff',fontWeight:'700',textAlign:'center'}}>{label}</Text></Pressable>;
}
export default function BuklodTimedMentoringCard({scopeId,focusSessionId}:{scopeId:string;focusSessionId?:string}){
 const [accountability,setAccountability]=useState<{status:string;reason?:string;eligible_seconds?:number;hold_share?:boolean;restrict_assignments?:boolean;hold_achievement?:boolean;hold_regular_reward?:boolean}|null>(null);
 const [ctx,setCtx]=useState<Context|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [search,setSearch]=useState(''),[learnerSearch,setLearnerSearch]=useState(''),[lesson,setLesson]=useState<Lesson|null>(null),[roster,setRoster]=useState<string[]>([]),[venue,setVenue]=useState('');
 const [mode,setMode]=useState<'mentor'|'mentee'|null>(null),[picker,setPicker]=useState(false),[code,setCode]=useState('');
 const [summary,setSummary]=useState<Record<string,string>>({});
 const [publicConsent,setPublicConsent]=useState<Record<string,{allow_public:boolean|null;allow_photo:boolean|null}>>({});
 const [verifiedStatus,setVerifiedStatus]=useState<Record<string,Verification>>({});
 const [confirmation,setConfirmation]=useState<Record<string,string>>({});
 const [consent,setConsent]=useState<Record<string,boolean>>({});
 const pendingPhoto=useRef<Record<string,string>>({});
 const seq=useRef(0),locked=useRef(false),request=useRef(Crypto.randomUUID());
 const contextOwner=useRef<string|null>(null);
 const focused=useRef(false);
 const read=useCallback(async()=>{
  const n=++seq.current;
  contextOwner.current=null;setVerifiedStatus({});setConfirmation({});
  if(!scopeId){setCtx(null);setAccountability(null);return;}
  try{
   const {data:{user},error:authError}=await supabase.auth.getUser();
   if(authError||!user)throw Error('Sign in to view your mentoring sessions.');
   const [{data,error},accountabilityResult]=await Promise.all([(supabase as any).rpc('buklod_my_timed_mentoring_context_v2',{p_scope_id:scopeId}),(supabase as any).rpc('buklod_my_mentor_accountability_v1')]);
   const {data:{user:current}}=await supabase.auth.getUser();
   if(n!==seq.current)return;
   if(current?.id!==user.id){setCtx(null);setAccountability(null);return;}
   if(error?.code==='PGRST202'||error?.code==='42883'||error?.code==='42501'){setCtx(null);setAccountability(null);return;}
   if(error||!Array.isArray(data?.sessions)||!Array.isArray(data?.lessons)||!Array.isArray(data?.learners))throw Error('Unable to load timed sessions.');
   contextOwner.current=user.id;
   setCtx(data);setAccountability(!accountabilityResult.error&&typeof accountabilityResult.data?.status==='string'&&!['disabled','unknown','unavailable'].includes(accountabilityResult.data.status)?accountabilityResult.data:null);setError('');
   // Deep-link receipts are read only after the same-member scoped context
   // confirms the session. Never use the link alone as proof of membership.
   const target=(data as Context).sessions.find(s=>s.id===focusSessionId&&s.state==='ended_pending_evidence'&&(s.role==='mentor'||!!s.checked_in_at));
   if(!target||!focused.current)return;
   try{
    const {data:status,error:statusError}=await (supabase as any).rpc('buklod_my_timed_confirmation_v1',{p_session_id:target.id});
    const {data:{user:active}}=await supabase.auth.getUser();
    if(n!==seq.current||!focused.current||active?.id!==user.id)return;
    const receipt=verificationReceipt(status);
    if(statusError||!receipt)throw Error('Verification status unavailable.');
    setVerifiedStatus(p=>({...p,[target.id]:receipt}));
   }catch{
    if(n===seq.current&&focused.current)setError('Verification status unavailable. Check again.');
   }
  }catch(e){if(n===seq.current){setCtx(null);setAccountability(null);setError(e instanceof Error?e.message:'Session service unavailable.');}}
 },[focusSessionId,scopeId]);
 useFocusEffect(useCallback(()=>{focused.current=true;void read();return()=>{focused.current=false;contextOwner.current=null;seq.current++;};},[read]));
 useEffect(()=>{setCtx(null);setAccountability(null);setLesson(null);setRoster([]);setVenue('');setCode('');setMode(null);setPicker(false);setSummary({});setConsent({});setConfirmation({});setVerifiedStatus({});setPublicConsent({});pendingPhoto.current={};request.current=Crypto.randomUUID();const {data:{subscription}}=supabase.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'||event==='SIGNED_IN'){contextOwner.current=null;seq.current++;setCtx(null);setAccountability(null);setError('');setCode('');setMode(null);setPicker(false);setSummary({});setConsent({});setConfirmation({});setVerifiedStatus({});setPublicConsent({});pendingPhoto.current={};setLesson(null);setRoster([]);setVenue('');request.current=Crypto.randomUUID();}});return()=>{seq.current++;subscription.unsubscribe();};},[scopeId]);
 const act=async(name:string,args:Record<string,unknown>,reset=false)=>{
  if(locked.current)return;
  const n=seq.current;locked.current=true;setBusy(true);setError('');
  try{
   const {error}=await (supabase as any).rpc(name,args);
   if(n!==seq.current)return;
   if(error)throw Error(error.message||'Operation not confirmed. Retry.');
   if(name==='buklod_enter_mentoring_session_v1')setCode('');
    if(reset){setPicker(false);setLesson(null);setRoster([]);setVenue('');request.current=Crypto.randomUUID();}
   await read();
  }catch(e){if(n===seq.current)setError(e instanceof Error?e.message:'Operation not confirmed. Retry.');}
  finally{locked.current=false;setBusy(false);}
 };

 const uploadEvidence=async(s:Session)=>{
  if(locked.current||!consent[s.id])return;
  const n=seq.current;locked.current=true;setBusy(true);setError('');
  try{
   const {data:{user},error:authError}=await supabase.auth.getUser();
   if(authError||!user||n!==seq.current)throw Error('Session unavailable.');
   let path=pendingPhoto.current[s.id];
   if(!path){
    const permission=await ImagePicker.requestMediaLibraryPermissionsAsync();
    if(!permission.granted)throw Error('Photo permission is needed.');
    const pick=await ImagePicker.launchImageLibraryAsync({mediaTypes:['images'],allowsMultipleSelection:false,quality:1});
    if(pick.canceled)return;
    const asset=pick.assets?.[0];
    if(!asset)throw Error('Choose a photo.');
    const manipulation=ImageManipulator.ImageManipulator.manipulate(asset.uri);
    manipulation.resize({width:Math.min(asset.width||1280,1280)});
    const rendered=await manipulation.renderAsync();
    const image=await rendered.saveAsync({format:ImageManipulator.SaveFormat.JPEG,compress:0.68,base64:true});
    const {data:{user:current}}=await supabase.auth.getUser();
    if(current?.id!==user.id||n!==seq.current||!image.base64)throw Error('Photo preparation interrupted.');
    path=user.id+'/'+s.id+'/'+Crypto.randomUUID()+'.jpg';
    const {error}=await supabase.storage.from('buklod-mentoring-evidence').upload(path,decode(image.base64),{contentType:'image/jpeg',upsert:false});
    if(error)throw Error(error.message);
    if(n!==seq.current)return;
    pendingPhoto.current[s.id]=path;
   }
   const {error}=await (supabase as any).rpc('buklod_attach_timed_mentoring_evidence_v1',{p_session_id:s.id,p_path:path,p_consent:true});
   if(n!==seq.current)return;
   if(error)throw Error(error.message);
   delete pendingPhoto.current[s.id];setConsent(p=>({...p,[s.id]:false}));await read();
  }catch(e){if(n===seq.current)setError(e instanceof Error?e.message:'Evidence not confirmed. Retry.');}
  finally{locked.current=false;setBusy(false);}
 };
 const confirmAssessment=async(s:Session)=>{
  if(locked.current)return;
  const n=seq.current;locked.current=true;setBusy(true);setError('');
  try{
   const {data,error}=await (supabase as any).rpc('buklod_confirm_timed_mentoring_v1',{p_session_id:s.id});
   if(n!==seq.current)return;
   if(error||data?.state!=='confirmation_received')throw Error(error?.message||'Confirmation not received.');
   setConfirmation(prev=>({...prev,[s.id]:'Confirmation received · official verification and reward still pending.'}));
  }catch(e){if(n===seq.current)setError(e instanceof Error?e.message:'Confirmation unavailable.');}
  finally{locked.current=false;setBusy(false);}
 };
 const readPublicConsent=async(s:Session)=>{
  if(locked.current)return;
  const n=seq.current;locked.current=true;setBusy(true);setError('');
  try{const {data,error}=await (supabase as any).rpc('buklod_my_mentoring_public_consent_v1',{p_session_id:s.id});
   if(n!==seq.current)return;if(error||!data)throw Error(error?.message||'Consent status unavailable.');
   setPublicConsent(p=>({...p,[s.id]:data}));
  }catch(e){if(n===seq.current)setError(e instanceof Error?e.message:'Consent status unavailable.');}
  finally{locked.current=false;setBusy(false);}
 };
 const savePublicConsent=async(s:Session,allowPublic:boolean,allowPhoto:boolean)=>{
  if(locked.current)return;const n=seq.current;locked.current=true;setBusy(true);setError('');
  try{const {data,error}=await (supabase as any).rpc('buklod_set_my_mentoring_public_consent_v1',{p_session_id:s.id,p_public:allowPublic,p_photo:allowPhoto});
   if(n!==seq.current)return;if(error||data?.allow_public!==allowPublic||data?.allow_photo!==allowPhoto)throw Error(error?.message||'Consent not confirmed.');
   setPublicConsent(p=>({...p,[s.id]:data}));
  }catch(e){if(n===seq.current)setError(e instanceof Error?e.message:'Consent not confirmed.');}
  finally{locked.current=false;setBusy(false);}
 };
 const readVerification=async(s:Session)=>{
  const owner=contextOwner.current;
  if(locked.current||!focused.current||!owner||!ctx?.sessions.some(item=>item.id===s.id))return;
  const n=++seq.current;locked.current=true;setBusy(true);setError('');
  setVerifiedStatus(p=>withoutKey(p,s.id));setConfirmation(p=>withoutKey(p,s.id));
  try{
   const {data:{user}}=await supabase.auth.getUser();
   if(n!==seq.current||!focused.current||user?.id!==owner)return;
   const {data,error}=await (supabase as any).rpc('buklod_my_timed_confirmation_v1',{p_session_id:s.id});
   const {data:{user:current}}=await supabase.auth.getUser();
   if(n!==seq.current||!focused.current||current?.id!==owner)return;
   const receipt=verificationReceipt(data);
   if(error||!receipt)throw Error('Verification status unavailable.');
   setVerifiedStatus(p=>({...p,[s.id]:receipt}));
  }catch{if(n===seq.current&&focused.current)setError('Verification status unavailable. Check again.');}
  finally{locked.current=false;setBusy(false);}
 };
 const change=()=>{request.current=Crypto.randomUUID();};
 if(!ctx&&!error)return null;
 const active=ctx?.sessions.some(s=>s.role==='mentor'&&s.state==='active');
 const visibleSessions=[...(ctx?.sessions??[])].filter(s=>s.role==='mentor'||s.checked_in_at||s.id===focusSessionId).sort((a,b)=>Number(b.id===focusSessionId)-Number(a.id===focusSessionId));
 const openLesson=(s:Session)=>{
  if(!s.lesson_id||!uuid.test(s.lesson_id)||!s.lesson_kind)return;
  const mentoring=s.role==='mentee'&&s.state==='ended_pending_evidence'&&s.attendance_confirmed_at?{mentoringSessionId:s.id}:{};
  if(s.lesson_kind==='release')router.push({pathname:'/mentoring',params:{releaseId:s.lesson_id,...mentoring}});
  else router.push({pathname:'/learn/lesson',params:{lessonId:s.lesson_id,...(s.enrollment_id?{enrollmentId:s.enrollment_id}:{}),...mentoring}});
 };
 const field={borderWidth:1,borderColor:'#CFE4D2',backgroundColor:'#fff',borderRadius:8,padding:10,color:'#173B2F'} as const;
 return <View style={{borderWidth:1,borderColor:'#CFE4D2',backgroundColor:'#EDF7EF',borderRadius:14,padding:12,gap:8}}>
 <Text style={{fontSize:15,fontWeight:'900',color:green}}>Timed Mentoring Sessions</Text>
 <Text style={{fontSize:12,color:'#294F38'}}>20-minute minimum · independent attendance · server-recorded timing. Ending a session does not approve it or award points. Verified mentoring rewards have a 48-hour integrity hold before credit, subject to review.</Text>
 {error?<Text accessibilityRole="alert" style={{color:'#9A302B'}}>{error}</Text>:null}
 {accountability&&ctx?.can_teach&&<View style={{padding:8,backgroundColor:'#fff',borderRadius:8,gap:4}}>
 <Text style={{color:green,fontWeight:'800'}}>Mentor accountability · {accountability.status.replaceAll('_',' ')}</Text>
 <Text style={{color:'#294F38'}}>Eligible time without verified session: {Math.floor((accountability.eligible_seconds||0)/86400)} days · {accountability.reason?.replaceAll('_',' ').toLowerCase()||'Observed eligibility'}</Text>
 {!!accountability.hold_share&&<Text style={{color:'#9A302B'}}>New mentee activity shares restricted.</Text>}
 {!!accountability.restrict_assignments&&<Text style={{color:'#9A302B'}}>New learner assignments restricted.</Text>}
 {!!accountability.hold_achievement&&<Text style={{color:'#9A302B'}}>Faithful Mentor achievement eligibility restricted.</Text>}
 {!!accountability.hold_regular_reward&&<Text style={{color:'#9A302B'}}>Regular mentor reward eligibility restricted.</Text>}
 <Text style={{color:'#294F38'}}>Recovery teaching remains available; prior legitimate rewards are not reset.</Text>
 </View>}
 <View style={{gap:8}}>
 {ctx?.can_teach&&<Action label="Enter as mentor" disabled={busy} onPress={()=>{setMode('mentor');setPicker(false);}}/>}
 <Action label="Enter session" disabled={busy} onPress={()=>{setMode('mentee');setPicker(false);}}/>
 {mode==='mentor'&&!active&&<Action label="Open session" disabled={busy} onPress={()=>setPicker(true)}/>}
 {mode==='mentee'&&<>
  <TextInput style={field} accessibilityLabel="Session ID" editable={!busy} maxLength={36} autoCapitalize="none" autoCorrect={false} placeholder="Enter Session ID" value={code} onChangeText={setCode}/>
  <Action label="Find my lesson" disabled={busy||!uuid.test(code.trim())} onPress={()=>void act('buklod_enter_mentoring_session_v1',{p_scope_id:scopeId,p_session_code:code.trim().toLowerCase()})}/>
 </>}
 </View>
 <Action label="Refresh sessions" disabled={busy} onPress={()=>void read()}/>
 {busy?<ActivityIndicator color={green}/>:null}
 {visibleSessions.map(s=><View key={s.id} style={{backgroundColor:'#fff',padding:10,borderRadius:8,gap:7}}>
 <Text style={{fontWeight:'800',color:green}}>{s.lesson_title} · {s.role}</Text>
 <Text style={{color:'#294F38'}}>Started: {fmt(s.started_at)}</Text>
  {s.role==='mentee'&&!s.checked_in_at&&<Action label="Enter Session ID" disabled={busy} onPress={()=>setMode('mentee')}/>}
  {s.lesson_id&&(s.role==='mentor'||s.checked_in_at)&&<Action label={s.role==='mentor'?'Open lesson':s.state==='active'?'View lesson':'Open lesson and answer'} disabled={busy} onPress={()=>openLesson(s)}/>}
  {s.role==='mentee'&&s.state==='active'&&s.checked_in_at&&<Text style={{color:'#294F38'}}>Submit after the mentor ends the session and your attendance is confirmed.</Text>}
 {s.state==='ended_pending_evidence'?<>
 <Text style={{color:'#294F38'}}>Ended · pending evidence and assessment. Deadline: {fmt(s.deadline)}. No reward confirmed.</Text>
 <Action label="Check server verification status" disabled={busy} onPress={()=>void readVerification(s)}/>
 {verifiedStatus[s.id]&&<Text style={{color:green}}>Evidence: {verifiedStatus[s.id].evidence_validated?'validated':'pending'} · {s.role==='mentor'?verifiedStatus[s.id].verified_count===null?'Verified learner count unavailable':'Verified learners: '+verifiedStatus[s.id].verified_count:verifiedStatus[s.id].verified?'Verified lesson participation':verifiedStatus[s.id].confirmed?'Confirmation received':'Confirmation pending'}. Reward credit is separate.</Text>}
 {(s.role==='mentor'||!!s.attendance_confirmed_at)&&<>
 <Text style={{fontWeight:'700',color:green}}>Optional public Cluster recognition</Text>
 <Text style={{color:'#294F38'}}>Consent is separate from private proof and lesson rewards. Public recognition may reveal participation in a faith activity. No names or private evidence will be posted. Photo permission does not authorize private proof reuse.</Text>
 {!publicConsent[s.id]?<Action label="Review publication consent" disabled={busy} onPress={()=>void readPublicConsent(s)}/>:<>
 <Text style={{color:'#294F38'}}>Your choice: {publicConsent[s.id].allow_public===null?'Not yet recorded':publicConsent[s.id].allow_public?(publicConsent[s.id].allow_photo?'Text and separately approved public photo':'Text only'):'Keep private'}</Text>
 <Action label="Allow anonymous text recognition only" disabled={busy} onPress={()=>void savePublicConsent(s,true,false)}/>
 <Action label="Allow text and separately approved public photo" disabled={busy} onPress={()=>void savePublicConsent(s,true,true)}/>
 <Action label="Keep private / withdraw consent" disabled={busy} onPress={()=>void savePublicConsent(s,false,false)}/>
 <Text style={{fontSize:12,color:'#294F38'}}>This records permission only. No public post is confirmed. Any photo must have appropriate guardian permission and separate approval.</Text>
 </>}
 </>}
 {s.role==='mentee'&&s.attendance_confirmed_at&&<>
 <Text style={{color:'#294F38'}}>Complete the exact official lesson assessment and reflection, then confirm here within 48 hours.</Text>
 {(confirmation[s.id]||verifiedStatus[s.id]?.confirmed)&&<Text style={{color:green}}>{verifiedStatus[s.id]?.verified?'Verified lesson participation.':confirmation[s.id]||'Confirmation already received by server.'}</Text>}
 {!verifiedStatus[s.id]?.verified&&<Action label={(confirmation[s.id]||verifiedStatus[s.id]?.confirmed)?'Reconfirm revised assessment':'Verify submitted mentoring session'} disabled={busy} onPress={()=>void confirmAssessment(s)}/>}
 {!verifiedStatus[s.id]?.verified&&<Text style={{fontSize:12,color:'#405E4B'}}>If you revise your official answers, reconfirm them within the server deadline. Confirmation is not approval or a reward.</Text>}
 </>}
 {s.role==='mentor'&&(s.evidence_submitted_at?<Text style={{color:green}}>Private photo received · pending validation.</Text>:<>
 <Pressable accessibilityRole="checkbox" accessibilityState={{checked:!!consent[s.id]}} disabled={busy} onPress={()=>setConsent(p=>({...p,[s.id]:!p[s.id]}))}><Text style={{color:green}}>{consent[s.id]?'☑':'☐'} I have permission to upload private evidence (guardian consent for minors).</Text></Pressable>
 <Action label={pendingPhoto.current[s.id]?'Retry evidence attachment':'Upload private teaching photo'} disabled={busy||!consent[s.id]} onPress={()=>void uploadEvidence(s)}/>
 </>)}
 </>:s.role==='mentor'?<>
 <Text selectable style={{color:green}}>Session ID: {s.join_code}</Text>
 {s.checkpoint_at?<Text style={{color:green}}>Mentor checkpoint recorded: {fmt(s.checkpoint_at)}</Text>:<Action label="Acknowledge teaching checkpoint (10 min)" disabled={busy} onPress={()=>void act('buklod_timed_mentoring_checkpoint_v1',{p_session_id:s.id})}/>}
 <Text style={{color:'#294F38'}}>Independent attendance confirmations: {s.attendance_count||0}</Text>
 <TextInput style={field} editable={!busy} multiline placeholder="Teaching summary (20+ characters)" value={summary[s.id]||''} onChangeText={v=>setSummary(p=>({...p,[s.id]:v}))}/>
 <Action label="End session" disabled={busy||!s.checkpoint_at||(summary[s.id]||'').trim().length<20} onPress={()=>void act('buklod_end_timed_mentoring_v1',{p_session_id:s.id,p_summary:summary[s.id]})}/>
 <Action label="Cancel session (no reward)" disabled={busy} onPress={()=>void act('buklod_cancel_timed_mentoring_v1',{p_session_id:s.id})}/>
 </>:s.checked_in_at?<><Text style={{color:'#294F38'}}>Checked in: {fmt(s.checked_in_at)}</Text>
 {s.checkpoint_at?<Text style={{color:green}}>Your midpoint checkpoint: {fmt(s.checkpoint_at)}</Text>:<Action label="Acknowledge my checkpoint (10 min)" disabled={busy} onPress={()=>void act('buklod_timed_mentoring_checkpoint_v1',{p_session_id:s.id})}/>}
 {s.attendance_confirmed_at?<Text style={{color:green}}>Attendance confirmed.</Text>:<Action label="Confirm end attendance" disabled={busy||!s.checkpoint_at} onPress={()=>void act('buklod_timed_mentee_attendance_v1',{p_session_id:s.id})}/>}</>:null}
 </View>)}
 {ctx?.can_teach&&!active&&mode==='mentor'&&picker&&<>
 <Text style={{fontWeight:'800',color:green}}>Start a new session</Text>
 <TextInput style={field} placeholder="Search qualified lessons" value={search} onChangeText={setSearch} editable={!busy}/>
 {!ctx.lessons.length?<Text style={{color:'#294F38'}}>Pass an official lesson before teaching it.</Text>:ctx.lessons.filter(l=>l.title.toLowerCase().includes(search.toLowerCase())||String(l.stage).includes(search)).map(l=><Pressable key={l.kind+':'+l.id} disabled={busy} accessibilityRole="radio" accessibilityState={{checked:lesson?.id===l.id&&lesson?.kind===l.kind}} onPress={()=>{change();setLesson(l);}}><Text style={{color:green,padding:5}}>{lesson?.id===l.id&&lesson?.kind===l.kind?'◉':'○'} {l.stage} · {l.title}</Text></Pressable>)}
 <TextInput style={field} placeholder="Search assigned learners" value={learnerSearch} onChangeText={setLearnerSearch} editable={!busy}/>
 {ctx.learners.filter(l=>l.name.toLowerCase().includes(learnerSearch.toLowerCase())).map(l=><Pressable key={l.id} disabled={busy} accessibilityRole="checkbox" accessibilityState={{checked:roster.includes(l.id)}} onPress={()=>{change();setRoster(p=>p.includes(l.id)?p.filter(x=>x!==l.id):[...p,l.id]);}}><Text style={{color:green,padding:5}}>{roster.includes(l.id)?'☑':'☐'} {l.name}{l.next_start?' · earliest '+fmt(l.next_start):''}</Text></Pressable>)}
 <TextInput style={field} placeholder="Teaching venue" value={venue} editable={!busy} onChangeText={v=>{change();setVenue(v);}}/>
 <Action label="Start session and get ID" disabled={busy||!lesson||!roster.length||venue.trim().length<4} onPress={()=>{if(lesson)void act('buklod_start_timed_mentoring_v1',{p_scope_id:scopeId,p_kind:lesson.kind,p_lesson_id:lesson.id,p_roster:roster,p_venue:venue.trim(),p_request_id:request.current},true);}}/>
 </>}
 </View>;
}
