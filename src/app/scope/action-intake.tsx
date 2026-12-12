import {useBuklodTheme} from '@/providers/BuklodThemeProvider';
import {useBuklodScopedWorkspaceContentInsets} from '@/lib/buklodSafeArea';
import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Platform,Pressable,ScrollView,Text,TextInput,View} from 'react-native';
import {router,useLocalSearchParams} from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import {encode} from 'base64-arraybuffer';
import {supabase} from '@/lib/supabase';
import {Card,SectionTitle,useThemedShared} from '@/components/UI';
import {useAuth} from '@/providers/AuthProvider';
import {isSameSignedInAccount} from '@/lib/buklodFaithOfflineWarmup';
type Existing={id:string;version:number;due_date:string;deliverable:string;source_ref:string};
type Match={user_id:string;scope_id:string;scope_name:string;full_name:string;existing:Existing|null};
type Item={title:string;deliverable:string;assignee:string;due_date:string;locator:string;quote:string;action_type:string;needs_review:boolean};
type Draft={id:string;filename:string;source_text:string;proposals:Item[];resolved_keys:number[];approved_at:string|null};
type Row=Item&{index:number;matches:Match[];chosen:Match|null;selected:boolean;useExisting:boolean};
const field={borderWidth:1,borderRadius:8,padding:10,marginVertical:4} as const;
const msg=(e:unknown)=>typeof e==='object'&&e!==null&&'message' in e?String(e.message):String(e);
const valid=(r:Row)=>!!(r.chosen&&r.title.trim()&&r.deliverable.trim()&&r.locator.trim()&&/^\d{4}-\d{2}-\d{2}$/.test(r.due_date)&&(!r.chosen.existing||r.useExisting));
async function rpc<T>(name:string,args:Record<string,unknown>){const {data,error}=await (supabase as any).rpc(name,args);if(error)throw error;return data as T;}
function Button({label,onPress,disabled=false}:{label:string;onPress:()=>void;disabled?:boolean}){const shared=useThemedShared();const {theme}=useBuklodTheme();
 return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={{padding:10,borderColor:theme.border,backgroundColor:theme.surface,borderWidth:1,borderRadius:10,marginVertical:4,opacity:disabled?0.72:1}}><Text style={shared.body}>{label}</Text></Pressable>}
export default function ActionIntake(){
 const p=useLocalSearchParams<{scopeId?:string}>();const scopeId=typeof p.scopeId==='string'?p.scopeId:'';
 const {user}=useAuth();
 return <ActionIntakeSession key={(user?.id||'')+':'+scopeId} scopeId={scopeId} accountId={user?.id||''}/>;
}
function ActionIntakeSession({scopeId,accountId}:{scopeId:string;accountId:string}){
 const shared=useThemedShared();const {theme}=useBuklodTheme();const safeInsets=useBuklodScopedWorkspaceContentInsets();
 const key=accountId+':'+scopeId;const keyRef=useRef(key);
 useLayoutEffect(()=>{keyRef.current=key;return()=>{keyRef.current='';};},[key]);
 const requireCurrent=async()=>{if(keyRef.current!==key||!await isSameSignedInAccount(accountId)||keyRef.current!==key)throw new Error('Account or workspace changed. Reopen this screen.');};
 const [draft,setDraft]=useState<Draft|null>(null),[rows,setRows]=useState<Row[]>([]),[text,setText]=useState(''),[reviewed,setReviewed]=useState(''),[kind,setKind]=useState<'meeting'|'instruction'>('meeting'),[consent,setConsent]=useState(false),[busy,setBusy]=useState(false);
 const lock=useRef(false);
 const [feedback,setFeedback]=useState<{key:string;text:string}|null>(null);
 useEffect(()=>{setDraft(null);setRows([]);setReviewed('');setText('');setConsent(false);},[key]);
 const update=(i:number,patch:Partial<Row>)=>setRows(old=>old.map(r=>r.index===i?{...r,...patch}:r));
 const run=async(fn:()=>Promise<void>)=>{if(lock.current||!accountId||!scopeId||keyRef.current!==key)return;lock.current=true;setBusy(true);setFeedback(null);try{await requireCurrent();await fn();}catch(e){if(keyRef.current===key)setFeedback({key,text:msg(e)});}finally{lock.current=false;setBusy(false);}};
 const extract=async(body:Record<string,unknown>)=>{
  if(keyRef.current!==key)return;
  if(!consent)throw new Error('Confirm authorized AI processing first.');
  await requireCurrent();
  const {data,error}=await supabase.functions.invoke('buklod-action-intake-v1',{body:{scope_id:scopeId,kind,consent:true,...body}});if(error||!data?.ok)throw new Error(data?.error||error?.message||'Draft extraction failed');
  const d=data.draft as Draft;if(keyRef.current!==key)return;
  setDraft(d);setReviewed(d.source_text);setRows(d.proposals.map((r,index)=>({...r,index,matches:[],chosen:null,selected:false,useExisting:false})));
 };
 const chooseFile=()=>void run(async()=>{
  const picked=await DocumentPicker.getDocumentAsync({type:['application/pdf','image/png','image/jpeg','image/webp','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.ms-excel','text/csv','text/plain'],copyToCacheDirectory:true,multiple:false});
  if(picked.canceled||!picked.assets?.[0])return;
  const a=picked.assets[0];
  let buffer:ArrayBuffer;
  try{
   if(keyRef.current!==key)return;
   if(a.size&&a.size>4*1024*1024)throw new Error('Split files larger than 4 MB.');
   if(a.file) buffer=await a.file.arrayBuffer();
   else{
    const res=await fetch(a.uri);
    if(!res.ok)throw new Error('File could not be read');
    buffer=await res.arrayBuffer();
   }
  }finally{
   if(Platform.OS==='web'&&a.uri.startsWith('blob:'))URL.revokeObjectURL(a.uri);
  }
  if(buffer.byteLength>4*1024*1024)throw new Error('Split files larger than 4 MB.');
  const name=a.name||'meeting';const lower=name.toLowerCase();
  if(/\.xlsx?$/.test(lower)){
   if(buffer.byteLength>1024*1024)throw new Error('Spreadsheet import limit is 1 MB; split the workbook.');
   const XLSX=await import('xlsx');const wb=XLSX.read(buffer,{type:'array',sheetRows:150});const source=wb.SheetNames.slice(0,8).map(n=>'SHEET: '+n+'\n'+XLSX.utils.sheet_to_csv(wb.Sheets[n])).join('\n\n');
   if(source.length>30000)throw new Error('Split the spreadsheet into smaller sections.');await extract({filename:name,text:source});return;
  }
  if(/\.(csv|txt)$/.test(lower)){const source=new TextDecoder().decode(buffer);if(source.length>30000)throw new Error('Split the text into smaller sections.');await extract({filename:name,text:source});return;}
  const mime=lower.endsWith('.docx')?'application/vnd.openxmlformats-officedocument.wordprocessingml.document':lower.endsWith('.pdf')?'application/pdf':a.mimeType||'';
  await extract({filename:name,mime,base64:encode(buffer)});
 });
 const find=async(r:Row)=>{await requireCurrent();const matches=await rpc<Match[]>('buklod_action_find_matches_v1',{p_scope:scopeId,p_name:r.assignee,p_title:r.title});if(keyRef.current===key)update(r.index,{matches,chosen:matches.length===1?matches[0]:null,selected:false,useExisting:false});};
 const unresolved=rows.filter(r=>!draft?.resolved_keys.includes(r.index));
 const resolveAll=()=>void run(async()=>{for(const r of unresolved){if(r.assignee.trim())await find(r);}});
 const approve=()=>void run(async()=>{
  if(!draft)return;const selected=unresolved.filter(r=>r.selected);if(!selected.length||selected.some(r=>!valid(r)))throw new Error('Complete and select the valid action items first.');
  await requireCurrent();
  const result=await rpc<{approved:number;resolved_keys:number[];remaining:number}>('buklod_action_approve_source_v1',{p_source:draft.id,p_reviewed_text:reviewed,p_items:selected.map(r=>({index:r.index,scope_id:r.chosen!.scope_id,assignee_id:r.chosen!.user_id,title:r.title,deliverable:r.deliverable,due_date:r.due_date,locator:r.locator,existing_id:r.useExisting?r.chosen!.existing?.id:null,existing_version:r.useExisting?r.chosen!.existing?.version:null}))});
  if(keyRef.current===key){setDraft({...draft,resolved_keys:result.resolved_keys,approved_at:draft.approved_at||new Date().toISOString()});setFeedback({key,text:result.approved+' actions saved; '+result.remaining+' still need review.'});}
 });
 return <ScrollView style={shared.screen} contentContainerStyle={[shared.content,safeInsets]} keyboardShouldPersistTaps="handled">
 <Button label="Back" onPress={()=>router.back()}/><Text style={shared.h1}>Document / instruction intake</Text>
 {feedback?.key===key?<Text accessibilityLiveRegion="polite" style={shared.body}>{feedback.text}</Text>:null}
 <Card><Text style={shared.body}>AI proposes only. Names, dates and evidence must be reviewed before assignment. Upload only records you are authorized to process with the configured AI provider. Original binary is not retained by this intake; the approved transcription is saved.</Text>
 <Button label={consent?'✓ Authorized AI processing':'Confirm authorized AI processing'} disabled={busy} onPress={()=>setConsent(!consent)}/>
 <View style={{flexDirection:'row',gap:8}}><Button label={(kind==='meeting'?'✓ ':'')+'MOM'} disabled={busy} onPress={()=>setKind('meeting')}/><Button label={(kind==='instruction'?'✓ ':'')+'Direct instruction'} disabled={busy} onPress={()=>setKind('instruction')}/></View>
 <TextInput placeholderTextColor={theme.textMuted} style={[field,{borderColor:theme.border,backgroundColor:theme.inputSurface,color:theme.textPrimary}]} multiline editable={!busy} value={text} onChangeText={setText} maxLength={30000} placeholder="Paste minutes or type an instruction"/>
 <Button label={busy?'Processing…':'Analyze text'} disabled={busy||!consent||!text.trim()} onPress={()=>void run(()=>extract({filename:kind==='meeting'?'Pasted minutes':'Direct instruction',text}))}/>
 <Button label="Choose PDF, DOCX, spreadsheet, CSV or screenshot" disabled={busy||!consent} onPress={chooseFile}/>
 </Card>
 {draft?<><SectionTitle>REVIEW SOURCE · {draft.filename}</SectionTitle><TextInput placeholderTextColor={theme.textMuted} style={[field,{borderColor:theme.border,backgroundColor:theme.inputSurface,color:theme.textPrimary}]} multiline editable={!busy&&!draft.approved_at} value={reviewed} maxLength={30000} onChangeText={setReviewed}/><Button label="Match all exact member names" disabled={busy} onPress={resolveAll}/>
 <Text style={shared.muted}>Unclear assignments stay unselected. A person appearing in several workspaces must be explicitly matched to the right workspace.</Text>
 {unresolved.map(r=><Card key={r.index}><Text style={shared.h2}>{r.action_type} · {r.needs_review?'Review needed':'Proposal'}</Text><Text style={shared.muted}>Source quote: {r.quote||'Missing; verify against document'}</Text>
 <TextInput placeholderTextColor={theme.textMuted} style={[field,{borderColor:theme.border,backgroundColor:theme.inputSurface,color:theme.textPrimary}]} editable={!busy} value={r.title} maxLength={160} onChangeText={title=>update(r.index,{title,matches:[],chosen:null,selected:false,useExisting:false})} placeholder="Title"/>
 <TextInput placeholderTextColor={theme.textMuted} style={[field,{borderColor:theme.border,backgroundColor:theme.inputSurface,color:theme.textPrimary}]} editable={!busy} value={r.deliverable} maxLength={4000} multiline onChangeText={deliverable=>update(r.index,{deliverable,selected:false})} placeholder="Deliverable"/>
 <TextInput placeholderTextColor={theme.textMuted} style={[field,{borderColor:theme.border,backgroundColor:theme.inputSurface,color:theme.textPrimary}]} editable={!busy} value={r.assignee} maxLength={160} onChangeText={assignee=>update(r.index,{assignee,matches:[],chosen:null,selected:false,useExisting:false})} placeholder="Exact full member name"/>
 <Button label="Find member / existing task" disabled={busy||!r.assignee.trim()} onPress={()=>void run(()=>find(r))}/>
 {r.matches.map(m=><Button key={m.scope_id+':'+m.user_id} label={(r.chosen?.scope_id===m.scope_id&&r.chosen?.user_id===m.user_id?'✓ ':'')+m.full_name+' · '+m.scope_name} disabled={busy} onPress={()=>update(r.index,{chosen:m,selected:false,useExisting:false})}/>)}
 {r.chosen?.existing?<><Text style={shared.muted}>Existing task: {r.chosen.existing.deliverable} · due {r.chosen.existing.due_date}</Text><Button label={r.useExisting?'✓ Update existing assignment':'Approve proposed update instead of duplicate'} disabled={busy} onPress={()=>update(r.index,{useExisting:!r.useExisting,selected:false})}/></>:null}
 <TextInput placeholderTextColor={theme.textMuted} style={[field,{borderColor:theme.border,backgroundColor:theme.inputSurface,color:theme.textPrimary}]} editable={!busy} value={r.due_date} onChangeText={due_date=>update(r.index,{due_date,selected:false})} placeholder="YYYY-MM-DD deadline"/>
 <TextInput placeholderTextColor={theme.textMuted} style={[field,{borderColor:theme.border,backgroundColor:theme.inputSurface,color:theme.textPrimary}]} editable={!busy} value={r.locator} maxLength={160} onChangeText={locator=>update(r.index,{locator,selected:false})} placeholder="Page / section / cell"/>
 <Button label={r.selected?'✓ Selected for approval':'Select reviewed item'} disabled={busy||!valid(r)} onPress={()=>update(r.index,{selected:!r.selected})}/>
 </Card>)}
 <Button label="Approve selected actions together" disabled={busy||!unresolved.some(r=>r.selected&&valid(r))} onPress={approve}/>
 <Text style={shared.muted}>{draft.resolved_keys.length} approved · {unresolved.length} unresolved. Reopen the same source to resume review.</Text></>:null}
 </ScrollView>;
}
