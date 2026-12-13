import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Pressable,Text,View} from 'react-native';
import {supabase} from '@/lib/supabase';
type Category={kind:string;events:number;members:number};
type Leader={kind:string;name:string;count:number;rank:number};
type Timed={verified_sessions:number;verified_mentee_completions:number;unique_mentors:number;unique_mentees:number;awaiting_verification:number;credited_session_bp:number;credited_session_qmp:number;credited_activity_bp:number;credited_activity_qmp:number;faithful_mentor_awards:number;credited_faithful_bp:number;credited_faithful_qmp:number;clusters:{id:string;name:string;sessions:number;completions:number;learners:number;rank:number}[];latest_sessions:{id:string;cluster_name:string;mentor_name:string;verified_learners:number;verified_at:string}[]};
type Report={timed_mentoring?:Timed;month:string;unique_members:number;categories:Category[];top:Leader[];unavailable:string[];recognition_only:boolean};
const labels:Record<string,string>={daily_reading:'Daily Reading',word:'Word / Devotion',abaka:'ABAKA',buklod_101_105:'BUKLOD 101–105',buklod_106_107:'BUKLOD 106–107',legacy_mentor_report:'Legacy approved mentor reports (not dual verified)',dual_verified_session:'Dual-verified mentoring sessions',dual_verified_mentee:'Dual-verified mentee completions'};
function manilaMonth(offset:number){
 const date=new Date(Date.now()+8*3600000);
 return new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+offset,1)).toISOString().slice(0,10);
}
export default function BuklodAdminFaithMonthlyReport(){
 const [offset,setOffset]=useState(0),[report,setReport]=useState<Report|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const seq=useRef(0);
 useEffect(()=>{const {data:{subscription}}=supabase.auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT'||event==='SIGNED_IN'){seq.current++;setReport(null);setBusy(false);setError('');}});return()=>{seq.current++;subscription.unsubscribe();};},[]);
 const selectMonth=(delta:number)=>{seq.current++;setOffset(v=>Math.max(-12,Math.min(0,v+delta)));setReport(null);setError('');setBusy(false);};
 const load=async()=>{
  const n=++seq.current;setBusy(true);setError('');setReport(null);
  try{
   const {data:{user},error:authError}=await supabase.auth.getUser();
   if(authError||!user)throw Error('Sign in as System Admin.');
   const month=manilaMonth(offset);
   const {data,error}=await (supabase as any).rpc('buklod_admin_faith_monthly_candidate_v1',{p_month:month});
   const {data:{user:current}}=await supabase.auth.getUser();
   if(n!==seq.current)return;
   if(current?.id!==user.id)throw Error('Account changed. Reload report.');
   if(error?.code==='PGRST202'||error?.code==='42883')throw Error('Monthly report backend is not yet available.');
   if(error||data?.month!==month||!Array.isArray(data?.categories)||!Array.isArray(data?.top)||!Array.isArray(data?.unavailable)||data?.recognition_only!==true)throw Error('Unable to load authorized monthly report.');
   setReport(data);
  }catch(e){if(n===seq.current)setError(e instanceof Error?e.message:'Report unavailable.');}
  finally{if(n===seq.current)setBusy(false);}
 };
 return <View style={{padding:12,borderRadius:12,borderWidth:1,borderColor:'#D1E1D6',backgroundColor:'#F2F8F3',gap:8}}>
  <Text style={{fontSize:16,fontWeight:'900',color:'#185D38'}}>General Faith Formation</Text>
  <Text style={{fontSize:12,color:'#405E4B'}}>Monthly verified activity · Manila time · recognition review only</Text>
  <View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center'}}>
   <Pressable accessibilityRole="button" accessibilityLabel="Previous month" disabled={offset<=-12} onPress={()=>selectMonth(-1)}><Text style={{color:'#185D38',padding:8}}>‹ Previous</Text></Pressable>
   <Text style={{color:'#185D38',fontWeight:'700'}}>{manilaMonth(offset).slice(0,7)}</Text>
   <Pressable accessibilityRole="button" accessibilityLabel="Next month" disabled={offset>=0} onPress={()=>selectMonth(1)}><Text style={{color:'#185D38',padding:8}}>Next ›</Text></Pressable>
  </View>
  <Pressable accessibilityRole="button" disabled={busy} onPress={()=>void load()} style={{padding:10,borderRadius:8,backgroundColor:'#185D38'}}>
   {busy?<ActivityIndicator color="#fff"/>:<Text style={{color:'#fff',fontWeight:'700',textAlign:'center'}}>Load monthly report</Text>}
  </Pressable>
  {error?<Text accessibilityRole="alert" style={{color:'#9A302B'}}>{error}</Text>:null}
  {report&&<>
   <Text style={{fontWeight:'700',color:'#185D38'}}>Unique learners: {report.unique_members}</Text>
   {report.categories.map(c=><Text key={c.kind} style={{color:'#294F38'}}>{labels[c.kind]||c.kind}: {c.events} verified records · {c.members} participants</Text>)}
   <Text style={{fontWeight:'800',color:'#185D38'}}>Top monthly activity (per category)</Text>
   {report.top.length?report.top.map((t,i)=><Text key={t.kind+':'+i} style={{color:'#294F38'}}>{labels[t.kind]||t.kind} · #{t.rank} {t.name} — {t.count}</Text>):<Text style={{color:'#405E4B'}}>No qualifying records this month.</Text>}
   {report.timed_mentoring&&<>
    <Text style={{fontWeight:'800',color:'#185D38'}}>Verified mentoring analysis</Text>
    <Text style={{color:'#294F38'}}>{report.timed_mentoring.verified_sessions} sessions · {report.timed_mentoring.unique_mentors} mentors · {report.timed_mentoring.verified_mentee_completions} learner completions · {report.timed_mentoring.unique_mentees} unique learners</Text>
    <Text style={{color:'#294F38'}}>Ended this month, still awaiting verification: {report.timed_mentoring.awaiting_verification}</Text>
    <Text style={{color:'#294F38'}}>Matched credited receipts this month: sessions {report.timed_mentoring.credited_session_bp} BP / {report.timed_mentoring.credited_session_qmp} QMP; shares {report.timed_mentoring.credited_activity_bp} BP / {report.timed_mentoring.credited_activity_qmp} QMP; Faithful Mentor {report.timed_mentoring.faithful_mentor_awards} awards ({report.timed_mentoring.credited_faithful_bp} BP / {report.timed_mentoring.credited_faithful_qmp} QMP).</Text>
    <Text style={{fontWeight:'800',color:'#185D38'}}>Cluster rankings · top 100</Text>
    {report.timed_mentoring.clusters.map(c=><Text key={c.id} style={{color:'#294F38'}}>#{c.rank} {c.name} — {c.sessions} sessions · {c.completions} completions · {c.learners} learners</Text>)}
    <Text style={{fontWeight:'800',color:'#185D38'}}>Verified session report · latest 100</Text>
    {report.timed_mentoring.latest_sessions.map(s=><Text key={s.id} style={{color:'#294F38'}}>{s.cluster_name} · {s.mentor_name} · {s.verified_learners} verified learners · {new Date(s.verified_at).toLocaleDateString('en-PH',{timeZone:'Asia/Manila'})}</Text>)}
    <Text style={{fontSize:12,color:'#405E4B'}}>Sessions counted once at first verified receipt; learner completions counted independently. Receipt totals are not payout or cash settlement amounts.</Text>
   </>}
   {!!report.unavailable.length&&<Text style={{color:'#8D5C26'}}>Not included yet: {report.unavailable.join(', ')}.</Text>}
   <Text style={{fontSize:12,color:'#405E4B'}}>Activity counts are not a spirituality score or automatic reward entitlement. No BP/QMP issued here.</Text>
  </>}
 </View>;
}
