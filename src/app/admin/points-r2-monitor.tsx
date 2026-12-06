import React,{useCallback,useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Image,Pressable,SafeAreaView,ScrollView,StyleSheet,Text,TextInput,View} from 'react-native';
import {router} from 'expo-router';
import {supabase} from '@/lib/supabase';
import {showBuklodAdOpportunity} from '@/lib/buklodAdOpportunities';
type FarmingActivity={activity_type:string;events:number;bp:number;pending_bp:number;max_events_per_user_day:number;max_bp_per_user_day:number;user_days_over_ten:number;missing_source_keys:number};
type FarmingReport={as_of:string;start_at:string;activities:FarmingActivity[];qmp:{qualified:number;disqualified:number;pending_or_held:number};social:{qualified:number;held:number;self_excluded:number};referral_flags:number;anon_mint_open:boolean;comment_budget_present:boolean};
type Activity={type:string;label:string;configured_points:number|null;active:boolean|null;source?:string;earned_count:number;earned_points:number};
type Nom={id:string;user_id:string;type:string;status:string;evidence_note:string;submitted_at:string};
type Pipeline={
 bible_quiz:{daily_attempts:number;completed:number;rewarded:number};
 attendance:{cluster_present_or_late_records:number;scope_points_credits:number;home_checkins:number;home_pending:number;home_approved:number;home_rejected:number;home_rewarded:number};
 mentoring:{reported:number;approved:number;pending_pastor:number;pending_admin:number};
};
type Report={as_of:string;activities:Activity[];nominations:{pending:number;approved:number;rejected:number};recent_nominations:Nom[];
 mentor_photos:number;pending_mentoring_photos:number;focus:{total:number;participation:number;learning:number;impact:number;unclassified:number}};
type Evidence={session_id:string;lesson:string;status:string;mentor_id:string;mentor_name:string;session_location:string|null;mentor_notes:string|null;attendees:{id:string;name:string}[];
 session_date:string;participant_count:number;photo_path:string|null};
export default function R2AdminMonitor(){
 const[report,setReport]=useState<Report|null>(null);const [pipeline,setPipeline]=useState<Pipeline|null>(null);
 const[loading,setLoading]=useState(true);
 const[error,setError]=useState('');const[busy,setBusy]=useState<string|null>(null);
 const[notes,setNotes]=useState<Record<string,string>>({});
 const[photos,setPhotos]=useState<Evidence[]>([]);
 const[photoUrls,setPhotoUrls]=useState<Record<string,string>>({});
 const [farming,setFarming]=useState<FarmingReport|null>(null);
 const [farmingStatus,setFarmingStatus]=useState<'loading'|'ready'|'unavailable'>('loading');
 const farmingRequest=useRef(0);
 const loadFarming=useCallback(async()=>{
  const seq=++farmingRequest.current;
  setFarming(null);setFarmingStatus('loading');
  try{
   const {data,error}=await (supabase as any).rpc('admin_get_buklod_point_farming_monitor_v1');
   if(error||!data||!Array.isArray(data.activities)||!data.qmp||!data.social)throw new Error('Farming report unavailable');
   if(seq===farmingRequest.current){setFarming(data as FarmingReport);setFarmingStatus('ready');}
  }catch{if(seq===farmingRequest.current)setFarmingStatus('unavailable');}
 },[]);
 useEffect(()=>()=>{farmingRequest.current++},[]);
 const load=useCallback(async()=>{
  void loadFarming();
  setLoading(true);setError('');
  try{const [overview,evidence,pipelineResult]=await Promise.all([
    (supabase as any).rpc('admin_get_buklod_r2_rewards_monitor_v1'),
    (supabase as any).rpc('admin_get_buklod_r2_mentor_evidence_v1'),
    (supabase as any).rpc('admin_get_buklod_r2_pipeline_monitor_v1')
   ]);
   if(overview.error)throw overview.error;
   if(evidence.error)throw evidence.error;
   if(pipelineResult.error)throw pipelineResult.error;
   setPipeline(pipelineResult.data as Pipeline);
   setReport(overview.data as Report);
   setPhotos(Array.isArray(evidence.data)?evidence.data:[]);
   setPhotoUrls({});
  }catch{setError('System Admin access or live monitor unavailable.');}
  finally{setLoading(false)}
 },[loadFarming]);
 useEffect(()=>{void load()},[load]);


 const viewPhoto=async(e:Evidence)=>{
  if(!e.photo_path)return;
  setError('');
  try{
   const{data,error}=await supabase.storage.from('buklod-mentoring-evidence')
     .createSignedUrl(e.photo_path,120);
   if(error)throw error;
   if(data?.signedUrl)setPhotoUrls(old=>({...old,[e.session_id]:data.signedUrl}));
  }catch{setError('Could not open private mentoring photo.')}
 };
 const reviewMentor=async(e:Evidence,approve:boolean)=>{
  if(busy||!photoUrls[e.session_id]||(notes[e.session_id]||'').trim().length<12)return;
  setBusy(e.session_id);setError('');
  try{
   const{error}=await(supabase as any).rpc('admin_review_mentor_session_r3',{
    p_session_id:e.session_id,p_approve:approve,p_admin_note:notes[e.session_id].trim()
   });
   if(error)throw error;await load();
  }catch(err){setError(err instanceof Error?err.message:'Mentor review failed');}
  finally{setBusy(null)}
 };
 const review=async(item:Nom,approved:boolean)=>{
  if(busy||!notes[item.id]||notes[item.id].trim().length<12)return;
  setBusy(item.id);setError('');
  try{const{error:e}=await(supabase as any).rpc('admin_review_buklod_r2_achievement_v1',{
   p_nomination_id:item.id,p_approve:approved,p_note:notes[item.id].trim()});
   if(e)throw e;await load();
  }catch(e){setError(e instanceof Error?e.message:'Review failed');}
  finally{setBusy(null)}
 };
 return <SafeAreaView style={s.root}><ScrollView contentContainerStyle={s.content}
 keyboardShouldPersistTaps="handled">
 <Pressable onPress={()=>router.back()}><Text style={s.back}>‹ Back</Text></Pressable>
 <Text style={s.title}>R2 Points — Live Admin Monitor</Text>
 <Text style={s.subtitle}>Server-authoritative rewards, attendance, and photo-backed mentoring. System Admin reviews completed evidence before any mentor BP award.</Text>
 {loading&&<ActivityIndicator color="#0A7436"/>}
 {!!error&&<Text accessibilityRole="alert" style={s.error}>{error}</Text>}
 <View style={s.card}>
 <Text style={s.heading}>Point Farming Watch · rolling 7 days</Text>
 {farmingStatus==='loading'&&<ActivityIndicator color="#0A7436"/>}
 {farmingStatus==='unavailable'&&<Text style={s.error}>Farming telemetry unavailable or backend not deployed. Do not interpret this as zero risk.</Text>}
 {farmingStatus==='ready'&&farming&&<>
 <Text style={s.info}>{new Date(farming.start_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'})} – {new Date(farming.as_of).toLocaleString('en-PH',{timeZone:'Asia/Manila'})} PHT</Text>
 <Text style={farming.anon_mint_open?s.error:s.stat}>{farming.anon_mint_open?'RED · Anonymous legacy mint permission open':'Legacy anonymous mint permission closed'}</Text>
 <Text style={s.info}>Comment budget helper: {farming.comment_budget_present?'Present (enforcement needs release evidence)':'Not deployed'}</Text>
 <Text style={s.stat}>QMP: {farming.qmp.qualified} qualified · {farming.qmp.disqualified} excluded · {farming.qmp.pending_or_held} pending/held</Text>
 <Text style={s.stat}>Social: {farming.social.held} held · {farming.social.self_excluded} self-interactions excluded</Text>
 <Text style={s.info}>Referral fraud flags recorded: {farming.referral_flags}</Text>
 {farming.activities.map(a=><View key={a.activity_type} style={s.row}>
  <Text style={s.name}>{a.activity_type.replace(/_/g,' ')}</Text>
  <Text style={s.stat}>{a.bp} BP · {a.events} credits · {a.pending_bp} BP pending</Text>
  <Text style={s.info}>Peak/member/Manila day: {a.max_bp_per_user_day} BP · {a.max_events_per_user_day} credits; {a.user_days_over_ten} member-days over 10 credits</Text>
  {a.missing_source_keys>0&&<Text style={s.error}>{a.missing_source_keys} missing source keys — investigate</Text>}
 </View>)}
 <Text style={s.info}>Volumes are settlement-time signals, not proof of fraud. Catch-up activity and legitimate tier progression can raise peaks. No automatic sanctions or historical deductions.</Text>
 </>}
 </View>
 {report&&<>
 <Text style={s.info}>Updated {new Date(report.as_of).toLocaleString('en-PH')}</Text>
 <View style={s.card}>
 <Text style={s.heading}>Major Achievement Requests</Text>
 <Text style={s.stat}>Pending {report.nominations.pending} · Approved {report.nominations.approved} · Rejected {report.nominations.rejected}</Text>
 <Text style={s.stat}>Mentor photos submitted: {report.mentor_photos}</Text>
 <Text style={s.stat}>New sessions still missing photo: {report.pending_mentoring_photos}</Text>
 </View>

 {pipeline&&<View style={s.card}>
   <Text style={s.heading}>Live earning pipeline (30 days)</Text>
   <Text style={s.stat}>Bible Quiz: {pipeline.bible_quiz.daily_attempts} started, {pipeline.bible_quiz.completed} completed, {pipeline.bible_quiz.rewarded} rewarded</Text>
   <Text style={s.stat}>Home Check In Today: {pipeline.attendance.home_checkins} submitted, {pipeline.attendance.home_pending} pending, {pipeline.attendance.home_approved} approved, {pipeline.attendance.home_rejected} rejected, {pipeline.attendance.home_rewarded} credited</Text>
   <Text style={s.stat}>Cluster attendance: {pipeline.attendance.cluster_present_or_late_records} recorded present/late, {pipeline.attendance.scope_points_credits} scope attendance credits</Text>
   <Text style={s.stat}>Mentoring: {pipeline.mentoring.reported} reported, {pipeline.mentoring.approved} approved, {pipeline.mentoring.pending_pastor} awaiting Pastor, {pipeline.mentoring.pending_admin} awaiting Admin</Text>
   <Text style={s.info}>Attendance record counts and rewarded counts are separate audit measures; late corrections and non-Cluster scope awards can differ.</Text>
 </View>}
 <Text style={s.heading}>Mentoring Lesson Reports — System Admin Review</Text>
 {photos.filter(p=>p.status==='pending_admin'||(p.status==='reported'&&!!p.photo_path)).length===0&&
   <Text style={s.info}>No completed mentor photo reports awaiting approval.</Text>}
 {photos.filter(p=>p.status==='reported'&&!p.photo_path).length>0&&
   <Text style={s.info}>{photos.filter(p=>p.status==='reported'&&!p.photo_path).length} saved mentor reports still require photo evidence; they are not approvable yet.</Text>}
 {photos.filter(p=>p.status==='pending_admin'||(p.status==='reported'&&!!p.photo_path)).map(item=><View style={s.card} key={item.session_id}>
  <Text style={s.heading}>{item.lesson}</Text>
  <Text style={s.info}>Mentor: {item.mentor_name||item.mentor_id.slice(0,8)}</Text>
  <Text style={s.info}>Venue: {item.session_location||'Not provided'} · {item.session_date}</Text>
  <Text style={s.info}>{item.participant_count} learners: {(item.attendees||[]).map(a=>a.name).join(', ')||'No registered learners'}</Text>
  <Text style={s.evidence}>Mentor notes: {item.mentor_notes||'No notes'}</Text>
  <Text style={s.info}>Private evidence received · verify attendance, lesson, venue and photo before approval.</Text>
  <Text style={s.info}>{item.photo_path?'Evidence uploaded':'Evidence photo missing'}</Text>
  {item.photo_path&&<Pressable style={s.btn} onPress={()=>void viewPhoto(item)}>
   <Text style={s.btnText}>View private mentoring photo</Text>
  </Pressable>}
  {!!photoUrls[item.session_id]&&<Image source={{uri:photoUrls[item.session_id]}}
    style={{width:'100%',height:190,borderRadius:12}} resizeMode="contain"/>}
  <TextInput style={s.note} placeholder="Verification note (12+ characters)" multiline
    placeholderTextColor="#79887D" value={notes[item.session_id]||''}
    onChangeText={v=>setNotes(old=>({...old,[item.session_id]:v}))}/>
  <View style={s.actions}>
   <Pressable style={[s.btn,(!photoUrls[item.session_id]||(notes[item.session_id]||'').trim().length<12)&&s.disabled]}
    disabled={busy!==null||!photoUrls[item.session_id]||(notes[item.session_id]||'').trim().length<12}
    onPress={()=>void reviewMentor(item,true)}><Text style={s.btnText}>Approve session</Text></Pressable>
   <Pressable style={[s.btn,s.reject,(notes[item.session_id]||'').trim().length<12&&s.disabled]}
    disabled={busy!==null||(notes[item.session_id]||'').trim().length<12}
    onPress={()=>void reviewMentor(item,false)}><Text style={s.btnText}>Reject</Text></Pressable>
  </View>
 </View>)}
 <Text style={s.heading}>Pending verification</Text>
 {report.recent_nominations.filter(n=>n.status==='pending').length===0&&<Text style={s.info}>No pending milestones.</Text>}
 {report.recent_nominations.filter(n=>n.status==='pending').map(item=><View style={s.card} key={item.id}>
  <Text style={s.heading}>{item.type.replace(/_/g,' ')}</Text>
  <Text style={s.info}>Member reference: {item.user_id.slice(0,8)} · {new Date(item.submitted_at).toLocaleDateString('en-PH')}</Text>
  <Text style={s.evidence}>{item.evidence_note}</Text>
  <TextInput style={s.note} multiline placeholder="Verification decision and reason (12+ characters)"
   placeholderTextColor="#79887D" value={notes[item.id]||''}
   onChangeText={v=>setNotes(old=>({...old,[item.id]:v}))}/>
  <View style={s.actions}>
  <Pressable disabled={busy!==null||(notes[item.id]||'').trim().length<12}
   style={[s.btn,busy!==null&&s.disabled]} onPress={()=>void review(item,true)}>
   <Text style={s.btnText}>Approve verified</Text>
  </Pressable>
  <Pressable disabled={busy!==null||(notes[item.id]||'').trim().length<12}
   style={[s.btn,s.reject,busy!==null&&s.disabled]} onPress={()=>void review(item,false)}>
   <Text style={s.btnText}>Reject</Text>
  </Pressable></View>
 </View>)}
 <View style={s.card}>
  <Text style={s.heading}>Reward Focus — Actual 30-day basis</Text>
  <Text style={s.stat}>Total: {report.focus.total} credited BP</Text>
  <Text style={s.info}>Participation: {report.focus.participation} BP · target 40%</Text>
  <Text style={s.info}>Learning & Skills: {report.focus.learning} BP · target 35%</Text>
  <Text style={s.info}>Community Impact: {report.focus.impact} BP · target 25%</Text>
  <Text style={s.info}>Other/unclassified: {report.focus.unclassified} BP (not concealed)</Text>
 </View>
 <Text style={s.heading}>Live Reward Rules & Credits (30 days)</Text>
 {report.activities.map(a=><View style={s.row} key={a.type}>
  <Text style={s.name}>{a.label}</Text>
  <Text style={s.info}>{a.source==='ledger_without_current_rule'?'Legacy ledger event without active catalog mapping':a.active?'Active':'Disabled'} · {a.configured_points===null?'Legacy amount':`rule +${a.configured_points} BP`}</Text>
  <Text style={s.stat}>{a.earned_count} credits · {a.earned_points} BP issued</Text>
 </View>)}
 </>}
 <Pressable onPress={()=>void load()} style={s.reload}><Text style={s.btnText}>Refresh live monitor</Text></Pressable>
 </ScrollView></SafeAreaView>
}
const s=StyleSheet.create({
 root:{flex:1,backgroundColor:'#F7FAF8'},content:{padding:16,paddingBottom:44,gap:11},
 back:{color:'#16743E',fontWeight:'800',fontSize:14},
 title:{color:'#1C5030',fontSize:22,fontWeight:'900'},subtitle:{color:'#617B69',fontSize:12,lineHeight:18},
 heading:{color:'#244B32',fontWeight:'900',fontSize:14},stat:{color:'#186A3B',fontSize:12,fontWeight:'800'},
 card:{backgroundColor:'white',padding:15,borderRadius:14,borderColor:'#DCE9DC',borderWidth:1,gap:8},
 info:{fontSize:11,color:'#647668'},evidence:{fontSize:12,color:'#364C3A',lineHeight:19},
 note:{borderWidth:1,borderRadius:10,borderColor:'#CADDCF',padding:11,minHeight:75,color:'#213C2A'},
 actions:{flexDirection:'row',gap:10},btn:{backgroundColor:'#0A7436',borderRadius:9,padding:11,flex:1,alignItems:'center'},
 btnText:{fontSize:11,color:'white',fontWeight:'900'},reject:{backgroundColor:'#AD4B39'},disabled:{opacity:0.45},
 row:{backgroundColor:'white',borderRadius:11,padding:12,gap:4},
 name:{fontSize:12,fontWeight:'800',color:'#254B35'},
 error:{backgroundColor:'#FFE9E2',color:'#A73525',padding:12,borderRadius:10},
 reload:{backgroundColor:'#155B35',padding:13,alignItems:'center',borderRadius:10}
});
