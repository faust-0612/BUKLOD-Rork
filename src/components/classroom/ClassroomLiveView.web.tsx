import React,{createElement,useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import {StreamVideoClient,type Call,type StreamVideoParticipant} from '@stream-io/video-client';
import {supabase} from '@/lib/supabase';
import {useAuth} from '@/providers/AuthProvider';
import {browserAuthority,browserRecitationDecision,normalizeBrowserRecitationPolicy,type RecitationSample,type RecitationPolicy,type BrowserAuthority,type BrowserClassroomAccess} from '@/lib/education/classroomWebAuthority';

type Props={classroomId:string;sessionId:string;classroomName:string;onExit:()=>void};
type Access=BrowserClassroomAccess & {api_key:string;token:string;user_name:string;call_id:string;call_type:string};
type Room={id:string;name:string;status:string};
type Connection={access:Access;client:StreamVideoClient;call:Call;closed:boolean;version:number;authority:BrowserAuthority;verifiedAt:number;room:string|null;statePending:boolean;mediaPending:boolean;cleanup?:Promise<void>};
const OFF:BrowserAuthority={version:0,interactionId:null,allowed:false,ended:false};
const message=(e:unknown)=>e instanceof Error?e.message:'Classroom request failed.';
async function rpc(body:Record<string,unknown>){
 const {data,error}=await supabase.functions.invoke('buklod-classroom-stream-access',{body});
 if(error||!data||data.error)throw new Error('Classroom access or operation could not be verified.');
 return data;
}
async function mediaOff(call:Call){
 await Promise.allSettled([call.microphone.disable(),call.camera.disable(),call.screenShare.disable()]);
}
async function closeRoom(c:Connection){
 if(c.cleanup)return c.cleanup;
 c.closed=true;c.authority=OFF;
 c.cleanup=(async()=>{
  // Start media and attendance cleanup independently; no global Connect disconnect.
  await Promise.allSettled([mediaOff(c.call).then(()=>c.call.leave()),rpc({action:'leave',participant_id:c.access.participant_id})]);
  await c.client.disconnectUser().catch(()=>undefined);
 })();
 return c.cleanup;
}
function Tile({call,p}:{call:Call;p:StreamVideoParticipant}){
 const video=useRef<HTMLVideoElement|null>(null),audio=useRef<HTMLAudioElement|null>(null);
 const screen=useRef<HTMLVideoElement|null>(null),screenAudio=useRef<HTMLAudioElement|null>(null);
 useEffect(()=>{
  const cleanup:(()=>void)[]=[];
  if(video.current){const off=call.bindVideoElement(video.current,p.sessionId,'videoTrack');if(off)cleanup.push(off);}
  if(screen.current){const off=call.bindVideoElement(screen.current,p.sessionId,'screenShareTrack');if(off)cleanup.push(off);}
  if(!p.isLocalParticipant&&audio.current){const off=call.bindAudioElement(audio.current,p.sessionId,'audioTrack');if(off)cleanup.push(off);}
  if(!p.isLocalParticipant&&screenAudio.current){const off=call.bindAudioElement(screenAudio.current,p.sessionId,'screenShareAudioTrack');if(off)cleanup.push(off);}
  return()=>{cleanup.forEach(fn=>{try{fn();}catch{}});};
 },[call,p.sessionId,p.isLocalParticipant]);
 return <View style={styles.tile}>
  {createElement('video',{ref:video,autoPlay:true,playsInline:true,muted:!!p.isLocalParticipant,style:{width:'100%',height:160,objectFit:'contain',backgroundColor:'#07110e'}})}
  {createElement('video',{ref:screen,autoPlay:true,playsInline:true,muted:true,style:{width:'100%',height:120,objectFit:'contain',backgroundColor:'#07110e'}})}
  {!p.isLocalParticipant&&createElement('audio',{ref:audio,autoPlay:true})}
  {!p.isLocalParticipant&&createElement('audio',{ref:screenAudio,autoPlay:true})}
  <Text style={styles.white}>{p.name||'Classroom member'}{p.isLocalParticipant?' (You)':''}</Text>
 </View>;
}
export default function ClassroomLiveView(props:Props){
 const {loading,user,session}=useAuth();
 // Do not mount the media room, policy lookup or Join control while the
 // router retains an underlying route during auth bootstrap or login.
 if(loading)return <View style={styles.screen}><ActivityIndicator color="#8de0b7"/></View>;
 if(!user?.id||session?.user.id!==user.id)return <View style={styles.screen}><Text style={styles.white}>Sign in to access this Classroom.</Text><Pressable accessibilityRole="button" style={styles.button} onPress={props.onExit}><Text style={styles.white}>Back to Classroom</Text></Pressable></View>;
 // Key by authenticated account as well as scope; sign-out unmounts room.
 return <BrowserRoom key={user.id+':'+props.classroomId+':'+props.sessionId} {...props}/>;
}
function BrowserRoom({classroomId,sessionId,classroomName,onExit}:Props){
 const connection=useRef<Connection|null>(null),mounted=useRef(true),joining=useRef(false),actionBusy=useRef(false);
 const generation=useRef(0),owner=useRef<string|null>(null),exitRef=useRef(onExit);
 const policy=useRef<RecitationPolicy>(normalizeBrowserRecitationPolicy(null));
 const observation=useRef<{id:string;started:number;optedIn:boolean;samples:RecitationSample[];sent:boolean;review?:boolean}|null>(null);
 useEffect(()=>{
  let active=true;
  void supabase.rpc('buklod_classroom_live_policy_v1',{p_session_id:sessionId}).then(({data,error})=>{if(active&&!error)policy.current=normalizeBrowserRecitationPolicy(data);},()=>undefined);
  return()=>{active=false;};
 },[sessionId]);
 exitRef.current=onExit;
 const [current,setCurrent]=useState<Connection|null>(null),[authority,setAuthority]=useState(OFF),[participants,setParticipants]=useState<StreamVideoParticipant[]>([]);
 const [rooms,setRooms]=useState<Room[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[status,setStatus]=useState('Ready to join with camera and microphone off.');
 const alive=(c:Connection)=>mounted.current&&connection.current===c&&!c.closed;
 const leave=()=>{
  generation.current++;const c=connection.current;connection.current=null;observation.current=null;
  if(c)void closeRoom(c);
  if(mounted.current){setCurrent(null);setAuthority(OFF);setParticipants([]);setRooms([]);}
 };
 useEffect(()=>{
  mounted.current=true;
  const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>{
   if(owner.current&&owner.current!==session?.user.id){leave();if(mounted.current)exitRef.current();}
  });
  return()=>{mounted.current=false;subscription.unsubscribe();leave();};
 },[]);
 async function refresh(c:Connection):Promise<boolean>{
  if(!alive(c)||c.statePending)return false;
  c.statePending=true;
  try{
   const data=await rpc({action:'state',session_id:sessionId,participant_id:c.access.participant_id});
   if(!alive(c))return false;
   const next=browserAuthority(c.access,sessionId,data,c.version);
   if(!next.recitation||!next.allowed)observation.current=null;
   else if(next.interactionId&&observation.current?.id!==next.interactionId)observation.current={id:next.interactionId,started:Date.now(),optedIn:false,samples:[],sent:false};
   if(observation.current?.review&&observation.current.id===next.interactionId)next.allowed=false;
   c.version=next.version;c.authority=next;c.verifiedAt=Date.now();
   setAuthority(next);
   if(next.ended){leave();setStatus('Classroom session ended or participant access was revoked.');return false;}
   if(!next.allowed)await mediaOff(c.call);
   if(!alive(c))return false;
   const list=Array.isArray(data.breakout_rooms)?data.breakout_rooms:[];
   const active:Room[]=list.map((r:any)=>r?.buklod_education_classroom_breakout_rooms||r).filter((r:any)=>r?.id&&r.status==='OPEN');
   setRooms(active);
   if(c.room&&!active.some(r=>r.id===c.room)){leave();setStatus('Breakout closed. Join the main Classroom again.');return false;}
   setStatus(next.allowed?'Live · controls available':'Listening · microphone and camera off');
   return next.allowed;
  }catch{
   if(alive(c)){if(observation.current)observation.current.optedIn=false;c.authority=OFF;c.verifiedAt=0;setAuthority(OFF);void mediaOff(c.call);setStatus('Connection not verified. Media disabled.');}
   return false;
  }finally{c.statePending=false;}
 }
 async function join(){
  if(joining.current||connection.current||!classroomId||!sessionId)return;
  joining.current=true;setBusy(true);setError('');
  const g=++generation.current;
  let a:Access|null=null,c:Connection|null=null;
  const valid=()=>mounted.current&&g===generation.current;
  try{
   const session=await supabase.auth.getSession();
   owner.current=session.data.session?.user.id??null;
   if(!owner.current||!valid())throw new Error('Sign in to join Classroom.');
   a=await rpc({action:'access',session_id:sessionId}) as Access;
   if(!valid()||a.user_id!==owner.current||a.classroom_id!==classroomId||!a.participant_id||!a.token||!a.api_key||!a.call_id||!['FACULTY','STUDENT'].includes(a.role))throw new Error('Classroom access identity mismatch.');
   const client=new StreamVideoClient({apiKey:a.api_key,token:a.token,user:{id:a.user_id,name:a.user_name}});
   const call=client.call(a.call_type||'default',a.call_id);
   c={access:a,client,call,closed:false,version:0,authority:OFF,verifiedAt:0,room:null,statePending:false,mediaPending:false};
   connection.current=c;
   // Explicitly opt out before joining; no ambient Connect media controls.
   await call.microphone.disable();await call.camera.disable();
   if(!alive(c))throw new Error('Classroom join cancelled.');
   await call.join({create:a.role==='FACULTY'});
   if(!alive(c)){await call.leave().catch(()=>undefined);throw new Error('Classroom join cancelled.');}
   setCurrent({...c});await refresh(c);
  }catch(e){
   if(c){if(connection.current===c)connection.current=null;void closeRoom(c);}
   else if(a?.participant_id)void rpc({action:'leave',participant_id:a.participant_id}).catch(()=>undefined);
   if(valid()){setCurrent(null);setError(message(e));}
  }finally{joining.current=false;if(mounted.current)setBusy(false);}
 }
 useEffect(()=>{
  const c=connection.current;
  if(!current||!c)return;
  setParticipants(c.call.state.participants??[]);
  const sub=c.call.state.participants$.subscribe(p=>{if(alive(c))setParticipants(p);});
  // Never trust a broadcast payload to turn on a student's hardware.
  const channel=supabase.channel('classroom-control-'+sessionId).on('broadcast',{event:'classroom-control'},()=>{void refresh(c);}).subscribe();
  const timer=setInterval(()=>{
   if(!alive(c))return;
   if(c.access.hard_stop_at&&Date.parse(c.access.hard_stop_at)<=Date.now()){leave();setStatus('Live class time allowance ended.');return;}
   if(Date.now()-c.verifiedAt>6000&&c.authority.allowed){if(observation.current)observation.current.optedIn=false;c.authority=OFF;setAuthority(OFF);void mediaOff(c.call);}
   void refresh(c);
  },3000);
  const evidenceTimer=setInterval(()=>{void observe(c);},1000);
  return()=>{sub.unsubscribe();clearInterval(timer);clearInterval(evidenceTimer);void supabase.removeChannel(channel);};
 },[current,sessionId]);
 async function observe(c:Connection){
  const o=observation.current;
  if(!alive(c)||!o||o.sent||c.access.role!=='STUDENT'||!c.authority.recitation||c.authority.interactionId!==o.id)return;
  const now=Date.now(),mine=c.call.state.participants.find(p=>p.isLocalParticipant&&p.userId===c.access.user_id);
  const connected=typeof navigator==='undefined'||navigator.onLine!==false;
  o.samples=[...o.samples.filter(s=>s.at>=now-30000),{at:now,connected,quality:String(mine?.connectionQuality??'')}].slice(-30);
  const fresh=c.authority.allowed&&now-c.verifiedAt<=6000;
  const decision=browserRecitationDecision({started:o.started,now,policy:policy.current,samples:o.samples,optedIn:o.optedIn,speaking:!!mine?.isSpeaking&&c.call.microphone.state.status==='enabled',fresh});
  if(!decision)return;
  // A new authenticated state check must still identify the same single-student interaction.
  if(!(await refresh(c))||!alive(c)||observation.current!==o||o.sent||!c.authority.recitation||c.authority.interactionId!==o.id)return;
  o.sent=true;
  if(decision.result!=='SPEECH_ACTIVITY'){o.review=true;c.authority={...c.authority,allowed:false};setAuthority(c.authority);void mediaOff(c.call);}
  try{
   await rpc({action:'interaction_result',session_id:sessionId,interaction_id:o.id,result:decision.result,network_evidence:{source:'BUKLOD_CLASSROOM_WEB_ROLLING',interaction_received_at:new Date(o.started).toISOString(),observed_at:new Date(now).toISOString(),response_window_ms:policy.current.responseMs,network_extension_ms:decision.extension,sustained_degraded:decision.poor,samples:decision.samples.map(s=>({observed_at:new Date(s.at).toISOString(),is_connected:s.connected,stream_connection_quality:s.quality}))}});
  }catch{if(alive(c))setStatus('Recitation evidence not confirmed; faculty review may be needed.');}
 }
 async function action(fn:(c:Connection)=>Promise<void>){
  const c=connection.current;if(!c||!alive(c)||actionBusy.current)return;
  actionBusy.current=true;setBusy(true);setError('');
  try{await fn(c);}catch(e){if(alive(c))setError(message(e));}finally{actionBusy.current=false;if(mounted.current)setBusy(false);}
 }
 function toggle(kind:'microphone'|'camera'|'screenShare'){
  void action(async c=>{
   const device=c.call[kind];
   if(device.state.status==='enabled'){if(kind==='microphone'&&observation.current)observation.current.optedIn=false;await device.disable();return;}
   if(kind==='screenShare'&&c.access.role!=='FACULTY')return;
   if(!(await refresh(c))||!alive(c)||!c.authority.allowed)return;
   const call=c.call;
   await device.enable();
   if(!alive(c)||c.call!==call||!c.authority.allowed||Date.now()-c.verifiedAt>6000){await device.disable();return;}
   if(kind==='microphone'&&c.access.role==='STUDENT'&&observation.current?.id===c.authority.interactionId&&observation.current){observation.current.optedIn=true;observation.current.started=Date.now();observation.current.samples=[];}
  });
 }
 function issue(type:string,target?:string){
  void action(async c=>{
   if(c.access.role!=='FACULTY'||!(await refresh(c))||!alive(c))return;
   await rpc({action:'interaction',session_id:sessionId,interaction_type:type,target_user_id:target??null});
   await refresh(c);
  });
 }
 function switchRoom(room:string|null){
  void action(async c=>{
   if(!(await refresh(c))&&(!alive(c)||c.authority.ended||Date.now()-c.verifiedAt>6000))return;
   const data=room?await rpc({action:'breakout_access',session_id:sessionId,room_id:room}):null;
   if(!alive(c))return;
   if(data&&(data.user_id!==c.access.user_id||data.classroom_id!==classroomId||!data.call_id))throw new Error('Breakout identity mismatch.');
   const old=c.call;await mediaOff(old);await old.leave();if(!alive(c))return;
   const next=c.client.call(c.access.call_type||'default',data?.call_id??c.access.call_id);
   c.call=next;c.room=room;if(observation.current)observation.current.optedIn=false;c.authority=OFF;c.verifiedAt=0;setAuthority(OFF);
   try{await next.microphone.disable();await next.camera.disable();if(!alive(c))throw new Error('Room switch cancelled.');await next.join({create:c.access.role==='FACULTY'});if(!alive(c)){await next.leave().catch(()=>undefined);return;}setCurrent({...c});await refresh(c);}
   catch(e){leave();setError(message(e));}
  });
 }
 const exit=()=>{leave();exitRef.current();};
 const button=(label:string,fn:()=>void,disabled=false)=><Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} style={[styles.button,disabled&&styles.disabled]} onPress={fn}><Text style={styles.white}>{label}</Text></Pressable>;
 return <ScrollView style={styles.screen} contentContainerStyle={{padding:16,gap:12}}>
  <Text style={styles.title}>{classroomName}</Text><Text style={styles.white}>{status}</Text>
  {error?<Text accessibilityRole="alert" style={styles.error}>{error}</Text>:null}
  {!current?<>
   <Text style={styles.white}>Join in listening mode. Camera and microphone are off until you explicitly enable them when permitted.</Text>
   {button('Join live classroom',()=>void join(),busy)}
  </>:<>
   <View style={styles.grid}>{participants.map(p=><Tile key={p.sessionId} p={p} call={current.call}/>)}</View>
   <View style={styles.grid}>
    {button('Toggle microphone',()=>toggle('microphone'),busy||!authority.allowed)}
    {button('Toggle camera',()=>toggle('camera'),busy||!authority.allowed)}
    {current.access.role==='FACULTY'&&button('Share or stop sharing screen',()=>toggle('screenShare'),busy||!authority.allowed)}
   </View>
   {current.access.role==='FACULTY'&&<View style={{gap:8}}>
    <Text style={styles.white}>Faculty controls</Text>
    <View style={styles.grid}>{button('Mute all',()=>issue('MUTE_ALL'),busy)}{button('Return to listening',()=>issue('RETURN_TO_LISTENING'),busy)}
    {participants.filter(p=>p.userId!==current.access.user_id).map(p=><Pressable key={p.sessionId} accessibilityRole="button" style={styles.button} disabled={busy} onPress={()=>issue('CALL_STUDENT',p.userId)}><Text style={styles.white}>Call {p.name||'student'}</Text></Pressable>)}</View>
    {button('Create breakout rooms',()=>void action(async c=>{
     if(c.access.role!=='FACULTY'||!(await refresh(c)))return;
     const ids=[...new Set(participants.filter(p=>p.userId!==c.access.user_id).map(p=>p.userId))];
     if(ids.length<2)throw new Error('At least two connected students are required.');
     await rpc({action:'create_breakouts',session_id:sessionId,rooms:[0,1].map(index=>({name:'Breakout '+(index+1),user_ids:ids.filter((_,i)=>i%2===index),timer_minutes:15}))});await refresh(c);
    }),busy)}
    {button('Close breakout rooms',()=>void action(async c=>{if(c.access.role==='FACULTY'&&await refresh(c)){await rpc({action:'close_breakouts',session_id:sessionId});await refresh(c);}}),busy)}
    {button('End class',()=>{if(typeof window!=='undefined'&&window.confirm('End this live classroom for everyone?'))void action(async c=>{
     if(c.access.role!=='FACULTY'||!(await refresh(c)))return;
     await rpc({action:'interaction',session_id:sessionId,interaction_type:'CLASS_ENDED'});
     const {error}=await supabase.rpc('buklod_classroom_end_live_v1',{p_session_id:sessionId});if(error)throw error;
     await c.call.endCall().catch(()=>undefined);exit();
    });},busy)}
   </View>}
   {current.room?button('Return to main room',()=>switchRoom(null),busy):rooms.map(r=><Pressable key={r.id} accessibilityRole="button" style={styles.button} disabled={busy} onPress={()=>switchRoom(r.id)}><Text style={styles.white}>{r.name}</Text></Pressable>)}
  </>}
  {busy?<ActivityIndicator color="#8de0b7"/>:null}
  {button('Back to Classroom',exit)}
 </ScrollView>;
}
const styles=StyleSheet.create({screen:{flex:1,backgroundColor:'#07110e'},title:{fontSize:24,fontWeight:'800',color:'#fff'},white:{color:'#fff'},error:{color:'#ffb2b2'},grid:{flexDirection:'row',flexWrap:'wrap',gap:8},tile:{flexGrow:1,minWidth:200,maxWidth:500,backgroundColor:'#10231c',padding:8,borderRadius:10},button:{backgroundColor:'#24583d',padding:12,borderRadius:8,alignSelf:'flex-start'},disabled:{opacity:.45}});
