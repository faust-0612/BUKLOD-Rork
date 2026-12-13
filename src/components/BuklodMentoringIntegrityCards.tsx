import React,{useCallback,useRef,useState} from 'react';
import {ActivityIndicator,Pressable,Text,TextInput,View} from 'react-native';
import {useFocusEffect} from 'expo-router';
import {Card,useThemedShared} from '@/components/UI';
import {supabase} from '@/lib/supabase';
import {useBuklodTheme} from '@/providers/BuklodThemeProvider';
import {useAuth} from '@/providers/AuthProvider';
type Case={id:string;session_id:string;subject_name?:string;mentor_name?:string;state:string;finding:string|null;evidence_note:string;decision_note:string|null;opened_at:string;notice_sent_at?:string|null;response_due_at:string|null;responded_at:string|null;response_note:string|null;suspension_until:string|null;requires_requalification:boolean;requalified_at:string|null;appealed_at:string|null;appeal_note?:string|null;appeal_result:string|null;appeal_review_note:string|null};
type Participant={id:string;name:string;role:string};
type Session={id:string;mentor_name:string;lesson_title:string;started_at:string;state:string;participants:Participant[]};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const pretty=(s?:string|null)=>(s||'').replaceAll('_',' ');
const fmt=(s?:string|null)=>s?new Date(s).toLocaleString():'';
const findings=[['dismissed','Dismiss — no violation'],['warning','Warning / correction'],['invalid_evidence','Invalid evidence — cancel reward'],['cheating','Confirmed cheating'],['collusion','Confirmed collusion'],['systematic_fraud','Systematic fraud — revoke privileges']] as const;
function Action({label,onPress,disabled=false}:{label:string;onPress:()=>void;disabled?:boolean}){const {theme}=useBuklodTheme();return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={{padding:10,minHeight:44,justifyContent:'center',borderRadius:9,backgroundColor:theme.buttonPrimary,opacity:disabled?0.5:1}}><Text style={{color:theme.onAccent,fontWeight:'700'}}>{label}</Text></Pressable>;}
function Field({value,onChange,placeholder,busy,max=500,multiline=true}:{value:string;onChange:(v:string)=>void;placeholder:string;busy:boolean;max?:number;multiline?:boolean}){const {theme}=useBuklodTheme();return <TextInput value={value} onChangeText={onChange} editable={!busy} placeholder={placeholder} placeholderTextColor={theme.textMuted} multiline={multiline} maxLength={max} style={{color:theme.textPrimary,backgroundColor:theme.surface,borderColor:theme.border,borderWidth:1,borderRadius:8,padding:10,minHeight:44}}/>;}
async function rpc(name:string,args:Record<string,unknown>={}){const {data,error}=await (supabase as any).rpc(name,args);if(error)throw Error(error.message||'Request unavailable');return data;}
function useRequest(){const seq=useRef(0),locked=useRef(false),active=useRef(false);const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const run=useCallback(async(fn:(valid:()=>boolean)=>Promise<void>)=>{if(locked.current||!active.current)return;locked.current=true;const n=++seq.current;setBusy(true);setError('');setNotice('');const valid=()=>active.current&&n===seq.current;try{const {data:{user}}=await supabase.auth.getUser();if(!user||!valid())return;await fn(valid);}catch(e){if(valid())setError(e instanceof Error?e.message:'Request unavailable');}finally{locked.current=false;if(active.current)setBusy(false);}},[]);
 useFocusEffect(useCallback(()=>{active.current=true;return()=>{active.current=false;seq.current++;};},[]));return {run,busy,error,notice,setNotice};}
function CaseDetails({c}:{c:Case}){const shared=useThemedShared();return <View style={{gap:4}}><Text style={shared.h2}>{pretty(c.state)}{c.finding?' · '+pretty(c.finding):''}</Text><Text style={shared.muted}>Opened {fmt(c.opened_at)}</Text><Text style={shared.body}>{c.evidence_note}</Text>{c.response_note&&<Text style={shared.body}>Participant statement: {c.response_note}</Text>}{c.decision_note&&<Text style={shared.body}>Decision: {c.decision_note}</Text>}{c.suspension_until&&<Text style={shared.muted}>Suspension until {fmt(c.suspension_until)}</Text>}{c.requires_requalification&&<Text style={shared.muted}>{c.requalified_at?'Requalification recorded':'Requalification required after suspension'}</Text>}{c.state==='review'&&<Text style={shared.muted}>{c.response_due_at?'Response opportunity until '+fmt(c.response_due_at):'Private notice pending; serious decision held until response or notice period.'}</Text>}{c.appealed_at&&<Text style={shared.body}>Appeal: {pretty(c.appeal_result)||'pending'}{c.appeal_review_note?' · '+c.appeal_review_note:''}</Text>}</View>;}
function MemberIntegrity({focusId}:{focusId?:string}){const shared=useThemedShared(),{theme}=useBuklodTheme();const [rows,setRows]=useState<Case[]>([]),[suspended,setSuspended]=useState(false),[strikes,setStrikes]=useState(0),[selected,setSelected]=useState(''),[note,setNote]=useState('');const {run,busy,error,notice,setNotice}=useRequest();
 const load=useCallback(async(valid:()=>boolean)=>{const data=await rpc('buklod_my_mentoring_integrity_details_v2',{p_case:focusId&&uuid.test(focusId)?focusId:null});if(!valid())return;if(!Array.isArray(data?.cases))throw Error('Integrity status unavailable');setRows(data.cases);setSuspended(data.reward_suspended===true);setStrikes(Number(data.confirmed_strikes||0));if(focusId&&data.cases.some((c:Case)=>c.id===focusId))setSelected(focusId);},[focusId]);
 useFocusEffect(useCallback(()=>{void run(load);},[run,load]));
 const c=rows.find(r=>r.id===selected);
 const submit=(appeal:boolean)=>void run(async valid=>{if(!c||note.trim().length<10)return;const result=await rpc(appeal?'buklod_appeal_mentoring_integrity_v1':'buklod_respond_mentoring_integrity_v1',{p_case:c.id,p_note:note.trim()});if(!valid())return;if(result!==true)throw Error('Case changed or statement already recorded. Refresh.');setNote('');await load(valid);if(valid())setNotice(appeal?'Appeal recorded.':'Statement recorded.');});
 if(!rows.length&&!error&&!suspended)return null;
 return <Card><View style={{gap:8}}><Text style={shared.h2}>Mentoring integrity & appeals</Text><Text style={shared.muted}>Private case review. A report is not a confirmed violation. Your unrelated rewards are not automatically deducted.</Text><Text style={shared.body}>Confirmed violations: {strikes}{suspended?' · Mentoring rewards suspended':''}</Text><Action label="Refresh my cases" disabled={busy} onPress={()=>void run(load)}/>{error&&<Text accessibilityRole="alert" style={{color:theme.danger}}>{error}</Text>}{notice&&<Text style={shared.body}>{notice}</Text>}{rows.map(r=><Pressable key={r.id} disabled={busy} onPress={()=>{setSelected(r.id);setNote('');}} accessibilityRole="button" style={{padding:8,borderWidth:1,borderColor:theme.border,borderRadius:8}}><Text style={shared.body}>{pretty(r.state)} · {fmt(r.opened_at)}{r.finding?' · '+pretty(r.finding):''}</Text></Pressable>)}{c&&<View style={{gap:8}}><CaseDetails c={c}/>{((c.state==='review'&&!c.responded_at)||(c.state==='confirmed'&&!c.appealed_at))&&<><Field busy={busy} max={1000} value={note} onChange={setNote} placeholder={c.state==='review'?'Explain your side (10+ characters)':'Explain your appeal (10+ characters)'}/><Action label={c.state==='review'?'Submit statement':'Submit appeal'} disabled={busy||note.trim().length<10} onPress={()=>submit(c.state==='confirmed')}/></>}</View>}{busy&&<ActivityIndicator color={theme.accent}/>}</View></Card>;
}
export function BuklodMentoringIntegrityMemberCard({focusId}:{focusId?:string}){const {user}=useAuth();return user?.id?<MemberIntegrity key={user.id} focusId={focusId}/>:null;}
type CaseAward = {award_id:string;bp:number;qmp:number;status:'QUEUED'|'FINANCE_REVIEW_PENDING'|'REVERSED'};
function CaseRewardCorrection({caseId}:{caseId:string}) {
  const shared=useThemedShared(),{theme}=useBuklodTheme();
  const {run,busy,error,notice,setNotice}=useRequest();
  const [awards,setAwards]=useState<CaseAward[]>([]),[enabled,setEnabled]=useState(false);
  const [loaded,setLoaded]=useState(false),[selected,setSelected]=useState<string|null>(null);
  const load=async(valid:()=>boolean)=>{
    const data=await rpc('buklod_admin_mentoring_case_awards_v1',{p_case:caseId});
    if (!valid()) return;
    if (!Array.isArray(data?.awards)) throw Error('Linked awards could not load.');
    setAwards(data.awards);setEnabled(data.operator_enabled===true);setLoaded(true);setSelected(null);
  };
  const apply=(a:CaseAward)=>void run(async valid=>{
    if (!enabled||selected!==a.award_id||a.status!=='QUEUED'||!uuid.test(a.award_id)) return;
    const result=await rpc('buklod_admin_apply_mentoring_case_award_v1',{p_case:caseId,p_award:a.award_id,p_confirmed:true});
    if (!valid()) return;
    const message=result==='REVERSED'||result==='ALREADY_REVERSED' ? 'Correction recorded for this award.'
      : ['CLOSED_PERIOD_REVIEW','SPENT_BP_REVIEW','FINANCE_REVIEW_PENDING'].includes(result) ? 'Sent to finance review without a balance adjustment.'
      : result==='DISABLED' ? 'Corrections are not enabled.'
      : 'No adjustment was made. Review the linked award and case.';
    setNotice(message);
    await load(valid);
  });
  return <View style={{gap:8}}>
    <Text style={shared.h2}>Linked award corrections</Text>
    <Action label="Load linked Mentoring awards" disabled={busy} onPress={()=>void run(load)}/>
    {loaded&&!enabled&&<Text style={shared.muted}>Corrections are not enabled.</Text>}
    {loaded&&!awards.length&&<Text style={shared.muted}>No eligible awards are linked to this upheld case.</Text>}
    {!!error&&<Text accessibilityRole="alert" style={{color:theme.danger}}>{error}</Text>}
    {!!notice&&<Text style={shared.body}>{notice}</Text>}
    {awards.map(a=><View key={a.award_id} style={{gap:6,padding:8,borderWidth:1,borderColor:theme.border,borderRadius:8}}>
      <Text style={shared.body}>{a.bp} BP · {a.qmp} QMP · {pretty(a.status)}</Text>
      {enabled&&a.status==='QUEUED'&&(selected===a.award_id
        ? <><Text style={shared.muted}>Confirm this award only. If eligible, its BP and QMP will be corrected. Spent BP or a closed payout will go to finance review without a deduction.</Text>
        <Action label="Confirm single-award correction" disabled={busy} onPress={()=>apply(a)}/>
        <Action label="Cancel correction" disabled={busy} onPress={()=>setSelected(null)}/></>
        : <Action label="Review correction" disabled={busy} onPress={()=>setSelected(a.award_id)}/>)}
    </View>)}
  </View>;
}
function AdminIntegrity(){const shared=useThemedShared(),{theme}=useBuklodTheme();const {run,busy,error,notice,setNotice}=useRequest();const [rows,setRows]=useState<Case[]>([]),[sessions,setSessions]=useState<Session[]>([]),[search,setSearch]=useState(''),[selected,setSelected]=useState(''),[sessionId,setSessionId]=useState(''),[subject,setSubject]=useState(''),[evidence,setEvidence]=useState(''),[reason,setReason]=useState(''),[finding,setFinding]=useState<string>('');const c=rows.find(r=>r.id===selected),s=sessions.find(r=>r.id===sessionId);
 const load=async(valid:()=>boolean,term=search)=>{const data=await rpc('buklod_admin_mentoring_integrity_dashboard_v1',{p_search:term.trim()||null,p_limit:30});if(!valid())return;if(!Array.isArray(data?.cases)||!Array.isArray(data?.sessions))throw Error('Review queue unavailable');setRows(data.cases);setSessions(data.sessions);};
 const open=()=>void run(async valid=>{if(!s||!subject||evidence.trim().length<10)return;const id=await rpc('buklod_admin_open_mentoring_integrity_v1',{p_session:s.id,p_subject:subject,p_evidence_note:evidence.trim()});if(!valid())return;if(typeof id!=='string'||!uuid.test(id))throw Error('Case not confirmed');setEvidence('');setSearch(id);setSelected(id);setSessionId('');setSubject('');await load(valid,id);if(valid())setNotice('Private review opened; notification queued when available.');});
 const decide=(action:'finding'|'uphold'|'overturn'|'requalify')=>void run(async valid=>{if(!c||reason.trim().length<10)return;const args={p_case:c.id,p_note:reason.trim()};const result=action==='finding'?await rpc('buklod_admin_decide_mentoring_integrity_v1',{...args,p_finding:finding}):action==='requalify'?await rpc('buklod_admin_requalify_mentoring_integrity_v1',args):await rpc('buklod_admin_resolve_mentoring_integrity_appeal_v1',{...args,p_overturn:action==='overturn'});if(!valid())return;if(action==='finding'?!result?.state:result!==true)throw Error('Action not confirmed; refresh the case.');setReason('');setFinding('');await load(valid);if(valid())setNotice('Audited decision recorded.');});
 const choice=(label:string,checked:boolean,onPress:()=>void)=><Pressable key={label} accessibilityRole="radio" accessibilityState={{checked}} disabled={busy} onPress={onPress} style={{padding:8,borderWidth:1,borderColor:checked?theme.accent:theme.border,borderRadius:8}}><Text style={shared.body}>{checked?'✓ ':''}{label}</Text></Pressable>;
 return <Card><View style={{gap:8}}><Text style={shared.h2}>Mentoring integrity reviews</Text><Text style={shared.muted}>Review session-specific evidence before making a finding. For collusion, open a separate evidence-backed case for each confirmed participant. No automatic penalty from an AI flag.</Text><Field value={search} onChange={setSearch} busy={busy} max={100} multiline={false} placeholder="Mentor / participant name, session or case ID"/><Action label="Load review queue & sessions" disabled={busy||search.trim().length===1} onPress={()=>void run(v=>load(v))}/>{error&&<Text accessibilityRole="alert" style={{color:theme.danger}}>{error}</Text>}{notice&&<Text style={shared.body}>{notice}</Text>}<Text style={shared.h2}>Cases</Text>{rows.map(r=>choice((r.subject_name||'Member')+' · '+pretty(r.state)+' · '+fmt(r.opened_at),selected===r.id,()=>{setSelected(r.id);setReason('');setFinding('');}))}{c&&<View style={{gap:8}}><CaseDetails c={c}/>{c.state==='confirmed'&&c.appeal_result==='upheld'&&<CaseRewardCorrection key={c.id} caseId={c.id}/>}{c.appeal_note&&<Text style={shared.body}>Appeal statement: {c.appeal_note}</Text>}{c.state==='review'&&findings.map(([v,label])=>choice(label,finding===v,()=>setFinding(v)))}<Field busy={busy} value={reason} onChange={setReason} placeholder="Documented decision reason (10+ characters)"/>{c.state==='review'&&<Action label="Record selected finding" disabled={busy||!finding||reason.trim().length<10} onPress={()=>decide('finding')}/>}
 {c.state==='confirmed'&&c.appealed_at&&!c.appeal_result&&<><Action label="Uphold after appeal review" disabled={busy||reason.trim().length<10} onPress={()=>decide('uphold')}/><Action label="Overturn confirmed finding" disabled={busy||reason.trim().length<10} onPress={()=>decide('overturn')}/></>}{c.state==='confirmed'&&c.requires_requalification&&!c.requalified_at&&<Action label="Record verified requalification" disabled={busy||reason.trim().length<10||!c.suspension_until||Date.parse(c.suspension_until)>Date.now()} onPress={()=>decide('requalify')}/>}</View>}<Text style={shared.h2}>Open a new review</Text>{sessions.map(r=>choice(r.mentor_name+' · '+r.lesson_title+' · '+fmt(r.started_at),sessionId===r.id,()=>{setSessionId(r.id);setSubject('');setEvidence('');}))}{s&&<><Text style={shared.muted}>Choose the specific participant under review</Text>{s.participants.map(r=>choice(r.name+' · '+r.role,subject===r.id,()=>setSubject(r.id)))}<Field value={evidence} onChange={setEvidence} busy={busy} placeholder="Specific evidence or discrepancy (10+ characters)"/><Action label="Open private evidence review" disabled={busy||!subject||evidence.trim().length<10} onPress={open}/></>}{busy&&<ActivityIndicator color={theme.accent}/>}</View></Card>;
}
type FinanceHold = {
  entry_id: string;
  case_id: string;
  reason: 'CLOSED_PERIOD_REVIEW' | 'SPENT_BP_REVIEW';
  queued_at: string;
  period_key: string;
  period_status: string;
  case_state: string;
  bp: number;
  qmp: number;
};

function FinanceHolds() {
  const shared = useThemedShared();
  const {theme} = useBuklodTheme();
  const {run,busy,error} = useRequest();
  const [rows,setRows] = useState<FinanceHold[]>([]);
  const [nextCursor,setNextCursor] = useState<string|null>(null);
  const [loaded,setLoaded] = useState(false);

  const load = (after: string | null) => void run(async valid => {
    const data = await rpc('buklod_admin_mentoring_finance_holds_v1',{p_after:after,p_limit:20})
      .catch(() => { throw Error('Finance review could not load. Refresh and try again.'); });
    if (!valid()) return;
    if (!Array.isArray(data?.holds)) throw Error('Finance review unavailable.');
    setRows(data.holds);
    setNextCursor(typeof data.next_cursor === 'string' && uuid.test(data.next_cursor) ? data.next_cursor : null);
    setLoaded(true);
  });

  // Do not retain a page of private finance data after leaving the admin screen.
  useFocusEffect(useCallback(() => () => {
    setRows([]);
    setNextCursor(null);
    setLoaded(false);
  }, []));

  return <Card><View style={{gap:8}}>
    <Text style={shared.h2}>Mentoring finance review</Text>
    <Text style={shared.muted}>A finance hold preserves the original awards and payout. This screen cannot change balances.</Text>
    <Action label="Load recent finance holds" disabled={busy} onPress={() => load(null)}/>
    {!!error && <Text accessibilityRole="alert" style={{color:theme.danger}}>{error}</Text>}
    {loaded && !rows.length && !error && <Text style={shared.muted}>No finance holds on this page.</Text>}
    {rows.map(row => <View key={row.entry_id} style={{gap:4,padding:10,borderWidth:1,borderColor:theme.border,borderRadius:8}}>
      <Text style={shared.body}>{row.reason === 'SPENT_BP_REVIEW' ? 'Available BP below the original award' : 'Payout period closed'}</Text>
      <Text style={shared.muted}>{row.bp} BP · {row.qmp} QMP · {row.period_key} ({pretty(row.period_status)})</Text>
      <Text style={shared.muted}>Case {pretty(row.case_state)} · Queued {fmt(row.queued_at)}</Text>
      <Text selectable style={shared.body}>Case ID: {row.case_id}</Text>
    </View>)}
    {nextCursor && <Action label="Older finance holds" disabled={busy} onPress={() => load(nextCursor)}/>}
    {busy && <ActivityIndicator color={theme.accent}/>}
  </View></Card>;
}

type ShareAward={source_key:string;award_id:string;source_kind:'daily_bible'|'devotional'|'abc_growth_lesson';bp:number;qmp:number;status:string};
const shareLabels={daily_bible:'Daily Reading',devotional:'Word',abc_growth_lesson:'ABAKA'} as const;
function ShareReversalReview({ownerId}:{ownerId:string}){
 const shared=useThemedShared(),{theme}=useBuklodTheme();
 const {run,busy,error,notice,setNotice}=useRequest();
 const [rows,setRows]=useState<ShareAward[]>([]),[next,setNext]=useState<string|null>(null),[current,setCurrent]=useState<string|null>(null);
 const [enabled,setEnabled]=useState(false),[loaded,setLoaded]=useState(false),[selected,setSelected]=useState<string|null>(null),[note,setNote]=useState('');
 const reset=useCallback(()=>{setRows([]);setNext(null);setCurrent(null);setEnabled(false);setLoaded(false);setSelected(null);setNote('');},[]);
 useFocusEffect(useCallback(()=>()=>reset(),[reset]));
 const checkOwner=async(valid:()=>boolean)=>{
  const {data,error}=await supabase.auth.getUser();
  if(error||!valid()||data.user?.id!==ownerId)throw Error('Review session changed. Reload this screen.');
 };
 const load=async(valid:()=>boolean,after:string|null)=>{
  await checkOwner(valid);if(!valid())return;
  const data=await rpc('buklod_admin_mentoring_share_reversal_page_v1',{p_after:after,p_limit:20}).catch(()=>{throw Error('Share review is unavailable. Refresh after backend activation.');});
  if(!valid())return;
  if(!Array.isArray(data?.awards)||data.awards.length>20)throw Error('Share review unavailable.');
  const safe=data.awards.filter((a:ShareAward)=>a&&uuid.test(a.award_id)&&typeof a.source_key==='string'&&Object.prototype.hasOwnProperty.call(shareLabels,a.source_kind)&&Number.isSafeInteger(a.bp)&&a.bp>0&&Number.isSafeInteger(a.qmp)&&a.qmp>0);
  setRows(safe);setEnabled(data.operator_enabled===true);setLoaded(true);setCurrent(after);
  setNext(typeof data.next_cursor==='string'&&data.next_cursor!==after?data.next_cursor:null);setSelected(null);setNote('');
 };
 const apply=(a:ShareAward)=>void run(async valid=>{
  if(!enabled||selected!==a.award_id||a.status!=='INVALID'||note.trim().length<10||!uuid.test(a.award_id))return;
  await checkOwner(valid);if(!valid())return;
  const result=await rpc('buklod_admin_apply_mentoring_share_reversal_v1',{p_award:a.award_id,p_note:note.trim(),p_confirmed:true}).catch(()=>{throw Error('Correction could not be confirmed. Reload the review before retrying.');});
  if(!valid())return;
  const message=result==='REVERSED'||result==='ALREADY_REVERSED'?'Correction recorded for the mentor share only.':['CLOSED_PERIOD_REVIEW','SPENT_BP_REVIEW','FINANCE_REVIEW_PENDING'].includes(result)?'Preserved original award; routed to finance review without deduction.':'No adjustment confirmed. Review the current source status.';
  await load(valid,current);if(valid())setNotice(message);
 });
 return <Card><View style={{gap:8}}>
  <Text style={shared.h2}>Mentor activity-share review</Text>
  <Text style={shared.muted}>Review credited Daily Reading, Word and ABAKA shares. Only a confirmed invalid source can be corrected; the learner's original reward is not adjusted here.</Text>
  <Action label="Load share review" disabled={busy} onPress={()=>void run(v=>load(v,null))}/>
  {loaded&&!enabled&&<Text style={shared.muted}>Share corrections are not enabled.</Text>}
  {loaded&&!rows.length&&<Text style={shared.muted}>No visible awards on this page.</Text>}
  {!!error&&<Text accessibilityRole="alert" style={{color:theme.danger}}>{error}</Text>}
  {!!notice&&<Text style={shared.body}>{notice}</Text>}
  {rows.map(a=><View key={a.award_id} style={{gap:6,padding:8,borderWidth:1,borderColor:theme.border,borderRadius:8}}>
   <Text style={shared.body}>{shareLabels[a.source_kind]} · {a.bp} BP · {a.qmp} QMP · {pretty(a.status)}</Text>
   <Text selectable style={shared.muted}>Award ID: {a.award_id}</Text>
   {enabled&&a.status==='INVALID'&&(selected===a.award_id?<><Field value={note} onChange={setNote} busy={busy} placeholder="Documented source review (10+ characters)"/><Text style={shared.muted}>Confirm this exact mentor award only. Spent BP or closed periods are held for finance review.</Text><Action label="Confirm single share correction" disabled={busy||note.trim().length<10} onPress={()=>apply(a)}/><Action label="Cancel correction" disabled={busy} onPress={()=>{setSelected(null);setNote('');}}/></>:<Action label="Review invalid share" disabled={busy} onPress={()=>{setSelected(a.award_id);setNote('');}}/>)}
  </View>)}
  {next&&<Action label="Next share review page" disabled={busy} onPress={()=>void run(v=>load(v,next))}/>}
  {busy&&<ActivityIndicator color={theme.accent}/>}
 </View></Card>;
}

export function BuklodMentoringIntegrityAdminCard() {
  const {user,hasRole} = useAuth();
  return user?.id && hasRole('system_admin')
    ? <React.Fragment key={user.id}><AdminIntegrity/><FinanceHolds/><ShareReversalReview ownerId={user.id}/></React.Fragment>
    : null;
}
