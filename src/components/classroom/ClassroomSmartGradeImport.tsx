import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { encode } from 'base64-arraybuffer';
import { useAuth } from '@/providers/AuthProvider';
import { useClassroomTheme } from '@/hooks/useClassroomTheme';
import { supabase } from '@/lib/supabase';
import { previewGradeRows, readGradeWorkbook, type GradePreview, type GradeSheet, type ImportRecord, type ImportStudent, type ImportItem } from '@/lib/education/smartGradeImport.mjs';

type Decision = {student_id:string|null;roster_member_id:string|null;item_id:string;decision:string;existing:number|null;status:string|null};
type Source = {file:string;owner:string;classroomId:string;sheets:GradeSheet[];roster:ImportStudent[];items:ImportItem[];skippedFormulas:number};
type Preview = GradePreview & {source:Source;decisions:Decision[];overrides:Record<string,string>};
const terms=['AUTO','PRELIM','MIDTERM','SEMIFINALS','FINALS','RLE'];
const key=(r:{student_id:string|null;roster_member_id:string|null;item_id:string})=>(r.roster_member_id||r.student_id)+':'+r.item_id;
const message=(e:unknown)=>typeof e==='object'&&e!==null&&'message' in e?String(e.message):String(e);
async function decide(classroomId:string,file:string,records:ImportRecord[],commit:boolean,release=false):Promise<Decision[]>{
  if(!records.length)return [];
  const {data,error}=await (supabase as any).rpc('buklod_classroom_import_grade_rows_v1',{
    p_classroom_id:classroomId,p_file:file.slice(0,200),p_rows:records.map(({student_id,roster_member_id,item_id,score,maximum,version,sheet,row,column,attendance})=>
      ({student_id,roster_member_id,item_id,score,maximum,version,sheet,row,column,attendance})),p_commit:commit,p_release:release
  });
  if(error)throw error;
  if(!Array.isArray(data)||data.length!==records.length)throw new Error('Incomplete import decision response.');
  const keys = new Set(data.map(key));
  if(records.some(r=>!keys.has(key(r))))throw Error('Import identity changed. Preview again.');
  return data as Decision[];
}
export function ClassroomSmartGradeImport({classroomId,canRelease,onImported}:{classroomId:string;canRelease:boolean;onImported:()=>Promise<void>}){
  const {user}=useAuth();
  return <ImportSession key={(user?.id??'')+':'+classroomId+':'+canRelease} canRelease={canRelease} owner={user?.id??''} classroomId={classroomId} onImported={onImported}/>;
}
function ImportSession({owner,classroomId,canRelease,onImported}:{owner:string;classroomId:string;canRelease:boolean;onImported:()=>Promise<void>}){
  const {theme}=useClassroomTheme();
  const [term,setTerm]=useState('AUTO');
  const [preview,setPreview]=useState<Preview|null>(null);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const [page,setPage]=useState(0);
  const [confirm,setConfirm]=useState<'draft'|'release'|null>(null);
  const active=useRef(true),lock=useRef(false);
  useEffect(()=>{active.current=true;return()=>{active.current=false}},[]);
  const requireOwner=async()=>{
    if(!active.current||!owner||!classroomId)throw Error('Reopen the classroom.');
    const {data,error}=await supabase.auth.getUser();
    if(error||data.user?.id!==owner||!active.current)throw Error('Account changed. Reopen the classroom.');
  };
  const run=async(fn:()=>Promise<void>)=>{
    if(lock.current)return;
    lock.current=true;setBusy(true);setNotice('');
    try{await requireOwner();await fn()}catch(e){if(active.current)setNotice(message(e))}finally{lock.current=false;if(active.current)setBusy(false)}
  };
  const refreshPreview=async(source:Source,overrides:Record<string,string>)=>{
    setConfirm(null);
    const parsed=previewGradeRows(source.sheets,source.roster,source.items,term,overrides);
    if(source.skippedFormulas)parsed.issues.push({sheet:'Workbook',row:0,reason:source.skippedFormulas+' formula or error cells skipped. Use verified raw values.'});
    await requireOwner();
    const decisions=await decide(classroomId,source.file,parsed.records,false);
    if(active.current){setPage(0);setPreview({source,...parsed,decisions,overrides});}
  };
  const choose=()=>void run(async()=>{
    setPreview(null);setConfirm(null);
    const picked=await DocumentPicker.getDocumentAsync({type:['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.ms-excel','text/csv','application/vnd.openxmlformats-officedocument.wordprocessingml.document'],copyToCacheDirectory:true,multiple:false});
    if(picked.canceled||!picked.assets?.[0])return;
    const a=picked.assets[0];
    if(/\.doc$/i.test(a.name))throw Error('Convert legacy Word documents to a DOCX table before import.');
    if(!/\.(xlsx|xls|csv|docx)$/i.test(a.name))throw Error('Choose an Excel, CSV or DOCX table. Convert scans to a reviewed table first.');
    if(a.size&&a.size>2*1024*1024)throw Error('Split workbooks larger than 2 MB.');
    let buffer:ArrayBuffer;
    try{
      if(a.file)buffer=await a.file.arrayBuffer();
      else{const response=await fetch(a.uri);if(!response.ok)throw Error('Could not read workbook.');buffer=await response.arrayBuffer()}
    }finally{if(Platform.OS==='web'&&a.uri.startsWith('blob:'))URL.revokeObjectURL(a.uri)}
    if(buffer.byteLength>2*1024*1024)throw Error('Split workbooks larger than 2 MB.');
    let skippedFormulas=0;
    let sheets:{name:string;rows:unknown[][]}[];
    if(/\.docx$/i.test(a.name)){
      await requireOwner();
      const {data,error}=await supabase.functions.invoke('buklod-classroom-roster-import',{body:{mode:'grade_tables',classroom_id:classroomId,name:a.name,base64:encode(buffer)}});
      if(error)throw error;
      if(data?.error||!Array.isArray(data?.sheets))throw Error(data?.error||'Word preview unavailable.');
      sheets=data.sheets;
    }else{
      const XLSX=await import('xlsx');
      ({sheets,skippedFormulas}=readGradeWorkbook(XLSX,buffer,a.name));
    }
    await requireOwner();
    const [rosterRes,itemRes]=await Promise.all([
      (supabase as any).rpc('buklod_classroom_grade_import_roster_v1',{p_classroom_id:classroomId}),
      (supabase as any).rpc('buklod_classroom_grade_import_items_v1',{p_classroom_id:classroomId})
    ]);
    if(rosterRes.error)throw rosterRes.error;
    if(itemRes.error)throw itemRes.error;
    if(!Array.isArray(rosterRes.data)||!Array.isArray(itemRes.data)||rosterRes.data.length>=1000||itemRes.data.length>=1000)
      throw Error('Roster or grade items exceed safe preview limits.');
    await refreshPreview({file:a.name,owner,classroomId,sheets,roster:rosterRes.data,items:itemRes.data,skippedFormulas},{});
  });
  const commit=(release=false)=>void run(async()=>{
    if(release&&!canRelease)throw new Error('Grade release permission required.');
    if(!preview||preview.source.owner!==owner||preview.source.classroomId!==classroomId)throw Error('Preview expired.');
    setConfirm(null);
    const allowed=new Set(preview.decisions.filter(r=>r.decision==='NEW_DRAFT').map(key));
    const records=preview.records.filter(r=>allowed.has(key(r)));
    if(!records.length)throw Error('No new draft scores.');
    await requireOwner();
    const decisions=await decide(classroomId,preview.source.file,records,true,release);
    if(active.current){setPreview(null);setNotice(decisions.filter(d=>d.decision==='IMPORTED_DRAFT').length+' drafts saved · '+decisions.filter(d=>d.decision==='IMPORTED_RELEASED').length+' released · '+decisions.filter(d=>!['IMPORTED_DRAFT','IMPORTED_RELEASED'].includes(d.decision)).length+' skipped. Pending accounts retain drafts.');}
    await onImported();
  });
  const count=preview?.decisions.filter(r=>r.decision==='NEW_DRAFT').length??0;
  const pageSize=20;
  const pageCount=Math.max(1,Math.ceil(Math.max(preview?.records.length??0,preview?.issues.length??0)/pageSize));
  const button=(label:string,action:()=>void,disabled:boolean=false)=><Pressable accessibilityRole="button" disabled={busy||disabled} onPress={action} style={{padding:10,borderRadius:8,borderWidth:1,borderColor:theme.border,backgroundColor:theme.chip,opacity:(busy||disabled)?0.5:1}}><Text style={{color:theme.ink,fontWeight:'700'}}>{label}</Text></Pressable>;
  return <View style={{backgroundColor:theme.surfaceRaised,borderColor:theme.border,borderWidth:1,borderRadius:12,padding:12,gap:8}}>
    <Text style={{color:theme.ink,fontSize:16,fontWeight:'800'}}>Import Excel / Word grade records</Text>
    <Text style={{color:theme.muted}}>Match by student number or verified name. Use the existing item title, ID or mapped attendance date. Select a fallback period only for undated sheets. Select RLE for a separate clinical table. Pending accounts keep drafts.</Text>
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{terms.map(t=><View key={t}>{button((term===t?'✓ ':'')+t,()=>{setTerm(t);setPreview(null)})}</View>)}</View>
    {button(busy?'Working…':'Choose Excel / CSV / Word',choose)}
    {!!notice&&<Text accessibilityLiveRegion="polite" style={{color:theme.ink}}>{notice}</Text>}
    {preview&&<View style={{gap:6}}>
      <Text style={{color:theme.ink,fontWeight:'800'}}>{preview.source.file}</Text>
      <Text style={{color:theme.ink}}>{count} new drafts · {preview.decisions.filter(d=>d.decision==='UNCHANGED').length} unchanged · {preview.decisions.filter(d=>!['NEW_DRAFT','UNCHANGED'].includes(d.decision)).length} blocked · {preview.issues.length} parse issues</Text>
      <Text style={{color:theme.muted}}>{preview.duplicates} repeated scores excluded. Conflicts keep the existing record. Use the individual grade editor for an audited correction.</Text>
      {preview.mappings.slice(0,5).map(m=><View key={m.key} style={{gap:4}}>
        <Text style={{color:theme.ink,fontWeight:'700'}}>Choose the existing assessment for {m.label}</Text>
        {m.options.slice(0,12).map(item=><View key={item.id}>
          {button(item.term_key+' · '+item.title+' / '+item.points_possible,()=>void run(()=>refreshPreview(preview.source,{...preview.overrides,[m.key]:item.id})))}
        </View>)}
        {m.options.length>12&&<Text style={{color:theme.muted}}>Use the grade item ID in the source file for more choices.</Text>}
      </View>)}
      {preview.issues.slice(page*pageSize,(page+1)*pageSize).map((i,n)=><Text key={n} style={{color:theme.warning}}>{i.sheet} · row {i.row} · {i.reason}</Text>)}
      {preview.records.slice(page*pageSize,(page+1)*pageSize).map(r=>{
        const d=preview.decisions.find(decision=>key(decision)===key(r));
        return <Text key={key(r)} style={{color:theme.ink}}>{r.student_name} · {r.term_key} · {r.item_title} · {r.score}/{r.maximum} {r.attendance??''} · {d?.decision}
          {d?.existing!=null?' · existing '+d.existing+' '+d.status:''}{!r.student_id?' · pending account':''}</Text>;
      })}
      {pageCount>1&&<View style={{flexDirection:'row',alignItems:'center',gap:8}}>
        {button('Back',()=>setPage(page-1),page===0)}
        <Text style={{color:theme.ink}}>{page+1} / {pageCount}</Text>
        {button('Next',()=>setPage(page+1),page>=pageCount-1)}
      </View>}
      {confirm?<View style={{gap:6}}>
        <Text style={{color:theme.ink}}>{confirm==='release'?'Release new item scores to verified students only? Pending accounts keep drafts.':'Save these new scores as drafts?'} Existing grades and final releases stay unchanged.</Text>
        {button(confirm==='release'?'Confirm item release':'Confirm draft import',()=>commit(confirm==='release'),count===0||(confirm==='release'&&!canRelease))}
        {button('Cancel',()=>setConfirm(null))}
      </View>:<>
        {button('Save '+count+' new scores as drafts',()=>setConfirm('draft'),count===0)}
        {canRelease && button('Save and release reviewed item scores',()=>setConfirm('release'),count===0)}
      </>}
      {button('Clear preview',()=>setPreview(null))}
    </View>}
  </View>;
}
