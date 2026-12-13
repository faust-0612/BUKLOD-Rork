import {useBuklodTheme} from '@/providers/BuklodThemeProvider';
import {useBuklodScopedWorkspaceContentInsets} from '@/lib/buklodSafeArea';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { Card, SectionTitle, useThemedShared } from '@/components/UI';
import { shareCsv } from '@/lib/reports/export';
import { useAuth } from '@/providers/AuthProvider';
import { isSameSignedInAccount } from '@/lib/buklodFaithOfflineWarmup';
import {COORDINATOR_RELEASE_ENABLED} from '@/lib/communityCoordinatorMarketing';

import { acknowledgmentLabel, actionStatusLabel } from '@/lib/actionAcknowledgment';
import { normalizeActionSourceRef, personalLessonEvidenceLabel } from '@/lib/actionLessonEvidence';

type Task = { lesson_evidence?: {status:string;evidence_ref:string|null}; id:string; scope_id:string; scope_name:string; assignee_id:string; assignee_name:string; title:string; deliverable:string; source_kind:string; source_ref:string; due_date:string; status:string; version:number; updated_at:string; reminder_enabled:boolean; reminder_muted:boolean; reminder_pause_until:string|null };
type Scope = { id:string; name:string; type:string; parent_scope_id:string|null; open:number; overdue:number; review:number; completed:number };
type Dashboard = { admin:boolean; total:number; tasks:Task[]; scopes:Scope[] };
type Member = { user_id:string; full_name:string };
type Overview = {scope_id:string;scope_name:string;scope_type:string;faith:Record<string,unknown>;report:Record<string,unknown>;attendance:Record<string,unknown>};
type FaithSuggestion={scope_id:string;user_id:string;scope_name:string;member_name:string;source_ref:string;metric:string;scope_matches:number};
const faithKey=(i:FaithSuggestion)=>i.user_id+':'+i.metric+':'+i.scope_id;
const faithPrefix=(i:FaithSuggestion)=>i.user_id+':'+i.metric+':';
type Event = { action:string; note:string; created_at:string; actor_id:string; version:number };
const filters = ['all','open','overdue','review','completed','closed'] as const;
type Filter = typeof filters[number];
const kinds = ['instruction','faith','attendance','cluster_report','meeting'] as const;
type Kind = typeof kinds[number];
async function rpc<T>(name:string,args:Record<string,unknown>):Promise<T> {
  const {data,error}=await (supabase as any).rpc(name,args);
  if(error) throw error;
  return data as T;
}
function message(e:unknown){return typeof e==='object'&&e!==null&&'message' in e?String(e.message):String(e);}
function csvSafe(v:string){return /^[\s]*[=+\-@\t\r]/.test(v)?"'"+v:v;}
function Action({label,onPress,disabled=false}:{label:string;onPress:()=>void;disabled?:boolean}){const shared=useThemedShared();const {theme}=useBuklodTheme();
 return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={{padding:10,marginVertical:3,borderWidth:1,borderColor:theme.border,backgroundColor:theme.surface,borderRadius:10,opacity:disabled?0.45:1}}><Text style={shared.body}>{label}</Text></Pressable>;
}
type CoordinatorActionPage={total:number;tasks:{id:string;campaign_title:string;title:string;deliverable:string;due_date:string;status:string;overdue:boolean;reminder_muted:boolean;pause_until:string|null;reminder_due:boolean}[]};
/** Separate, account-bound read projection. No generic Action Tracker write or ACL changes. */
function CoordinatorPersonalActions({owner,filter}:{owner:string;filter:Filter}){
 const shared=useThemedShared();
 const [offset,setOffset]=useState(0);
 const [result,setResult]=useState<{owner:string;filter:Filter;offset:number;page:CoordinatorActionPage}|null>(null);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const [attempt,setAttempt]=useState(0);
 const [saving,setSaving]=useState(false);
 const writeLock=useRef(false);
 const visible=useRef(false);
 useFocusEffect(useCallback(()=>{
  visible.current=true;
  // A save can finish while this screen is blurred. Restore the control from the live lock.
  setSaving(writeLock.current);
  return()=>{visible.current=false;};
 },[]));
 const setReminder=async(id:string,mode:'MUTE'|'RESUME'|'PAUSE_7_DAYS')=>{
  if(writeLock.current||!visible.current)return;
  writeLock.current=true;setSaving(true);
  try{
   if(!await isSameSignedInAccount(owner)||!visible.current)return;
   await rpc<void>('buklod_ccs_action_reminder_v1',{p_id:id,p_mode:mode});
   if(visible.current&&await isSameSignedInAccount(owner)&&visible.current)setAttempt(a=>a+1);
  }catch(e){if(visible.current)setError('Could not save coordinator reminder preference.');}
  finally{writeLock.current=false;if(visible.current)setSaving(false);}
 };
 useFocusEffect(useCallback(()=>{
  let active=true;
  setLoading(true);setError('');setResult(null);
  void (async()=>{
   try{
    if(!await isSameSignedInAccount(owner)||!active)return;
    const page=await rpc<CoordinatorActionPage>('buklod_ccs_my_action_tasks_v1',{p_filter:filter,p_offset:offset});
    if(!active||!await isSameSignedInAccount(owner)||!active)return;
    setResult({owner,filter,offset,page});
   }catch(e){if(active)setError('Coordinator tasks unavailable.');}
   finally{if(active)setLoading(false);}
  })();
  return()=>{active=false;};
 },[owner,filter,offset,attempt]));
 const page=result?.owner===owner&&result.filter===filter&&result.offset===offset?result.page:null;
 if(page?.total===0&&!offset)return null;
 return <Card><Text style={shared.h2}>Community Coordinator · My campaign tasks</Text>
  <Text style={shared.muted}>Personal campaign milestones only. Due-date reminders appear here; no background notification or penalty.</Text>
  {loading?<ActivityIndicator/>:null}
  {!!error?<><Text style={shared.muted}>{error}</Text><Action label="Retry coordinator tasks" onPress={()=>setAttempt(a=>a+1)}/></>:null}
  {page?.tasks.map(t=><View key={t.id} style={{marginVertical:6}}><Text style={shared.h2}>{t.title}</Text><Text style={shared.muted}>{t.campaign_title} · {t.status} · {t.due_date}{t.overdue?' · Overdue':''}</Text><Text style={shared.body}>{t.deliverable}</Text>{['OPEN','RETURNED'].includes(t.status)?<View><Text style={shared.muted}>{t.reminder_muted?'Reminder muted':t.pause_until?'Paused until '+t.pause_until:t.reminder_due?'Reminder: due within 3 days or overdue':'Reminder active'}</Text><Action label="Mute reminder" disabled={saving||loading} onPress={()=>void setReminder(t.id,'MUTE')}/><Action label="Pause for 7 days" disabled={saving||loading} onPress={()=>void setReminder(t.id,'PAUSE_7_DAYS')}/><Action label="Resume reminder" disabled={saving||loading} onPress={()=>void setReminder(t.id,'RESUME')}/></View>:null}</View>)}
  {page?<><Action label="Previous coordinator page" disabled={!offset||loading} onPress={()=>setOffset(v=>Math.max(0,v-50))}/><Action label="Next coordinator page" disabled={offset+50>=page.total||loading} onPress={()=>setOffset(v=>v+50)}/><Action label="Manage milestones in Coordinator Office" onPress={()=>router.push('/community-coordinator' as any)}/></>:null}
 </Card>;
}
export default function ActionTracker(){
 const params=useLocalSearchParams<{scopeId?:string;sourceKind?:string}>();
 const scopeId=typeof params.scopeId==='string'?params.scopeId:'';
 const {user}=useAuth();
 return <ActionTrackerSession key={(user?.id||'')+':'+scopeId} scopeId={scopeId} sourceKind={params.sourceKind}/>;
}
function ActionTrackerSession({scopeId,sourceKind}:{scopeId:string;sourceKind?:string}){
 const shared=useThemedShared();const {theme}=useBuklodTheme();const safeInsets=useBuklodScopedWorkspaceContentInsets();
 const inputStyle={borderWidth:1,borderColor:theme.border,borderRadius:8,padding:10,marginVertical:4,backgroundColor:theme.inputSurface,color:theme.textPrimary} as const;
 const {user}=useAuth();
 const [filter,setFilter]=useState<Filter>('open');
 const [offset,setOffset]=useState(0);
 const [dashboardResult,setDashboardResult]=useState<{key:string;data:Dashboard}|null>(null);
 const sessionKey=(user?.id||'')+':'+scopeId;
 const dashboard=dashboardResult?.key===sessionKey?dashboardResult.data:null;
 const [overviewResult,setOverviewResult]=useState<{key:string;rows:Overview[]}|null>(null);
 const [faithResult,setFaithResult]=useState<{key:string;items:FaithSuggestion[];total:number;date:string}|null>(null);
 const [faithSelected,setFaithSelected]=useState<string[]>([]);
 const [faithBusy,setFaithBusy]=useState(false);
 const faithTicket=useRef(0);
 const [overviewError,setOverviewError]=useState('');
 const [overviewBusy,setOverviewBusy]=useState(false);
 const historyTicket=useRef(0);
 const scopeKeyRef=useRef(sessionKey);
 useLayoutEffect(()=>{scopeKeyRef.current=sessionKey;return()=>{scopeKeyRef.current='';};},[sessionKey]);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 const [feedback,setFeedback]=useState<{key:string;text:string}|null>(null);
 const [confirmReminderKey,setConfirmReminderKey]=useState<string|null>(null);
 const lock=useRef(false);
 const generation=useRef(0);
 const [target,setTarget]=useState('');
 const [query,setQuery]=useState('');
 const [members,setMembers]=useState<Member[]>([]);
 const [selected,setSelected]=useState<Member[]>([]);
 const [title,setTitle]=useState('');
 const [deliverable,setDeliverable]=useState('');
 const [source,setSource]=useState('');
 const [kind,setKind]=useState<Kind>(kinds.includes(sourceKind as Kind)?sourceKind as Kind:'instruction');
 const [due,setDue]=useState('');
 const [preview,setPreview]=useState(false);
 const [task,setTask]=useState<Task|null>(null);
 const [history,setHistory]=useState<Event[]|null>(null);
 const [note,setNote]=useState('');
 const [historyError,setHistoryError]=useState('');
 const load=useCallback(async()=>{
  const ticket=++generation.current;
  setLoading(true);setError('');setDashboardResult(null);setTask(null);setHistory(null);setNote('');historyTicket.current++;
  if(!scopeId||!user?.id){setError('Open an authorized workspace first.');setLoading(false);return;}
  try{const data=await (scopeId==='mine'?rpc<Dashboard>('buklod_action_my_tasks_v1',{p_offset:offset,p_status:filter}):rpc<Dashboard>('buklod_action_dashboard_v1',{p_scope:scopeId,p_offset:offset,p_status:filter}));if(ticket===generation.current)setDashboardResult({key:sessionKey,data});}
  catch(e){if(ticket===generation.current)setError(message(e));}
  finally{if(ticket===generation.current)setLoading(false);}
 },[scopeId,user?.id,offset,filter,sessionKey]);
 useFocusEffect(useCallback(()=>{void load();return()=>{generation.current++;};},[load]));
 useEffect(()=>{faithTicket.current++;setFaithBusy(false);setFaithResult(null);setFaithSelected([]);setConfirmReminderKey(null);setTarget(scopeId);setSelected([]);setMembers([]);setPreview(false);setTitle('');setDeliverable('');setSource('');setDue('');setQuery('');},[scopeId,user?.id]);
 useEffect(()=>{
  let current=true;setMembers([]);
  if(!dashboard?.admin||!target)return;
  const timer=setTimeout(()=>{rpc<Member[]>('buklod_action_members_v1',{p_scope:target,p_query:query}).then(data=>{if(current)setMembers(data);}).catch(e=>{if(current&&scopeKeyRef.current===sessionKey)setFeedback({key:sessionKey,text:message(e)});});},300);
  return()=>{current=false;clearTimeout(timer);};
 },[target,query,dashboard?.admin,user?.id,sessionKey]);
 const mutate=async(fn:()=>Promise<void>)=>{
  if(lock.current||scopeKeyRef.current!==sessionKey)return;lock.current=true;setBusy(true);setFeedback(null);
  try{if(!await isSameSignedInAccount(user?.id||'')||scopeKeyRef.current!==sessionKey)throw new Error('Account or workspace changed. Reopen this screen.');await fn();if(scopeKeyRef.current===sessionKey)await load();}
  catch(e){if(scopeKeyRef.current===sessionKey)setFeedback({key:sessionKey,text:message(e)});}
  finally{lock.current=false;setBusy(false);}
 };
 const openTask=async(t:Task)=>{
  const ticket=++historyTicket.current;const key=sessionKey;
  setTask(t);setNote('');setHistory(null);setHistoryError('');
  try{const h=await rpc<Event[]>('buklod_action_history_v1',{p_task:t.id});if(ticket===historyTicket.current&&scopeKeyRef.current===key)setHistory(h);}
  catch(e){if(ticket===historyTicket.current&&scopeKeyRef.current===key)setHistoryError(message(e));}
 };
 // Capture the selected history request and focused dashboard at render time.
 const selectedTicket=historyTicket.current;
 const selectedPage=generation.current;
 const acknowledge=(item:Task)=>{
  const stillSelected=()=>selectedTicket===historyTicket.current&&selectedPage===generation.current;
  if(!stillSelected()||item.id!==task?.id||item.assignee_id!==user?.id||item.status!=='open')return;
  void mutate(async()=>{
   if(!stillSelected())throw new Error('Assignment changed. Reopen the task.');
   await rpc<void>('buklod_action_transition_v1',{
    p_task:item.id,p_version:item.version,p_action:'acknowledge',p_note:'',
   });
   if(scopeKeyRef.current===sessionKey)setFeedback({key:sessionKey,text:'Acknowledged: '+item.title});
  });
 };
 const transition=(action:string)=>{if(!task)return;const current=task;void mutate(()=>rpc<void>('buklod_action_transition_v1',{p_task:current.id,p_version:current.version,p_action:action,p_note:note}));};
 const assignmentSource=normalizeActionSourceRef(kind,source);
 const assign=()=>void mutate(async()=>{
  if(!assignmentSource)throw new Error('Enter a valid source. A BUKLOD Lesson reference belongs to a Faith task.');
  const result=await rpc<{created:number;existing:number}>('buklod_action_assign_v1',{p_scope:target,p_assignees:selected.map(x=>x.user_id),p_title:title,p_deliverable:deliverable,p_source_kind:kind,p_source_ref:assignmentSource,p_due_date:due});
  if(scopeKeyRef.current!==sessionKey)return;
  setFeedback({key:sessionKey,text:result.created+' assigned; '+result.existing+' already exist.'});
  setPreview(false);setSelected([]);setTitle('');setDeliverable('');setSource('');setDue('');
 });
 const exportPage=()=>void mutate(async()=>{
  const fresh=await (scopeId==='mine'?rpc<Dashboard>('buklod_action_my_tasks_v1',{p_offset:offset,p_status:filter}):rpc<Dashboard>('buklod_action_dashboard_v1',{p_scope:scopeId,p_offset:offset,p_status:filter}));
  if(!await isSameSignedInAccount(user?.id||'')||scopeKeyRef.current!==sessionKey)throw new Error('Workspace changed; reopen export.');
  await shareCsv('buklod-action-page-'+(offset/100+1)+'.csv',fresh.tasks.map(t=>({scope:csvSafe(t.scope_name),assignee:csvSafe(t.assignee_name),title:csvSafe(t.title),deliverable:csvSafe(t.deliverable),source:csvSafe(t.source_ref),deadline:t.due_date,status:actionStatusLabel(t.status),updated_at:t.updated_at})));
 });
 const reconcile=()=>void mutate(async()=>{
  const r=await rpc<{verified_completed:number;for_review:number;unknown_or_conflict:number}>('buklod_action_reconcile_v1',{p_scope:scopeId==='mine'?null:scopeId});
  if(scopeKeyRef.current===sessionKey)setFeedback({key:sessionKey,text:r.verified_completed+' verified, '+r.for_review+' awaiting review, '+r.unknown_or_conflict+' unknown/conflict.'});
 });
 const loadFaith=()=>void runFaith();
 const runFaith=async()=>{
  if(!dashboard?.admin||busy||faithBusy)return;
  const key=sessionKey,ticket=++faithTicket.current;setFaithBusy(true);setFaithResult(null);setFaithSelected([]);
  try{
   const r=await rpc<{items:FaithSuggestion[];total:number;date:string}>('buklod_action_faith_suggestions_v1',{p_scope:scopeId});
   if(scopeKeyRef.current===key&&ticket===faithTicket.current)setFaithResult({key,...r});
  }catch(e){if(scopeKeyRef.current===key&&ticket===faithTicket.current)setFeedback({key,text:message(e)});}
  finally{if(scopeKeyRef.current===key&&ticket===faithTicket.current)setFaithBusy(false);}
 };
 const approveFaith=()=>void mutate(async()=>{
  if(faithResult?.key!==sessionKey||!dashboard?.admin)return;
  const items=faithResult.items.filter(i=>faithSelected.includes(faithKey(i)));
  if(!items.length)return;
  const r=await rpc<{created:number;skipped_due_to_latest_status:number}>('buklod_action_approve_faith_v1',{p_scope:scopeId,p_items:items});
  if(scopeKeyRef.current!==sessionKey)return;
  setFaithResult(null);setFaithSelected([]);
  setFeedback({key:sessionKey,text:r.created+' assigned; '+r.skipped_due_to_latest_status+' skipped after recheck.'});
 });
 const loadOverview=async()=>{const key=sessionKey;setOverviewBusy(true);setOverviewError('');setOverviewResult(null);try{const fmt=(d:Date)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d).filter(p=>['year','month','day'].includes(p.type)).sort((a,b)=>['year','month','day'].indexOf(a.type)-['year','month','day'].indexOf(b.type)).map(p=>p.value).join('-');const today=new Date();const from=new Date(today.getTime()-29*86400000);const rows=await rpc<Overview[]>('buklod_action_report_overview_v1',{p_scope:scopeId,p_from:fmt(from),p_to:fmt(today)});if(scopeKeyRef.current===key)setOverviewResult({key,rows});}catch(e){if(scopeKeyRef.current===key)setOverviewError(message(e));}finally{setOverviewBusy(false);}};
 const sendOverdue=()=>{
  if(confirmReminderKey!==sessionKey||!dashboard?.admin)return;
  setConfirmReminderKey(null);
  void mutate(async()=>{
   const result=await rpc<{queued:number;failed?:number;more_pending?:boolean}>('buklod_action_send_overdue_v1',{p_scope:scopeId});
   const feedback=result.queued+' private notifications queued.'
    +(result.failed?' '+result.failed+' could not be queued; retry the eligible reminders.':'')
    +(result.more_pending?' More members remain; run another batch after checking the result.':'');
   if(scopeKeyRef.current===sessionKey)setFeedback({key:sessionKey,text:feedback});
  });
 };
 const setReminder=(t:Task)=>void mutate(()=>rpc<void>('buklod_action_reminder_setting_v1',{p_task:t.id,p_version:t.version,p_enabled:!t.reminder_enabled}));
 const personalReminder=(t:Task,mode:'mute'|'resume'|'pause_7_days')=>void mutate(()=>rpc<void>('buklod_action_personal_reminder_v1',{p_task:t.id,p_version:t.version,p_mode:mode}));
 const summary=(r:Record<string,unknown>,keys:string[])=>r.status==='available'?keys.map(k=>k.replace(/_/g,' ')+': '+String(r[k]??'unknown')).join(' · '):String(r.status??'unavailable');
 return <ScrollView style={shared.screen} contentContainerStyle={[shared.content,safeInsets]} keyboardShouldPersistTaps="handled">
  <Action label="Back" onPress={()=>router.back()}/>
  <Text style={shared.h1}>Utos sa BUKLOD · Action Tracker</Text>
  <Text style={shared.muted}>Private assignments, accomplishment review and workspace oversight.</Text>
  {feedback?.key===sessionKey?<Text accessibilityLiveRegion="polite" style={shared.body}>{feedback.text}</Text>:null}
  {loading?<ActivityIndicator/>:null}
  {!!error?<Card><Text style={shared.body}>{error}</Text><Action label="Retry" onPress={()=>void load()}/></Card>:null}
  {COORDINATOR_RELEASE_ENABLED&&scopeId==='mine'&&user?.id?<CoordinatorPersonalActions key={user.id+':'+filter} owner={user.id} filter={filter}/>:null}
  {dashboard?<><SectionTitle>{dashboard.admin?'WORKSPACE REPORTS':'MGA DAPAT KONG TAPUSIN'}</SectionTitle>
   {dashboard.scopes.map(s=><Card key={s.id}><Text style={shared.h2}>{s.name}</Text><Text style={shared.muted}>{s.type==='ORGANIZATION'&&s.parent_scope_id?'Sub-organization':s.type} · Open {s.open} · Overdue {s.overdue} · Review {s.review} · Completed {s.completed}</Text>
   {dashboard.admin?<View><Action label="Faith Monitoring report" onPress={()=>router.push({pathname:'/scope/faith-monitoring/report' as any,params:{scopeId:s.id}})}/><Action label="Attendance report" onPress={()=>router.push({pathname:'/scope/attendance/report' as any,params:{scopeId:s.id}})}/><Action label="BUKLOD Report" onPress={()=>router.push({pathname:'/reports' as any,params:{scopeId:s.id}})}/><Action label="Assign in this workspace" onPress={()=>{setTarget(s.id);setSelected([]);setPreview(false);}}/></View>:null}</Card>)}
   {dashboard.admin?<Card><Text style={shared.h2}>Consolidated monitoring</Text><Action label="Upload MOM / AI instruction preview" onPress={()=>router.push({pathname:'/scope/action-intake' as any,params:{scopeId}})}/><Action label="Meeting memory and pending actions" onPress={()=>router.push({pathname:'/scope/action-memory' as any,params:{scopeId}})}/><Text style={shared.muted}>All authorized descendant workspaces. Attendance and report deadlines: last 30 days. Faith: current day. Unavailable data is never treated as zero.</Text><Action label={overviewBusy?'Loading reports…':'Load consolidated reports'} disabled={overviewBusy||busy} onPress={()=>void loadOverview()}/><Action label="Bulk remind eligible overdue tasks" disabled={busy} onPress={()=>setConfirmReminderKey(sessionKey)}/>
    {confirmReminderKey===sessionKey?<View>
     <Text style={shared.body}>Send one private reminder today to eligible members with overdue manual tasks or exact published Faith activities still missing? Paused, muted, checking and verified tasks are excluded.</Text>
     <Action label="Cancel reminders" disabled={busy} onPress={()=>setConfirmReminderKey(null)}/>
     <Action label="Confirm and send reminders" disabled={busy} onPress={sendOverdue}/>
    </View>:null}{!!overviewError?<Text style={shared.muted}>{overviewError}</Text>:null}{overviewResult?.key===sessionKey?overviewResult.rows.map(r=><View key={r.scope_id} style={{marginVertical:8}}><Text style={shared.h2}>{r.scope_name}</Text><Text style={shared.body}>Faith: {summary(r.faith,['active_members','reading_approved','devotion_approved'])}</Text><Text style={shared.body}>Attendance: {summary(r.attendance,['events','present','late','absent_recorded','excused','conflicts','verified','cluster_self_checkins'])}</Text><Text style={shared.body}>Reports: {summary(r.report,['assigned','submitted','overdue','open_report_actions'])}</Text></View>):null}</Card>:null}
   {dashboard.admin?<Card><Text style={shared.h2}>Direct instruction · Manual assignment</Text><Text style={shared.muted}>Workspace: {dashboard.scopes.find(s=>s.id===target)?.name||'Select workspace'} · {selected.length} selected</Text>
    {!preview?<><TextInput placeholderTextColor={theme.textMuted} style={inputStyle} value={query} onChangeText={setQuery} placeholder="Search active members"/>{members.map(m=><Action key={m.user_id} label={(selected.some(x=>x.user_id===m.user_id)?'✓ ':'')+m.full_name} onPress={()=>setSelected(old=>old.some(x=>x.user_id===m.user_id)?old.filter(x=>x.user_id!==m.user_id):old.length<50?[...old,m]:old)}/>)}
    <TextInput placeholderTextColor={theme.textMuted} style={inputStyle} value={title} onChangeText={setTitle} maxLength={160} placeholder="Task title"/>
    <TextInput placeholderTextColor={theme.textMuted} style={inputStyle} multiline value={deliverable} onChangeText={setDeliverable} maxLength={4000} placeholder="Exact deliverable or instruction"/>
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:4}}>{kinds.map(k=><Action key={k} label={(k===kind?'✓ ':'')+k} onPress={()=>setKind(k)}/>)}</View>
    <TextInput placeholderTextColor={theme.textMuted} style={inputStyle} value={source} onChangeText={setSource} maxLength={240} placeholder={kind==='faith'?'Source or BUKLOD Lesson reference':'Source / meeting date / page or section'}/>
    {kind==='faith'?<Text style={shared.muted}>For a Lesson task, copy the reference shown in the BUKLOD Lesson. Its evidence is checked separately.</Text>:null}
    <TextInput placeholderTextColor={theme.textMuted} style={inputStyle} value={due} onChangeText={setDue} placeholder="Deadline YYYY-MM-DD (Manila)"/>
    <Action label="Review assignment" disabled={!selected.length||!title.trim()||!deliverable.trim()||!assignmentSource||!/^\d{4}-\d{2}-\d{2}$/.test(due)} onPress={()=>setPreview(true)}/></>:<>
    <Text style={shared.h2}>{title}</Text><Text style={shared.body}>{deliverable}</Text><Text style={shared.muted}>{kind} · {assignmentSource} · {due}</Text>
    <Text style={shared.body}>{selected.map(x=>x.full_name).join(', ')}</Text>
    <Action label="Edit preview" disabled={busy} onPress={()=>setPreview(false)}/><Action label="Approve and assign" disabled={busy} onPress={assign}/></>}
   </Card>:null}
   <Action label="Recheck exact verified Faith / Attendance / Report evidence" disabled={busy} onPress={reconcile}/>
   {dashboard.admin?<Card><Text style={shared.h2}>Faith Monitoring · reviewed follow-up</Text><Text style={shared.muted}>Only today's published activities with no recorded submission. Existing checking/revision records are not classified as missing. Review the suggested member and workspace before approving. Approved missing activities use daily rechecks; each member can mute or pause reminders.</Text><Action label="Load today's missing submission suggestions" disabled={busy||faithBusy} onPress={loadFaith}/>{faithResult?.key===sessionKey?<><Text style={shared.muted}>{faithResult.date} · {faithResult.total} eligible; first 100 shown</Text><Action label="Select unambiguous shown" onPress={()=>setFaithSelected(faithResult.items.filter(i=>i.scope_matches===1).map(faithKey))}/>{faithResult.items.map(i=><Action key={faithKey(i)} label={(faithSelected.includes(faithKey(i))?'✓ ':'')+i.member_name+' · '+i.scope_name+' · '+i.metric+(i.scope_matches>1?' · choose workspace':'')} onPress={()=>setFaithSelected(old=>old.includes(faithKey(i))?old.filter(x=>x!==faithKey(i)):[...old.filter(x=>!x.startsWith(faithPrefix(i))),faithKey(i)])}/>)}<Action label="Approve selected follow-up tasks" disabled={busy||!faithSelected.length} onPress={approveFaith}/></>:null}</Card>:null}
   <SectionTitle>TASKS · {dashboard.total}</SectionTitle>
   <View style={{flexDirection:'row',flexWrap:'wrap',gap:4}}>{filters.map(f=><Action key={f} label={(f===filter?'✓ ':'')+f} disabled={busy} onPress={()=>{setOffset(0);setFilter(f);}}/>)}</View>
   {dashboard.tasks.map(t=><Card key={t.id}><Text style={shared.h2}>{t.title}</Text><Text style={shared.muted}>{t.scope_name} · {t.assignee_name} · {actionStatusLabel(t.status)} · {t.due_date}</Text><Text style={shared.body}>{t.deliverable}</Text><Text style={shared.muted}>{t.source_kind}: {t.source_ref}</Text><Action label="Open task and history" onPress={()=>void openTask(t)}/>
   {scopeId==='mine' && t.lesson_evidence ? <Text style={shared.muted}>{personalLessonEvidenceLabel(user?.id,t)}</Text> : null}
   {task?.id===t.id?<><TextInput placeholderTextColor={theme.textMuted} style={inputStyle} multiline maxLength={4000} value={note} onChangeText={setNote} placeholder="Accomplishment, obstacle or reviewer feedback"/>
   {t.assignee_id===user?.id&&['open','acknowledged','blocked','revision'].includes(t.status)?<>
    {t.status==='open'?<Action label="Acknowledge this assignment" disabled={busy} onPress={()=>acknowledge(t)}/>:null}
    <Action label="May hadlang" disabled={busy||!note.trim()} onPress={()=>transition('block')}/><Action label="Submit accomplishment" disabled={busy||!note.trim()} onPress={()=>transition('submit')}/>
   </>:null}
   {dashboard.admin&&t.assignee_id!==user?.id&&t.status==='review'?<><Action label="Verify accomplishment" disabled={busy} onPress={()=>transition('verify')}/><Action label="Request revision" disabled={busy||!note.trim()} onPress={()=>transition('revise')}/></>:null}
   {dashboard.admin&&(['instruction','meeting'].includes(t.source_kind)||(t.source_kind==='faith'&&(t.source_ref.startsWith('faith-reading:')||t.source_ref.startsWith('faith-devotion:'))))&&!['completed','closed'].includes(t.status)?<Action label={t.reminder_enabled?'Disable daily reminders':'Enable daily reminder preference'} disabled={busy} onPress={()=>setReminder(t)}/>:null}
   {t.assignee_id===user?.id&&!['completed','closed'].includes(t.status)?<View><Text style={shared.muted}>{t.reminder_muted?'Reminders muted':t.reminder_pause_until?'Paused through '+t.reminder_pause_until:'Reminders not muted'}</Text><Action label="Pause reminders for 7 days" disabled={busy} onPress={()=>personalReminder(t,'pause_7_days')}/><Action label="Mute reminders" disabled={busy} onPress={()=>personalReminder(t,'mute')}/><Action label="Resume reminders" disabled={busy} onPress={()=>personalReminder(t,'resume')}/></View>:null}
   {dashboard.admin&&!['completed','closed'].includes(t.status)?<Action label="Close with recorded reason" disabled={busy||!note.trim()} onPress={()=>transition('close')}/>:null}
   {!!historyError?<Text style={shared.muted}>{historyError}</Text>:null}
   <Text style={shared.muted}>{acknowledgmentLabel(t.assignee_id,history,!!historyError)}</Text>
   {history?.map(e=><Text key={e.version} style={shared.muted}>{e.action} · {new Date(e.created_at).toLocaleString()} {e.note}</Text>)}</>:null}</Card>)}
   {!dashboard.tasks.length?<Text style={shared.muted}>No matching tasks.</Text>:null}
   <Action label="Previous page" disabled={!offset||busy} onPress={()=>setOffset(Math.max(0,offset-100))}/><Action label="Next page" disabled={offset+100>=dashboard.total||busy} onPress={()=>setOffset(offset+100)}/>
   <Action label="Export current page CSV" disabled={busy||!dashboard.tasks.length} onPress={exportPage}/>
  </>:null}
 </ScrollView>;
}
