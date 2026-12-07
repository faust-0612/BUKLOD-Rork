import React,{useCallback,useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Pressable,ScrollView,StyleSheet,Text,TextInput,View} from 'react-native';
import {router,useLocalSearchParams} from 'expo-router';
import * as Crypto from 'expo-crypto';
import {supabase} from '@/lib/supabase';
import {useAuth} from '@/providers/AuthProvider';
import {colors} from '@/lib/theme';
import {bsoCaseIntervention,bsoReplyDraft,isBsoCaseId,triageBsoCase} from '@/lib/bsocCaseTriage';
import {isValidBdocCaseId} from '@/lib/buklodAdminPriorityPolicy';
type Case={feedback_id:string;reference:string;title:string;status:string;user_name:string|null;category?:string|null;message?:string|null;route?:string|null;platform?:string|null;app_version?:string|null;created_at?:string|null;updated_at?:string|null;resolution?:string|null};
type Msg={id:string;body:string;sender_kind:string;sender_id:string;created_at:string};
type FileRow={id:string;object_path:string;mime_type:string;created_at:string};
type HealthEvidence={id:string;occurred_at:string;route_module:string|null;safe_error_code:string;error_signature:string;correlation_key:string|null;last_successful_action:string|null;app_version:string|null;platform:string|null;network_state:string|null};
type RenderEvidenceRecord={
 health_event_id:string;cause_code:string;origin_area:string;
 source_path:string|null;source_line:number|null;source_column:number|null;
 bundle_line:number|null;bundle_column:number|null;
 runtime_version:string|null;ota_update_id:string|null;update_channel:string|null;
};
const BUCKET='bsoc-support-evidence';

export default function BsocInbox(){
 const {caseId:routeCaseId,case_id:legacyCaseId}=useLocalSearchParams<{caseId?:string;case_id?:string}>();
 const requestedCaseId=isValidBdocCaseId(routeCaseId)?routeCaseId:legacyCaseId;
 const {hasRole,user}=useAuth();
 const isSystemAdmin=hasRole('system_admin');
 const currentCase=useRef('');
 const requestSequence=useRef(0);
 const lastLinkedCase=useRef<string>('');
 const [queueLoaded,setQueueLoaded]=useState(false);
 const [linkedCase,setLinkedCase]=useState<Case|null>(null);
 const [canRead,setCanRead]=useState<boolean|null>(null);
 const [canManage,setCanManage]=useState(false);
 const [canRecover,setCanRecover]=useState(false);
 const [recoveryBusy,setRecoveryBusy]=useState(false);
 const [recoveryResult,setRecoveryResult]=useState('');
 const [cases,setCases]=useState<Case[]>([]);
 const queueGeneration=useRef(0);
 const [moreAvailable,setMoreAvailable]=useState(false);
 const [loadingOlder,setLoadingOlder]=useState(false);
 const [caseId,setCaseId]=useState('');
 const [messages,setMessages]=useState<Msg[]>([]);
 const [files,setFiles]=useState<(FileRow&{url:string|null})[]>([]);
 const [healthEvidence,setHealthEvidence]=useState<HealthEvidence[]>([]);
 const [renderDetails,setRenderDetails]=useState<Record<string,RenderEvidenceRecord>>({});
 const [draft,setDraft]=useState('');
 const [gptBusy,setGptBusy]=useState(false);
 const [gptAdvice,setGptAdvice]=useState('');
 const [gptError,setGptError]=useState('');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [uid,setUid]=useState<string|null>(null);
 const retryMessage=useRef<{caseId:string;body:string;nonce:string}|null>(null);
 const loadCases=useCallback(async()=>{
   const generation=++queueGeneration.current;
   const {data,error}=await supabase.rpc('buklod_bsoc_support_queue_v1',{p_status:null,p_limit:100,p_before:null});
   if(generation!==queueGeneration.current)return;
   if(error)setError(error.message);
   else {
     const rows=(data||[]) as Case[];
     setCases(rows);setMoreAvailable(rows.length===100);setError('');
   }
   setQueueLoaded(true);
 },[]);
 const loadOlder=useCallback(async()=>{
   if(loadingOlder||!moreAvailable||!cases.length)return;
   const cursor=cases[cases.length-1]?.created_at;
   if(!cursor)return;
   const generation=queueGeneration.current;
   setLoadingOlder(true);
   try{
     const {data,error}=await supabase.rpc('buklod_bsoc_support_queue_v1',{p_status:null,p_limit:100,p_before:cursor});
     if(generation!==queueGeneration.current)return;
     if(error)throw error;
     const rows=(data||[]) as Case[];
     setCases(previous=>{
       if(previous[previous.length-1]?.created_at!==cursor)return previous;
       const known=new Set(previous.map(c=>c.feedback_id));
       return [...previous,...rows.filter(c=>!known.has(c.feedback_id))];
     });
     setMoreAvailable(rows.length===100);
   }catch(e:any){if(generation===queueGeneration.current)setError(e?.message||'Could not load older support cases');}
   finally{if(generation===queueGeneration.current)setLoadingOlder(false);}
 },[cases,loadingOlder,moreAvailable]);
 const loadThread=useCallback(async()=>{
   if(!caseId||!canRead)return;
   const sequence=++requestSequence.current;
   const [m,a]=await Promise.all([
     supabase.from('bsoc_case_messages').select('id,body,sender_kind,sender_id,created_at')
       .eq('case_id',caseId).order('created_at',{ascending:true}).limit(150),
     supabase.from('bsoc_case_attachments').select('id,object_path,mime_type,created_at')
       .eq('case_id',caseId).order('created_at',{ascending:true}).limit(80)
   ]);
   if(sequence!==requestSequence.current||currentCase.current!==caseId)return;
   if(m.error){setError(m.error.message);return;}
   if(a.error){setError(a.error.message);return;}
   setMessages((m.data||[]) as Msg[]);
   const joined=await Promise.all(((a.data||[]) as FileRow[]).map(async file=>{
     const {data}=await supabase.storage.from(BUCKET).createSignedUrl(file.object_path,300);
     return {...file,url:data?.signedUrl||null};
   }));
   if(sequence===requestSequence.current&&currentCase.current===caseId)setFiles(joined);
 },[caseId,canRead]);
 useEffect(()=>{
   let alive=true;
   void Promise.all([
     supabase.rpc('buklod_bsoc_can',{p_permission_key:'bsoc.support.read'}),
     supabase.rpc('buklod_bsoc_can',{p_permission_key:'bsoc.support.manage'}),
     supabase.auth.getUser(),
     supabase.rpc('buklod_bsoc_can',{p_permission_key:'bsoc.safe_recovery.execute'}),
   ]).then(([read,manage,auth,recover])=>{
     if(!alive)return;
     setCanRead(!read.error&&read.data===true);
     setCanManage(!manage.error&&manage.data===true);
     setCanRecover(!recover.error&&recover.data===true);
     setUid(auth.data.user?.id||null);
   }).catch(()=>{if(alive)setCanRead(false);});
   return ()=>{alive=false;};
 },[user?.id]);
 useEffect(()=>{if(canRead)void loadCases();},[canRead,loadCases]);
 const openCase=useCallback((id:string)=>{
   requestSequence.current+=1;
   currentCase.current=id;
   setLinkedCase(null);
   retryMessage.current=null;
   setMessages([]);setFiles([]);setHealthEvidence([]);setRenderDetails({});setDraft('');setError('');
   setGptAdvice('');setGptError('');setRecoveryResult('');setCaseId(id);
 },[]);
 // Strictly Admin-only direct lookup supports older priority cases not present
 // in the bounded 100-row support queue, without weakening message RLS.
 useEffect(()=>{
   if(!canRead||!queueLoaded||!requestedCaseId||lastLinkedCase.current===requestedCaseId)return;
   lastLinkedCase.current=requestedCaseId;
   if(!isBsoCaseId(requestedCaseId)||!isValidBdocCaseId(routeCaseId??requestedCaseId)){
     setError('Invalid case reference.');return;
   }
   if(cases.some(c=>c.feedback_id===requestedCaseId)){openCase(requestedCaseId);return;}
   if(!isSystemAdmin){
     setError('This case is outside the current support queue or access is restricted.');
     return;
   }
   let active=true;
   void supabase.from('user_feedback').select('title,message,category,status')
     .eq('id',requestedCaseId).maybeSingle().then(({data,error})=>{
       if(!active||lastLinkedCase.current!==requestedCaseId)return;
       if(error||!data){setError('Case unavailable or access restricted.');return;}
       openCase(requestedCaseId);
       setLinkedCase({
         feedback_id:requestedCaseId,reference:'',title:String(data.title||'Support request'),
         message:String(data.message||''),category:String(data.category||'Support'),
         status:String(data.status||'unknown'),user_name:null,
       });
     });
   return ()=>{active=false;};
 },[canRead,cases,openCase,queueLoaded,requestedCaseId,isSystemAdmin,routeCaseId]);
 // RLS guards both tables. health_event_id is the only join; never fetch
 // cross-member incidents or expose raw exceptions to AI assistance.
 useEffect(()=>{
   let active=true;
   setHealthEvidence([]);
   setRenderDetails({});
   if(!caseId||!canRead)return;
   void (async()=>{
     const {data,error}=await supabase.from('bsoc_health_events')
       .select('id,occurred_at,route_module,safe_error_code,error_signature,correlation_key,last_successful_action,app_version,platform,network_state')
       .eq('support_case_id',caseId)
       .order('occurred_at',{ascending:false}).limit(5);
     if(!active||currentCase.current!==caseId||error)return;
     const events=(data||[]) as HealthEvidence[];
     setHealthEvidence(events);
     if(!events.length)return;
     // Older backends lacking the additive forensics table degrade cleanly.
     const {data:detail,error:detailError}=await supabase.from('bsoc_render_forensics_v1')
       .select('health_event_id,cause_code,origin_area,source_path,source_line,source_column,bundle_line,bundle_column,runtime_version,ota_update_id,update_channel')
       .in('health_event_id',events.map(e=>e.id)).limit(5);
     if(!active||currentCase.current!==caseId||detailError)return;
     setRenderDetails(Object.fromEntries(((detail||[]) as RenderEvidenceRecord[])
       .map(item=>[item.health_event_id,item])));
   })().catch(()=>undefined);
   return ()=>{active=false;};
 },[caseId,canRead]);
 const previousUserRef=useRef(user?.id);
 useEffect(()=>{
   // Do not clear initial deep link on first mount; only clear on a real
   // account transition so private case content never survives switching.
   if(previousUserRef.current===user?.id)return;
   previousUserRef.current=user?.id;
   requestSequence.current+=1;
   queueGeneration.current+=1;
   currentCase.current='';
   lastLinkedCase.current='';
   setCanRead(null);setCanManage(false);setCanRecover(false);setRecoveryResult('');setUid(null);
   setCases([]);setMoreAvailable(false);setQueueLoaded(false);setLoadingOlder(false);
   retryMessage.current=null;
   setLinkedCase(null);setCaseId('');setMessages([]);setFiles([]);setHealthEvidence([]);setRenderDetails({});setDraft('');
 },[user?.id]);
 useEffect(()=>{
   if(!caseId)return;
   void loadThread();
   const channel=supabase.channel('bsoc-admin-thread-'+caseId)
     .on('postgres_changes',{event:'INSERT',schema:'public',table:'bsoc_case_messages',filter:'case_id=eq.'+caseId},()=>void loadThread())
     .subscribe();
   return ()=>{void supabase.removeChannel(channel);};
 },[caseId,loadThread]);
 const send=async()=>{
   if(!canManage||!uid||!caseId||!draft.trim()||busy||((cases.find(c=>c.feedback_id===caseId)?.status??linkedCase?.status)==='closed'))return;
   const body=draft.trim().slice(0,8000);
   const previous=retryMessage.current;
   const nonce=previous?.caseId===caseId&&previous.body===body?previous.nonce:Crypto.randomUUID();
   // One nonce per message attempt: UNIQUE(sender_id, client_nonce) protects retry.
   retryMessage.current={caseId,body,nonce};
   setBusy(true);setError('');
   try{
     const {error:e}=await supabase.from('bsoc_case_messages').insert({
       case_id:caseId,sender_id:uid,sender_kind:'agent',body,client_nonce:nonce
     });
     if(e){
       if(e.code!=='23505')throw e;
       // Verify server persistence before treating a duplicate as delivered.
       const {data:stored,error:readError}=await supabase.from('bsoc_case_messages')
         .select('id').eq('case_id',caseId).eq('sender_id',uid)
         .eq('client_nonce',nonce).maybeSingle();
       if(readError||!stored)throw e;
     }
     retryMessage.current=null;
     setDraft('');await loadThread();
   }catch(e:any){setError(e?.message||'Could not send message');}
   finally{setBusy(false);}
 };
 const askGptForCase=async(target:Case)=>{
  if(!canRead||gptBusy||!caseId||currentCase.current!==caseId)return;
  const area=bsoCaseIntervention(target).category;
  const platform=/^android$/i.test(String(target.platform||''))?'Android':
    /^ios$/i.test(String(target.platform||''))?'iOS':
    /^web$/i.test(String(target.platform||''))?'Web':'Unknown';
  const ver=/^\d+(?:\.\d+){0,3}$/.test(String(target.app_version||'').trim())
    ?String(target.app_version).trim():'unknown';
  // Never transmit user-entered report text, name, case id or attachments.
  const prompt='BUKLOD BSOC sanitized technical category '+area+', platform '+platform+
    ', version '+ver+'. Suggest ranked root causes to VERIFY, safe read-only tests, '+
    'evidence to collect, safe member guidance, escalation and closure gates. '+
    'Never ask for personal information, tokens or destructive recovery.';
  const expected=caseId;
  setGptBusy(true);setGptAdvice('');setGptError('');
  try{
    const {data,error}=await supabase.functions.invoke('bsoc-gpt-debug-v1',{body:{prompt}});
    if(error)throw error;
    if(!data?.ok)throw new Error('Provider unavailable');
    if(currentCase.current===expected)setGptAdvice(String(data.analysis||'No guidance returned.'));
  }catch{
    if(currentCase.current===expected)setGptError('GPT analysis unavailable. Continue manual investigation; no fix is verified.');
  }finally{setGptBusy(false);}
 };
 const requestRecovery=async()=>{
   const event=healthEvidence.find(h=>['SYNC_QUEUE_STUCK','AUTH_SESSION_STALE'].includes(h.error_signature));
   const expected=caseId;
   if(!canRead||!canRecover||!event||recoveryBusy||currentCase.current!==expected)return;
   setRecoveryBusy(true);setRecoveryResult('');
   try {
     const {data,error}=await (supabase as any).rpc('buklod_bsoc_orchestrate_recovery_v1',{p_event_id:event.id,p_execute:true,p_reason:'Authorized BSOC case recovery'});
     if(error)throw error;
     if(currentCase.current===expected)setRecoveryResult(data?.recovery_started?'Recovery queued; awaiting device and verified evidence.':'Not executed: '+String(data?.reason||data?.state||'Unavailable')+'. No fix verified.');
   }catch{if(currentCase.current===expected)setRecoveryResult('Recovery unavailable or not authorized. No fix verified.');}
   finally{setRecoveryBusy(false);}
 };
 const selected=cases.find(c=>c.feedback_id===caseId)??(linkedCase?.feedback_id===caseId?linkedCase:null);
 const triage=selected?triageBsoCase(selected):null;
 const intervention=selected?bsoCaseIntervention(selected):null;
 if(canRead===null)return <View style={styles.page}><ActivityIndicator color={colors.green}/></View>;
 if(!canRead)return <View style={styles.page}><Text style={styles.h1}>BSOC support permission required</Text></View>;
 return <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
   <Pressable onPress={()=>router.back()}><Text style={styles.link}>‹ BSOC Operations</Text></Pressable>
   <Text style={styles.h1}>BSOC · Live Conversations</Text>
   <Text style={styles.muted}>Private two-way messages and photo/video evidence. Agents must not ask for passwords or reset codes.</Text>
   {!!error&&<Text style={styles.error} accessibilityRole="alert">{error}</Text>}
   <Pressable onPress={()=>void loadCases()} style={styles.secondary}><Text style={styles.link}>Refresh case queue</Text></Pressable>
   {!selected&&<Text style={styles.muted}>Tap a case to view its original concern, preliminary technical assessment and reply controls.</Text>}
   {selected&&triage&&<View style={styles.thread}>
     <Text style={styles.h2}>Selected case · {selected.reference}</Text>
     <Text style={styles.bold}>{selected.title}</Text>
     <Text style={styles.muted}>{selected.status} · {selected.user_name||'Member'} · {selected.category||'Category unknown'}</Text>
     <View style={styles.origin}>
       <Text style={styles.h2}>Original report & origin</Text>
       <Text style={styles.body}>{selected.message||'No original description was returned. Review the support record before diagnosing.'}</Text>
       <Text style={styles.muted}>Route: {selected.route||healthEvidence[0]?.route_module||'Not captured'} · Platform: {selected.platform||healthEvidence[0]?.platform||'Unknown'} · App: {selected.app_version||healthEvidence[0]?.app_version||'Unknown'}</Text>
       <Text style={styles.muted}>Reported: {selected.created_at?new Date(selected.created_at).toLocaleString():'Unknown'} · Last change: {selected.updated_at?new Date(selected.updated_at).toLocaleString():'Unknown'}</Text>
       {!!selected.resolution&&<Text style={styles.body}>Recorded resolution notes: {selected.resolution}</Text>}
     </View>
     {!!healthEvidence.length&&<View style={styles.origin}>
       <Text style={styles.h2}>Recorded client health evidence · NOT a confirmed root cause</Text>
       {healthEvidence.map(h=><View key={h.id}>
         <Text style={styles.bold}>{h.safe_error_code} · {h.error_signature}</Text>
         <Text style={styles.muted}>Occurred: {new Date(h.occurred_at).toLocaleString()} · Route: {h.route_module||'Unknown'} · App: {h.app_version||'Unknown'} · {h.platform||'Unknown'}</Text>
         <Text style={styles.muted}>Safe cause/source code: {h.correlation_key||'Unavailable'} · Last confirmed action: {h.last_successful_action||'Not captured'}</Text>
         <Text style={styles.muted}>Network: {h.network_state||'Unknown'}. A cause/source code is a preliminary category, not a stack trace or verified fix.</Text>
         {renderDetails[h.id]&&<View style={styles.origin}>
           <Text style={styles.bold}>Render cause: {renderDetails[h.id].cause_code} · Possible origin: {renderDetails[h.id].origin_area}</Text>
           <Text style={styles.muted}>Runtime: {renderDetails[h.id].runtime_version||'Not reported'} · OTA: {renderDetails[h.id].ota_update_id||'Not reported'} · Channel: {renderDetails[h.id].update_channel||'Unknown'}</Text>
           {!!renderDetails[h.id].source_path&&<Text style={styles.body}>Source frame (client reported): {renderDetails[h.id].source_path}:{renderDetails[h.id].source_line||'?'}:{renderDetails[h.id].source_column||'?'}</Text>}
           {!!renderDetails[h.id].bundle_line&&<Text style={styles.body}>Compiled bundle position: {renderDetails[h.id].bundle_line}:{renderDetails[h.id].bundle_column||'?'}</Text>}
           <Text style={styles.muted}>Source frame and OTA are client-reported. For a minified bundle, exact file/line needs the matching private release source map. Neither indicates a verified root cause by itself.</Text>
         </View>}
       </View>)}
       <Text style={styles.muted}>Legacy cases may not have crash-time OTA evidence; compare authorized release records before attributing to any OTA. Never mark an incident fixed from a hash alone.</Text>
     </View>}
     {canRecover&&selected.status!=='closed'&&selected.status!=='resolved'&&healthEvidence.some(h=>['SYNC_QUEUE_STUCK','AUTH_SESSION_STALE'].includes(h.error_signature))&&<View style={styles.origin}>
       <Text style={styles.h2}>Authorized safe recovery</Text>
       <Pressable accessibilityRole="button" disabled={recoveryBusy} onPress={()=>void requestRecovery()} style={styles.secondary}><Text style={styles.link}>{recoveryBusy?'Requesting…':'Trigger recovery on affected account'}</Text></Pressable>
       <Text style={styles.muted}>A queued or shadow command is not a verified fix. Never clear pending data or force sign-out.</Text>
       {!!recoveryResult&&<Text style={styles.body}>{recoveryResult}</Text>}
     </View>}
     <View style={styles.origin}>
       <Text style={styles.h2}>Preliminary technical triage · NOT verified</Text>
       <Text style={styles.bold}>Signal: {triage.signal}</Text>
       <Text style={styles.body}>Possible area: {triage.suspectedArea}</Text>
       <Text style={styles.body}>Check: {triage.investigation}</Text>
       <Text style={styles.body}>BSOC may do: {triage.bsocAction}</Text>
        <Pressable accessibilityRole="button" disabled={!canRead||gptBusy}
          onPress={()=>{void askGptForCase(selected);}} style={styles.secondary}>
          <Text style={styles.link}>{gptBusy?'Analyzing safe case category…':'Ask GPT · Investigate this case ›'}</Text>
        </Pressable>
        <Text style={styles.muted}>On explicit operator request, only the allowlisted technical category, device platform and app version are shared. No member name, case text, IDs, health records or attachments.</Text>
        {!!gptError&&<Text style={styles.error} accessibilityRole="alert">{gptError}</Text>}
        {!!gptAdvice&&<View style={styles.origin}>
          <Text style={styles.h2}>GPT investigation proposal · NOT verified</Text>
          <Text selectable style={styles.body}>{gptAdvice}</Text>
          <Text style={styles.muted}>Verify with actual evidence. Never auto-reply, execute changes or mark resolved.</Text>
        </View>}
       <Text style={styles.body}>User may do: {triage.userAction}</Text>
       <Text style={styles.muted}>App-wide/backend incidents require cross-user metrics and server evidence. An OTA is resolved only after exact version/runtime and observed recovery are confirmed.</Text>
       <Pressable accessibilityRole="button" onPress={()=>router.push({pathname:'/admin/bsoc-support',params:{case_id:selected.feedback_id}} as any)}>
         <Text style={styles.link}>Update status / assignment / audited resolution ›</Text>
       </Pressable>
     </View>
     {intervention&&<View style={styles.origin}>
       <Text style={styles.h2}>Immediate intervention · {intervention.urgency==='priority'?'Priority investigation':'Case triage'}</Text>
       <Text style={styles.bold}>Responsible: {intervention.owner}</Text>
       <Text style={styles.body}>Check now: {intervention.firstCheck}</Text>
       <Text style={styles.body}>Close only when: {intervention.closureGate}</Text>
       <Pressable accessibilityRole="button" disabled={!canManage} style={styles.template} onPress={()=>setDraft(intervention.memberDraft)}>
         <Text style={styles.link}>Prepare case-specific safe reply ›</Text>
       </Pressable>
       <Text style={styles.muted}>Draft only. The member is contacted only after Send; a suggestion never verifies a fix.</Text>
     </View>}
     <Text style={styles.h2}>Reply privately to this member</Text>
     <Text style={styles.muted}>Choose a draft or write your own. Only Send delivers it; the existing backend notification informs this member of a new agent reply.</Text>
     <View style={styles.templates}>
       {([['acknowledge','Investigating'],['request_details','Ask details'],['client_retry','Safe retry'],['ota_check','OTA verification']] as const).map(([intent,label])=><Pressable key={intent} disabled={!canManage} style={styles.template} onPress={()=>setDraft(bsoReplyDraft(intent))}>
         <Text style={styles.link}>{label}</Text>
       </Pressable>)}
     </View>
     <Text style={styles.h2}>Case conversation</Text>
     {!messages.length&&<Text style={styles.muted}>No messages yet.</Text>}
     {messages.map(m=><View key={m.id} style={styles.bubble}>
       <Text style={styles.muted}>{m.sender_kind==='agent'?'BSOC agent':'Member'} · {new Date(m.created_at).toLocaleString()}</Text>
       <Text style={styles.body}>{m.body}</Text>
     </View>)}
     {files.map(f=><Pressable key={f.id} style={styles.case} onPress={()=>{if(f.url)void import('expo-web-browser').then(w=>w.openBrowserAsync(f.url!));}}>
       <Text style={styles.link}>{f.mime_type.startsWith('image/')?'Photo':'Video'} evidence · View private attachment</Text>
       <Text style={styles.muted}>{new Date(f.created_at).toLocaleString()}</Text>
     </Pressable>)}
     {canManage&&selected.status==='closed'&&<Text style={styles.error}>Closed case. Reopen through audited Support Operations before replying so the member can respond.</Text>}
     {canManage?<TextInput style={styles.input} multiline placeholder="Reply as BSOC agent…" value={draft} onChangeText={setDraft}/>:<Text style={styles.muted}>Read-only support access: replies require BSOC support.manage.</Text>}
     {canManage&&<Pressable disabled={busy||!draft.trim()||selected.status==='closed'} style={[styles.button,(busy||!draft.trim()||selected.status==='closed')&&{opacity:.5}]} onPress={()=>void send()}>
       <Text style={styles.buttonText}>{busy?'Sending…':'Send BSOC reply'}</Text>
     </Pressable>}
   </View>}
   <Text style={styles.h2}>Support queue ({cases.length} loaded)</Text>
   <View style={styles.caseList}>
     {cases.map(c=><Pressable key={c.feedback_id} accessibilityRole="button" onPress={()=>openCase(c.feedback_id)} style={[styles.case,caseId===c.feedback_id&&styles.active]}>
       <Text style={styles.bold}>{c.title}</Text>
       <Text style={styles.muted}>{c.reference} · {c.status} · {c.user_name||'Member'}</Text>
     </Pressable>)}
     {moreAvailable&&<Pressable disabled={loadingOlder} onPress={()=>void loadOlder()} style={styles.button}>
       <Text style={styles.buttonText}>{loadingOlder?'Loading older cases…':'Load older support cases'}</Text>
     </Pressable>}
   </View>
 </ScrollView>;
}
const styles=StyleSheet.create({
 page:{flex:1,backgroundColor:colors.white},content:{padding:18,paddingBottom:90,gap:12},
 h1:{fontSize:24,fontWeight:'800',color:colors.text},h2:{fontSize:17,fontWeight:'800',color:colors.text},
 bold:{fontWeight:'700',color:colors.text},muted:{fontSize:12,color:'#64748b',lineHeight:19},
 body:{fontSize:14,color:colors.text,lineHeight:20},link:{color:colors.green,fontWeight:'700'},
 caseList:{gap:8},templates:{flexDirection:'row',flexWrap:'wrap',gap:8},template:{borderWidth:1,borderColor:'#b8d7c6',borderRadius:9,padding:9},origin:{padding:13,borderRadius:10,backgroundColor:'#f1f5f9',gap:8},
 case:{padding:12,borderRadius:10,borderWidth:1,borderColor:'#cbd5e1',gap:4},
 active:{borderColor:colors.green,backgroundColor:'#effbf4'},thread:{gap:12,paddingTop:12},
 bubble:{padding:12,borderRadius:10,backgroundColor:'#f1f5f9',gap:5},
 input:{minHeight:85,borderWidth:1,borderColor:'#cbd5e1',borderRadius:9,padding:12,color:colors.text,textAlignVertical:'top'},
 button:{backgroundColor:colors.green,padding:13,borderRadius:10,alignItems:'center'},
 buttonText:{color:colors.white,fontWeight:'800'},secondary:{padding:10},
 error:{backgroundColor:'#fee2e2',padding:10,color:'#991b1b'}
});
