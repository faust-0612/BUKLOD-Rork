import React,{useCallback,useRef,useState} from 'react';
import {ActivityIndicator,Pressable,Text,View} from 'react-native';
import {router,useFocusEffect} from 'expo-router';
import {supabase} from '@/lib/supabase';
import {buildScopeBuklodLessonHubPath} from '@/lib/buklodLessonStages';
import {useGenesisHomeColor} from '@/features/season2/genesis/genesisHomeSurface';

type Learner={id:string;name:string;total:number;completed:number;month_completed:number;last_progress:string|null;last_verified:string|null;next_lesson:string|null;next_stage:number|null;next_start:string|null;days:number|null;status:string;pending:boolean};
type Report={status:'ok'|'not_mentor';scope_id:string;actor_id:string;as_of?:string;learners?:Learner[]};
const labels:Record<string,string>={review:'30+ days · Review',urgent:'21+ days · Urgent follow-up',priority:'14+ days · Priority follow-up',follow_up:'7+ days · Follow-up needed',on_track:'On track',complete:'Published lessons complete',pending_verification:'Valid verification pending',paused:'Approved mentor pause',exempt:'Approved exemption',in_session:'Session in progress',commitment_needed:'Commitment needed',no_eligible_lesson:'No eligible lesson now',interval_wait:'Required lesson interval',unknown:'Progress age unavailable'};
const follow=new Set(['review','urgent','priority','follow_up']);
const format=(v:string|null)=>v?new Date(v).toLocaleString('en-PH',{timeZone:'Asia/Manila',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'Not recorded';
export default function BuklodMenteeProgressCard({scopeId,viewerId,refreshKey=0}:{scopeId:string;viewerId:string;refreshKey?:number}){
 const gc=useGenesisHomeColor();const seq=useRef(0);
 const [report,setReport]=useState<Report|null>(null),[busy,setBusy]=useState(true),[failed,setFailed]=useState(false),[expanded,setExpanded]=useState(false),[retry,setRetry]=useState(0);
 useFocusEffect(useCallback(()=>{
  const token=++seq.current;const controller=new AbortController();
  setReport(null);setBusy(true);setFailed(false);
  const timeout=setTimeout(()=>controller.abort(),12000);
  void (async()=>{try{
   const {data,error}=await (supabase as any).rpc('buklod_my_cluster_mentee_progress_v1',{p_scope_id:scopeId}).abortSignal(controller.signal);
   if(seq.current!==token)return;
   if(error||!data||data.actor_id!==viewerId||data.scope_id!==scopeId||!['ok','not_mentor'].includes(data.status)||(data.status==='ok'&&!Array.isArray(data.learners)))throw new Error('Unavailable');
   setReport(data as Report);
  }catch{if(seq.current===token)setFailed(true);}
  finally{clearTimeout(timeout);if(seq.current===token)setBusy(false);}
  })();
  return()=>{seq.current++;clearTimeout(timeout);controller.abort();};
 },[scopeId,viewerId,refreshKey,retry]));
 const ink=gc('#173B2F','ink'),muted=gc('#52685C','muted'),accent=gc('#176B4A','accent'),border=gc('#CFE4D2','border');
 const button=(label:string,onPress:()=>void)=><Pressable accessibilityRole="button" onPress={onPress} style={{padding:9,borderWidth:1,borderColor:border,borderRadius:9}}><Text style={{color:accent,fontWeight:'800'}}>{label}</Text></Pressable>;
 const openPortal=()=>router.push(buildScopeBuklodLessonHubPath(scopeId) as any);
 if(report?.status==='not_mentor')return null;
 const rows=report?.learners??[],needs=rows.filter(r=>follow.has(r.status)),urgent=needs.filter(r=>r.status==='review'||r.status==='urgent'),onTrack=rows.filter(r=>r.status==='on_track'),pending=rows.filter(r=>r.pending),month=rows.filter(r=>r.month_completed>0).length;
 const completed=rows.filter(r=>r.status==='complete').length;
 const stats=[['Assigned',rows.length],['Follow-up',needs.length],['Urgent / review',urgent.length],['On track',onTrack.length],['Pending verification',pending.length],['Progress this month',month]];
 return <View style={{backgroundColor:gc('#EDF7EF','card'),borderColor:border,borderWidth:1,borderRadius:14,padding:12,gap:9}}>
  <Text style={{color:ink,fontSize:15,fontWeight:'900'}}>Mentee Progress &amp; Follow-up</Text>
  <Text style={{color:muted,fontSize:12}}>Private to authorized Cluster mentors. Follow-up is encouragement, not a penalty.</Text>
  {busy?<ActivityIndicator color={accent}/>:failed?<><Text accessibilityRole="alert" style={{color:muted}}>Progress unavailable. No inactivity status inferred.</Text>{button('Retry',()=>setRetry(x=>x+1))}</>:report?.status==='ok'?<>
   <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{stats.map(([label,count])=><View key={String(label)} style={{flexGrow:1,flexBasis:'30%',padding:8,borderRadius:8,backgroundColor:gc('#FFFFFF','inset')}}><Text style={{fontWeight:'900',fontSize:17,color:ink}}>{count}</Text><Text style={{color:muted,fontSize:11}}>{label}</Text></View>)}</View>
   <Text style={{color:muted,fontSize:12}}>{completed} mentee(s) completed published lessons · {rows.reduce((sum,r)=>sum+r.month_completed,0)} verified lesson completions this month (Manila).</Text>
   {!rows.length?<Text style={{color:muted}}>No active assigned mentees in this Cluster.</Text>:null}
   {needs.length>0?<Text accessibilityRole="alert" style={{fontWeight:'800',color:gc('#9A5811','warning')}}>{needs.length} mentee(s) may need encouragement or follow-up.</Text>:null}
   {(expanded?rows:rows.slice(0,3)).map(r=>{
    const color=r.status==='review'||r.status==='urgent'?gc('#A32D40','critical'):follow.has(r.status)?gc('#8A5510','warning'):accent;
    const pct=r.total>0?Math.min(100,Math.max(0,r.completed/r.total*100)):0;
    return <View key={r.id} style={{gap:5,padding:10,borderRadius:9,backgroundColor:gc('#FFFFFF','inset')}}>
     <Text style={{color:ink,fontWeight:'800'}}>{r.name}</Text>
     <Text style={{color, fontWeight:'700'}}>{labels[r.status]??'Status unavailable'}</Text>
     <Text style={{color:muted}}>{r.completed} / {r.total} currently published required or assigned lessons verified</Text>
     <View accessibilityLabel={Math.round(pct)+' percent complete'} style={{height:6,borderRadius:4,overflow:'hidden',backgroundColor:border}}><View style={{height:6,width:`${pct}%`,backgroundColor:accent}}/></View>
     <Text style={{color:muted,fontSize:11}}>Last lesson progress: {format(r.last_progress)} · Last verified mentoring: {format(r.last_verified)}</Text>
     {r.days!==null&&follow.has(r.status)?<Text style={{color:muted,fontSize:11}}>{r.days} calendar days since assignment or last verified progress (advisory).</Text>:null}
     {r.pending&&r.status!=='pending_verification'?<Text style={{color:muted,fontSize:11}}>Session verification needs attention.</Text>:null}
     {r.next_lesson?<Text style={{color:ink,fontSize:12}}>Next qualified lesson: {r.next_stage} · {r.next_lesson}</Text>:null}
     {r.next_start?<Text style={{color:muted,fontSize:11}}>Earliest next session: {format(r.next_start)} (Manila)</Text>:null}
     <View style={{flexDirection:'row',flexWrap:'wrap',gap:7}}>
      {button('Plan / start mentoring',openPortal)}
      {button('Message mentee',()=>router.push({pathname:'/connect/personal/[threadId]',params:{threadId:'new',targetUserId:r.id,otherUserName:r.name}} as any))}
     </View>
    </View>;
   })}
   {rows.length>3?button(expanded?'Show less':'View all mentees ('+rows.length+')',()=>setExpanded(v=>!v)):null}
   {button('Open mentoring & verification',openPortal)}
   <Text style={{color:muted,fontSize:11}}>Updated {format(report.as_of??null)} Manila · 7/14/21/30-day advisory follow-up; not the penalty clock.</Text>
  </>:null}
 </View>;
}
