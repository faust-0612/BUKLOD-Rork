import { useEffect, useRef, useState } from 'react';
import { Alert, Platform, Pressable, Text, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { encode } from 'base64-arraybuffer';
import { useAuth } from '@/providers/AuthProvider';
import { useClassroomTheme } from '@/hooks/useClassroomTheme';
import { supabase } from '@/lib/supabase';
import { previewGradeRows, type ImportRecord, type ImportIssue, type ImportStudent, type ImportItem } from '@/lib/education/smartGradeImport.mjs';

type Decision = {student_id:string|null;roster_member_id:string|null;item_id:string;decision:string};
type Preview = {file:string;owner:string;classroomId:string;records:ImportRecord[];issues:ImportIssue[];decisions:Decision[]};
const terms=['AUTO','PRELIM','MIDTERM','SEMIFINALS','FINALS','RLE'];
const key=(r:{student_id:string|null;roster_member_id:string|null;item_id:string})=>(r.roster_member_id||r.student_id)+':'+r.item_id;
const message=(e:unknown)=>typeof e==='object'&&e!==null&&'message' in e?String(e.message):String(e);
async function decide(classroomId:string,file:string,records:ImportRecord[],commit:boolean,release=false):Promise<Decision[]>{
  if(!records.length)return [];
  const {data,error}=await (supabase as any).rpc('buklod_classroom_import_grade_rows_v1',{
    p_classroom_id:classroomId,p_file:file.slice(0,200),p_rows:records.map(({student_id,roster_member_id,item_id,score,sheet,row})=>({student_id,roster_member_id,item_id,score,sheet,row})),p_commit:commit,p_release:release
  });
  if(error)throw error;
  if(!Array.isArray(data)||data.length!==records.length)throw new Error('Incomplete import decision response.');
  return data as Decision[];
}
export function ClassroomSmartGradeImport({classroomId,onImported}:{classroomId:string;onImported:()=>Promise<void>}){
  const {user}=useAuth();
  return <ImportSession key={(user?.id??'')+':'+classroomId} owner={user?.id??''} classroomId={classroomId} onImported={onImported}/>;
}
function ImportSession({owner,classroomId,onImported}:{owner:string;classroomId:string;onImported:()=>Promise<void>}){
  const {theme}=useClassroomTheme();
  const [term,setTerm]=useState('AUTO');
  const [preview,setPreview]=useState<Preview|null>(null);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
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
  const choose=()=>void run(async()=>{
    setPreview(null);
    const picked=await DocumentPicker.getDocumentAsync({type:['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.ms-excel','text/csv','application/vnd.openxmlformats-officedocument.wordprocessingml.document'],copyToCacheDirectory:true,multiple:false});
    if(picked.canceled||!picked.assets?.[0])return;
    const a=picked.assets[0];
    if(!/\.(xlsx|xls|csv|docx)$/i.test(a.name))throw Error('Choose an Excel, CSV or DOCX grade record.');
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
    const wb=XLSX.read(buffer,{type:'array',sheetRows:501,cellFormula:true,cellHTML:false,cellNF:true});
    if(wb.SheetNames.length>10)throw Error('Split workbooks with more than 10 sheets.');
    sheets=wb.SheetNames.map(name=>{
      const sheet=wb.Sheets[name];
      const fullRef=String(sheet['!fullref']||sheet['!ref']||'A1');
      const range=XLSX.utils.decode_range(fullRef);
      if(range.e.r>=500||range.e.c>=100)throw Error('Split sheet '+name+' to at most 500 rows and 100 columns.');
      // Never consume cached formula values as raw grades.
      for(const cell of Object.keys(sheet)){
        if(cell.startsWith('!'))continue;
        if(sheet[cell]?.f){delete sheet[cell];skippedFormulas++;continue;}
        const value=sheet[cell];
        if(value?.t==='n'&&typeof value.z==='string'&&value.z.includes('%')){
          sheet[cell]={t:'s',v:String(Number((Number(value.v)*100).toFixed(6)))+'%'};
        }
      }
      const rows=XLSX.utils.sheet_to_json<unknown[]>(sheet,{header:1,raw:true,defval:null,blankrows:true,range:{s:{r:0,c:0},e:range.e}});
      return {name,rows};
    });
    }
    await requireOwner();
    const [rosterRes,itemRes,categoryRes,classRes]=await Promise.all([
      (supabase as any).rpc('buklod_classroom_grade_import_roster_v1',{p_classroom_id:classroomId}),
      supabase.from('buklod_education_grade_items').select('id,title,points_possible,term_key,category_id,source_ref').eq('classroom_id',classroomId).limit(1000),
      supabase.from('buklod_education_grade_categories').select('id,category_type,name,weight_percent,term_key').eq('classroom_id',classroomId).limit(1000),
      (supabase as any).from('buklod_education_classrooms').select('rle_weight_percent').eq('id',classroomId).single()
    ]);
    if(rosterRes.error)throw rosterRes.error;if(itemRes.error)throw itemRes.error;if(categoryRes.error)throw categoryRes.error;if(classRes.error)throw classRes.error;
    if(!Array.isArray(rosterRes.data)||!Array.isArray(itemRes.data)||rosterRes.data.length>=1000||itemRes.data.length>=1000)throw Error('Roster or grade items exceed safe preview limits.');
    const categories=new Map((categoryRes.data??[]).map(c=>[c.id,c]));
    const items=(itemRes.data??[]).map(i=>({...i,category_type:i.category_id?categories.get(i.category_id)?.category_type:null,category_weight:i.source_ref==='classroom:rle:final:v1'?Number(classRes.data?.rle_weight_percent):i.category_id?categories.get(i.category_id)?.weight_percent:null}));
    const parsed=previewGradeRows(sheets,rosterRes.data as ImportStudent[],items as ImportItem[],term);
    if(skippedFormulas)parsed.issues.push({sheet:'Workbook',row:0,reason:skippedFormulas+' formula cells ignored; use verified raw values.'});
    const decisions=await decide(classroomId,a.name,parsed.records,false);
    if(active.current)setPreview({file:a.name,owner,classroomId,...parsed,decisions});
  });
  const commit=(release=false)=>void run(async()=>{
    if(!preview||preview.owner!==owner||preview.classroomId!==classroomId)throw Error('Preview expired.');
    const allowed=new Set(preview.decisions.filter(r=>r.decision==='NEW_DRAFT').map(key));
    const records=preview.records.filter(r=>allowed.has(key(r)));
    if(!records.length)throw Error('No new draft scores.');
    await requireOwner();
    const decisions=await decide(classroomId,preview.file,records,true,release);
    if(active.current){setPreview(null);setNotice(decisions.filter(d=>d.decision==='IMPORTED_DRAFT').length+' drafts saved · '+decisions.filter(d=>d.decision==='IMPORTED_RELEASED').length+' released · '+decisions.filter(d=>!['IMPORTED_DRAFT','IMPORTED_RELEASED'].includes(d.decision)).length+' skipped. Pending accounts retain drafts.');}
    await onImported();
  });
  const count=preview?.decisions.filter(r=>r.decision==='NEW_DRAFT').length??0;
  const button=(label:string,action:()=>void,disabled:boolean=false)=><Pressable accessibilityRole="button" disabled={busy||disabled} onPress={action} style={{padding:10,borderRadius:8,borderWidth:1,borderColor:theme.border,backgroundColor:theme.chip,opacity:(busy||disabled)?0.5:1}}><Text style={{color:theme.ink,fontWeight:'700'}}>{label}</Text></Pressable>;
  return <View style={{backgroundColor:theme.surfaceRaised,borderColor:theme.border,borderWidth:1,borderRadius:12,padding:12,gap:8}}>
    <Text style={{color:theme.ink,fontSize:16,fontWeight:'800'}}>Import Excel / Word grade records</Text>
    <Text style={{color:theme.muted}}>Auto detects Prelim, Midterm, Semi and Finals from worksheet, Word table headings and assessment names. Period exams use configured Major Exam categories and their existing weights. Choose a fallback term only when a sheet has no term. Select RLE for a separate final clinical grade (already equivalent, 0–100). Existing source-owned scores remain unchanged. Pending student accounts retain draft grades on the official roster identity.</Text>
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{terms.map(t=><View key={t}>{button((term===t?'✓ ':'')+t,()=>{setTerm(t);setPreview(null)})}</View>)}</View>
    {button(busy?'Working…':'Choose Excel / CSV / Word',choose)}
    {!!notice&&<Text accessibilityLiveRegion="polite" style={{color:theme.ink}}>{notice}</Text>}
    {preview&&<View style={{gap:6}}>
      <Text style={{color:theme.ink,fontWeight:'800'}}>{preview.file}</Text>
      <Text style={{color:theme.ink}}>{count} new drafts · {preview.decisions.filter(d=>d.decision==='UNCHANGED').length} unchanged · {preview.decisions.filter(d=>!['NEW_DRAFT','UNCHANGED'].includes(d.decision)).length} blocked · {preview.issues.length} parse issues</Text>
      {preview.issues.slice(0,20).map((i,n)=><Text key={n} style={{color:theme.warning}}>{i.sheet}:{i.row} — {i.reason}</Text>)}
      {preview.issues.length>20&&<Text style={{color:theme.muted}}>Showing first 20 parse issues; other issue rows are excluded.</Text>}
      {preview.records.slice(0,30).map(r=><Text key={key(r)} style={{color:theme.ink}}>{r.student_name} · {r.term_key} · {r.item_title}: {r.score} · {preview.decisions.find(d=>key(d)===key(r))?.decision}</Text>)}
      {preview.records.length>30&&<Text style={{color:theme.muted}}>Showing first 30 matched scores. All blocked scores are skipped.</Text>}
      {button('Save '+count+' new scores as drafts',()=>Alert.alert('Import reviewed scores','Save only new draft scores? Existing records will not be modified.',[{text:'Cancel',style:'cancel'},{text:'Save drafts',onPress:()=>commit(false)}]),count===0)}
      {button('Save and release '+count+' reviewed scores',()=>Alert.alert('Release reviewed scores','Release only newly imported scores for verified linked students. Pending accounts remain drafts; existing scores and final grades stay unchanged.',[{text:'Cancel',style:'cancel'},{text:'Save and release',onPress:()=>commit(true)}]),count===0)}
      {button('Clear preview',()=>setPreview(null))}
    </View>}
  </View>;
}
