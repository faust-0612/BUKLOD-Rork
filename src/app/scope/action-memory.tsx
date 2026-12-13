import {useBuklodTheme} from '@/providers/BuklodThemeProvider';
import {useBuklodScopedWorkspaceContentInsets} from '@/lib/buklodSafeArea';
import React,{useCallback,useLayoutEffect,useRef,useState} from 'react';
import {Pressable,ScrollView,Text,TextInput} from 'react-native';
import {router,useFocusEffect,useLocalSearchParams} from 'expo-router';
import {supabase} from '@/lib/supabase';
import {Card,SectionTitle,useThemedShared} from '@/components/UI';
import {shareCsv,loadXlsxModule,shareWorkbook} from '@/lib/reports/export';
import {useAuth} from '@/providers/AuthProvider';
import {isSameSignedInAccount} from '@/lib/buklodFaithOfflineWarmup';
type Task={task_id:string;title:string;deliverable:string;status:string;due_date:string;assignee_name:string;locator:string;updated_at:string};
type Meeting={id:string;filename:string;scope_name:string;approved_at:string;approved_text:string;unresolved_items:number;tasks:Task[]};
const safe=(v:string)=>/^[\s]*[=+\-@\t\r]/.test(v)?"'"+v:v;
function Button({label,click,disabled=false}:{label:string;click:()=>void;disabled?:boolean}){const shared=useThemedShared();const {theme}=useBuklodTheme();
 return <Pressable accessibilityRole="button" disabled={disabled} onPress={click} style={{padding:10,marginVertical:4,borderColor:theme.border,backgroundColor:theme.surface,borderWidth:1,borderRadius:8,opacity:disabled?0.72:1}}><Text style={shared.body}>{label}</Text></Pressable>}
export default function ActionMemory(){
 const p=useLocalSearchParams<{scopeId?:string}>();const scope=typeof p.scopeId==='string'?p.scopeId:'';const {user}=useAuth();
 return <ActionMemorySession key={(user?.id||'')+':'+scope} scope={scope} accountId={user?.id||''}/>;
}
function ActionMemorySession({scope,accountId}:{scope:string;accountId:string}){
 const shared=useThemedShared();const {theme}=useBuklodTheme();const safeInsets=useBuklodScopedWorkspaceContentInsets();
 const key=accountId+':'+scope;
 const [result,setResult]=useState<{key:string;rows:Meeting[]}|null>(null),[limit,setLimit]=useState('3'),[busy,setBusy]=useState(false),[error,setError]=useState('');const [expanded,setExpanded]=useState('');
 const rows=result?.key===key?result.rows:[];
 const keyRef=useRef(key);
 useLayoutEffect(()=>{keyRef.current=key;return()=>{keyRef.current='';};},[key]);
 const fetchRows=useCallback(async()=>{const n=Number(limit);if(!accountId||!scope||!Number.isInteger(n)||n<1||n>20)throw new Error('Choose 1–20 meetings');if(keyRef.current!==key||!await isSameSignedInAccount(accountId)||keyRef.current!==key)throw new Error('Account or workspace changed. Reopen this screen.');const {data,error}=await (supabase as any).rpc('buklod_action_recall_v1',{p_scope:scope,p_limit:n});if(error)throw error;return data as Meeting[];},[scope,accountId,limit,key]);
 useFocusEffect(useCallback(()=>{let active=true;setBusy(true);setResult(null);setError('');setExpanded('');void fetchRows().then(r=>{if(active)setResult({key,rows:r});}).catch(e=>{if(active)setError(String(e?.message||e));}).finally(()=>{if(active)setBusy(false);});return()=>{active=false;};},[fetchRows,key]));
 const exportRecords=async(excel:boolean)=>{setBusy(true);setError('');try{const latest=await fetchRows();if(keyRef.current!==key)return;const out=latest.flatMap(m=>m.tasks.map(t=>({meeting:safe(m.filename),scope:safe(m.scope_name),source:safe(t.locator),assigned:safe(t.assignee_name),task:safe(t.title),deliverable:safe(t.deliverable),deadline:t.due_date,status:t.status,updated:t.updated_at})));if(excel){const x=await loadXlsxModule();const book=x.utils.book_new();x.utils.book_append_sheet(book,x.utils.json_to_sheet(out),'Action history');x.utils.book_append_sheet(book,x.utils.json_to_sheet(latest.map(m=>({meeting:safe(m.filename),scope:safe(m.scope_name),approved:m.approved_at,unresolved:m.unresolved_items,minutes:safe(m.approved_text)}))),'Approved minutes');if(await isSameSignedInAccount(accountId)&&keyRef.current===key)await shareWorkbook('buklod-meeting-memory.xlsx',book);}else if(await isSameSignedInAccount(accountId)&&keyRef.current===key)await shareCsv('buklod-meeting-actions.csv',out);}catch(e:any){if(keyRef.current===key)setError(String(e?.message||e));}finally{setBusy(false);}};
 return <ScrollView style={shared.screen} contentContainerStyle={[shared.content,safeInsets]}><Button label="Back" click={()=>router.back()}/><Text style={shared.h1}>Meeting memory</Text><Text style={shared.muted}>Ano pa ang hindi nagagawa mula sa huling mga meeting? Current task status from approved minutes only.</Text><TextInput value={limit} keyboardType="number-pad" onChangeText={setLimit} style={{padding:10,borderColor:theme.border,backgroundColor:theme.inputSurface,color:theme.textPrimary,borderWidth:1,borderRadius:8}} placeholderTextColor={theme.textMuted} placeholder="Number of meetings (1–20)"/>
 {busy?<Text style={shared.muted}>Loading…</Text>:null}{error?<Text accessibilityLiveRegion="polite" style={shared.muted}>{error}</Text>:null}
 {rows.map(m=><Card key={m.id}><Text style={shared.h2}>{m.filename} · {m.scope_name}</Text><Text style={shared.muted}>{new Date(m.approved_at).toLocaleString()} · {m.unresolved_items} flagged item(s)</Text><Button label={expanded===m.id?'Hide approved minutes':'Read approved minutes'} click={()=>setExpanded(expanded===m.id?'':m.id)}/>{expanded===m.id?<Text style={shared.body}>{m.approved_text}</Text>:null}
 <SectionTitle>PENDING ACTIONS</SectionTitle>{m.tasks.filter(t=>!['completed','closed'].includes(t.status)).map((t,i)=><Text key={t.task_id+':'+i} style={shared.body}>{t.title} · {t.assignee_name} · {t.due_date} · {t.status} · {t.locator}</Text>)}
 <SectionTitle>COMPLETED / CLOSED</SectionTitle>{m.tasks.filter(t=>['completed','closed'].includes(t.status)).map((t,i)=><Text key={t.task_id+':'+i} style={shared.muted}>{t.title} · {t.assignee_name} · {t.status} · {t.locator}</Text>)}</Card>)}
 <Button label="Export meeting action CSV" disabled={busy||!rows.length} click={()=>void exportRecords(false)}/><Button label="Export approved minutes and actions Excel" disabled={busy||!rows.length} click={()=>void exportRecords(true)}/></ScrollView>;
}
