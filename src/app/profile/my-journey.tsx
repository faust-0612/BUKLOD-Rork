import React,{useCallback,useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Pressable,ScrollView,Text,TextInput,View} from 'react-native';
import {router} from 'expo-router';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import * as Crypto from 'expo-crypto';
import {useAuth} from '@/providers/AuthProvider';
import {supabase} from '@/lib/supabase';
import {manualKinds,suggestions,type JourneyEntry} from '@/lib/myJourney/model';
import {exportJourney} from '@/lib/myJourney/export';
import {Card,useThemedShared} from '@/components/UI';
import {useBuklodTheme} from '@/providers/BuklodThemeProvider';
const PAGE=50;
const projection='id,kind,title,body,occurred_at,source_key';
const input={borderWidth:1,borderRadius:10,padding:12,marginVertical:5} as const;
function Action({label,onPress,disabled=false}:{label:string;onPress:()=>void;disabled?:boolean}){
 const shared=useThemedShared(); const {theme}=useBuklodTheme();
 return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={{padding:12,borderWidth:1,borderColor:theme.border,borderRadius:10,marginVertical:4,backgroundColor:theme.surface,opacity:disabled?0.72:1}}><Text style={shared.body}>{label}</Text></Pressable>;
}
function message(e:unknown){const code=typeof e==='object'&&e!==null&&'code' in e?String(e.code):'';if(code==='PGRST202'||code==='PGRST205'||code==='42P01')return 'Notebook service is temporarily unavailable. Your saved entries are safe. Please retry.';if(!code&&e instanceof Error&&(/^(An earlier version was already saved\.|Select a smaller date range)/).test(e.message))return e.message;return 'Unable to complete the notebook request. Check your connection and retry.';}
function Journal({userId}:{userId:string}){
 const insets=useSafeAreaInsets();
 const shared=useThemedShared(); const {theme}=useBuklodTheme();
 const [loaded,setLoaded]=useState(false);
 const [lifetimeCount,setLifetimeCount]=useState<number|null>(null);
 const [rows,setRows]=useState<JourneyEntry[]>([]);
 const [kind,setKind]=useState<typeof manualKinds[number]>('journal');
 const [title,setTitle]=useState(''),[body,setBody]=useState('');
 const [filter,setFilter]=useState('all'),[year,setYear]=useState('');
 const [notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[more,setMore]=useState(false);
 const [pendingDelete,setPendingDelete]=useState<string|null>(null);
 const [draftId,setDraftId]=useState(()=>Crypto.randomUUID());
 const lock=useRef(false),generation=useRef(0); const [syncing,setSyncing]=useState(true);
 const query=useCallback(()=>{
   let q=(supabase as any).from('buklod_my_journey').select(projection).eq('user_id',userId);
   if(filter!=='all')q=q.eq('kind',filter);
   if(/^\d{4}$/.test(year)&&Number(year)>=1900&&Number(year)<=9998)q=q.gte('occurred_at',year+'-01-01T00:00:00+08:00').lt('occurred_at',(Number(year)+1)+'-01-01T00:00:00+08:00');
   return q.order('occurred_at',{ascending:false}).order('id',{ascending:false});
 },[userId,filter,year]);
 const page=useCallback(async(cursor?:JourneyEntry,limit=PAGE)=>{
   let q=query();
   if(cursor)q=q.or('occurred_at.lt.'+cursor.occurred_at+',and(occurred_at.eq.'+cursor.occurred_at+',id.lt.'+cursor.id+')');
   const {data,error}=await q.limit(limit);
   if(error)throw error;
   return (data||[]) as JourneyEntry[];
 },[query]);
 const load=useCallback(async()=>{
   const token=++generation.current;
   setRows([]);setMore(false);setLoaded(false);setLifetimeCount(null);
   // Personal lifetime count is loaded only after the notebook is opened; no Home network dependency.
   void (async()=>{try{const result=await (supabase as any).from('buklod_my_journey').select('id',{count:'exact',head:true}).eq('user_id',userId);if(token===generation.current&&!result.error&&typeof result.count==='number'&&Number.isSafeInteger(result.count)&&result.count>=0)setLifetimeCount(result.count);}catch{/* Unavailable is not zero. */}})();
   try{const data=await page();if(token===generation.current){setRows(data);setMore(data.length===PAGE);setLoaded(true);}}
   catch(e){if(token===generation.current)setNotice(message(e));}
 },[page,userId]);
 useEffect(()=>()=>{generation.current++;},[load]);
 const run=async(fn:()=>Promise<void>)=>{
   if(lock.current)return;lock.current=true;setBusy(true);setNotice('');
   try{await fn();}catch(e){setNotice(message(e));}finally{lock.current=false;setBusy(false);}
 };
 const capture=async()=>{const {error}=await (supabase as any).rpc('buklod_my_journey_capture',{p_expected_user:userId});if(error)throw error;};
 useEffect(()=>{let active=true;setSyncing(true);void capture().catch(()=>{if(active)setNotice('Activity history could not be imported. Your existing diary is unaffected. Use Sync activity history to retry.');}).finally(()=>{if(active)setSyncing(false);});return()=>{active=false;};},[userId]);
 useEffect(()=>{if(!syncing)void load();},[syncing,load]);
 const save=()=>void run(async()=>{
   if(!title.trim()||!body.trim())return;
   const draft={user_id:userId,id:draftId,kind,title:title.trim(),body:body.trim()};
   const {error}=await (supabase as any).from('buklod_my_journey').upsert(draft,{onConflict:'user_id,id',ignoreDuplicates:true});
   if(error)throw error;
   const saved=await (supabase as any).from('buklod_my_journey').select('kind,title,body').eq('user_id',userId).eq('id',draftId).single();
   if(saved.error)throw saved.error;
   if(saved.data.kind!==kind||saved.data.title!==draft.title||saved.data.body!==draft.body){setDraftId(Crypto.randomUUID());throw new Error('An earlier version was already saved. Your current draft is intact; save again as a new entry.');}
   setTitle('');setBody('');setDraftId(Crypto.randomUUID());await load();setNotice('Saved to your online notebook.');
 });
 const remove=(id:string)=>void run(async()=>{
   const {error}=await (supabase as any).from('buklod_my_journey').delete().eq('user_id',userId).eq('id',id).is('source_key',null);
   if(error)throw error;setPendingDelete(null);await load();
 });
 const next=()=>void run(async()=>{
   const token=generation.current;const data=await page(rows[rows.length-1]);if(token!==generation.current)return;
   setRows(old=>[...old,...data.filter(r=>!old.some(x=>x.id===r.id))]);setMore(data.length===PAGE);
 });
 const download=(format:'txt'|'json'|'html')=>void run(async()=>{
   const all:JourneyEntry[]=[];let cursor:JourneyEntry|undefined;
   for(;;){const chunk=await page(cursor,250);all.push(...chunk);if(chunk.length<250)break;cursor=chunk[chunk.length-1];if(all.length>=50000)throw new Error('Select a smaller date range to export safely.');}
   await exportJourney(userId,all,format);setNotice('Export prepared for the selected filters.');
 });
 return <View style={{flex:1,paddingTop:insets.top,backgroundColor:theme.canvas}}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:16,paddingTop:12,paddingBottom:insets.bottom+30,maxWidth:880,width:'100%',alignSelf:'center',gap:12}}>
   <Action label="Back" onPress={()=>router.back()}/><Text style={shared.h2}>My Journey · Lifetime Notebook</Text>
   <Text style={shared.muted}>Private cloud diary across seasons. Imported entries are preserved copies; original activity records are unchanged. No spiritual ranking.</Text>
   <Text style={shared.muted}>Your saved entries (all time): {lifetimeCount===null?'Not available':lifetimeCount}</Text>
   <Card><Text style={shared.h2}>Write a new entry</Text>
   <View style={{flexDirection:'row',flexWrap:'wrap',gap:5}}>{manualKinds.map(k=><Action key={k} label={(kind===k?'✓ ':'')+k} disabled={busy} onPress={()=>setKind(k)}/>)}</View>
   <TextInput accessibilityLabel="Entry title" value={title} onChangeText={setTitle} editable={!busy} maxLength={240} placeholder="Title" placeholderTextColor={theme.textMuted} style={[input,{borderColor:theme.border,backgroundColor:theme.inputSurface},shared.body]}/>
   <TextInput accessibilityLabel="Entry body" value={body} onChangeText={setBody} editable={!busy} maxLength={20000} multiline placeholder="What did you learn, experience or hope for?" placeholderTextColor={theme.textMuted} style={[input,{borderColor:theme.border,backgroundColor:theme.inputSurface},shared.body,{minHeight:140,textAlignVertical:'top'}]}/>
   <Action label="Save online" onPress={save} disabled={busy||!title.trim()||!body.trim()}/></Card>
   <Card><Text style={shared.h2}>Life progress suggestions</Text><Text style={shared.muted}>Optional prompts based on the entries currently visible, not an assessment of your character or faith.</Text>
   {suggestions(rows).map(s=><Text key={s} style={shared.body}>• {s}</Text>)}</Card>
   <Card><Text style={shared.h2}>Timeline & compilation</Text>
   <TextInput accessibilityLabel="Filter by year" value={year} onChangeText={setYear} maxLength={4} editable={!busy} keyboardType="number-pad" placeholder="Year (blank = lifetime)" placeholderTextColor={theme.textMuted} style={[input,{borderColor:theme.border,backgroundColor:theme.inputSurface},shared.body]}/>
   <View style={{flexDirection:'row',flexWrap:'wrap',gap:5}}>{['all',...manualKinds,'bible','kl','teaching','attendance'].map(k=><Action key={k} label={(k===filter?'✓ ':'')+k} disabled={busy} onPress={()=>setFilter(k)}/>)}</View>
   <Action label={syncing?'Syncing activity history…':'Sync activity history'} disabled={busy||syncing} onPress={()=>void run(async()=>{await capture();await load();})}/>
   <Text style={shared.muted}>Exports include every matching saved entry, not only the visible page. Files are private; share only intentionally.</Text>
   <Action label="Export diary (TXT)" disabled={busy||syncing} onPress={()=>download('txt')}/><Action label="Export printable diary (HTML)" disabled={busy||syncing} onPress={()=>download('html')}/><Action label="Export full data (JSON)" disabled={busy||syncing} onPress={()=>download('json')}/>
   </Card>
   {busy?<ActivityIndicator/>:null}{!!notice?<Text accessibilityLiveRegion="polite" style={shared.body}>{notice}</Text>:null}
   {rows.map(r=><Card key={r.id}><Text style={shared.h2}>{r.title}</Text><Text style={shared.muted}>{new Date(r.occurred_at).toLocaleString()} · {r.kind}{r.source_key?' · imported':''}</Text><Text selectable style={shared.body}>{r.body}</Text>
   {!r.source_key?<>{pendingDelete===r.id?<><Text style={shared.muted}>Permanently delete this personal entry?</Text><Action label="Confirm deletion" disabled={busy} onPress={()=>remove(r.id)}/><Action label="Cancel" onPress={()=>setPendingDelete(null)}/></>:<Action label="Delete entry" disabled={busy} onPress={()=>setPendingDelete(r.id)}/>}</>:null}</Card>)}
   {loaded&&!rows.length?<Text style={shared.muted}>No entries in this view.</Text>:null}
   {more?<Action label="Load older entries" disabled={busy} onPress={next}/>:null}
 </ScrollView></View>;
}
export default function MyJourney(){const shared=useThemedShared();const {user}=useAuth();return user?.id?<Journal key={user.id} userId={user.id}/>:<View style={shared.screen}><Text style={shared.body}>Sign in to open your private notebook.</Text><Action label="Back" onPress={()=>router.back()}/></View>;}
