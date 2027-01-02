import {useCallback,useEffect,useState} from 'react';
import {Alert,Pressable,Text,TextInput,View} from 'react-native';
import {useClassroomTheme} from '@/hooks/useClassroomTheme';
import {supabase} from '@/lib/supabase';
import {previewEditedGrade,type GradeField,type GradeTerm,type GradeCategory,type GradeRules} from '@/lib/education/smartGradeImport.mjs';

export function ClassroomFacultyGradeEditor({classroomId,studentId,finalStatus,terms,categories,rleWeight,rules,onSaved}:{classroomId:string;studentId:string;finalStatus:string;terms:GradeTerm[];categories:GradeCategory[];rleWeight:number;rules:GradeRules;onSaved:()=>Promise<void>}){
 const {theme}=useClassroomTheme();
 const [rows,setRows]=useState<GradeField[]>([]);
 const [selected,setSelected]=useState<string|null>(null);
 const [value,setValue]=useState('');
 const [reason,setReason]=useState('');
 const [busy,setBusy]=useState(false);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const blocked=finalStatus==='LOCKED'||finalStatus==='RELEASED';
 const load=useCallback(async()=>{
  setLoading(true);setError('');
  try{
   const {data,error}=await (supabase as any).rpc('buklod_classroom_faculty_grade_fields_v1',{p_classroom_id:classroomId,p_student_id:studentId});
   if(error)throw error;
   if(!Array.isArray(data)||data.length>=1000)throw Error('Grade list is incomplete; review classroom items.');
   setRows(data);
  }catch(e:any){setRows([]);setError(e?.message??'Could not load grade fields.')}
  finally{setLoading(false)}
 },[classroomId,studentId]);
 useEffect(()=>{void load()},[load]);
 const row=rows.find(r=>r.item_id===selected);
 const preview=previewEditedGrade(rows,terms,categories,rleWeight,row?{[row.item_id]:value}:{},rules);
 const valid=!!row&&/^\d+(?:\.\d+)?$/.test(value.trim())&&Number(value)<=Number(row.points_possible)&&reason.trim().length>=5;
 const save=async()=>{
  if(busy||blocked||!row?.editable||!valid)return;
  setBusy(true);
  try{
   const {error}=await (supabase as any).rpc('buklod_classroom_save_grade_field_v1',{p_classroom_id:classroomId,p_student_id:studentId,p_item_id:row.item_id,p_score:Number(value),p_expected_updated_at:row.updated_at??null,p_reason:reason.trim()});
   if(error)throw error;
   setSelected(null);setReason('');setValue('');
   await load();await onSaved();
  }catch(e:any){Alert.alert('Grade correction',e?.message??'Could not save correction. Refresh and try again.')}
  finally{setBusy(false)}
 };
 const button=(label:string,onPress:()=>void,disabled=false)=><Pressable disabled={disabled||busy} onPress={onPress} style={{padding:9,borderRadius:8,borderColor:theme.border,borderWidth:1,backgroundColor:theme.chip,opacity:disabled||busy?0.45:1}}><Text style={{color:theme.ink,fontWeight:'700'}}>{label}</Text></Pressable>;
 return <View style={{gap:8,padding:10,borderWidth:1,borderColor:theme.border,borderRadius:10,backgroundColor:theme.background}}>
  <Text style={{color:theme.ink,fontWeight:'800'}}>Individual grade viewer / editor</Text>
  {blocked&&<Text style={{color:theme.warning}}>Official final is protected. Reopen it using the release desk before changing item scores.</Text>}
  {loading?<Text style={{color:theme.muted}}>Loading grade fields…</Text>:!!error?<><Text style={{color:theme.warning}}>{error}</Text>{button('Retry',()=>void load())}</>:<>
   {rows.map(r=><View key={r.item_id} style={{borderBottomWidth:1,borderColor:theme.border,paddingVertical:8,gap:6}}>
    <Text style={{color:theme.ink,fontWeight:'700'}}>{r.source_ref==='classroom:rle:final:v1'?'RLE':r.term_key} · {r.title}</Text>
    <Text style={{color:theme.muted}}>{r.score==null?'—':String(r.score)} / {r.points_possible} · {r.status??'NOT GRADED'} · {r.source_system}</Text>
    {r.override_score!=null&&<Text style={{color:theme.muted}}>Original source: {r.original_score} · Faculty adjustment: {r.override_score} · {r.override_reason}</Text>}
    {selected===r.item_id?<View style={{gap:6}}>
      <TextInput accessibilityLabel="Score" value={value} onChangeText={setValue} keyboardType="decimal-pad" editable={!busy} style={{color:theme.ink,borderColor:theme.border,borderWidth:1,borderRadius:8,padding:8}}/>
      <TextInput accessibilityLabel="Correction reason" placeholder="Correction reason" placeholderTextColor={theme.muted} value={reason} onChangeText={setReason} editable={!busy} style={{color:theme.ink,borderColor:theme.border,borderWidth:1,borderRadius:8,padding:8}}/>
      <Text style={{color:theme.ink}}>Projected current grade: {preview.current==null?'—':preview.current.toFixed(2)} · Projected final: {preview.final==null?'Incomplete':preview.final.toFixed(2)}</Text>
      <Text style={{color:theme.muted}}>Preview only until saved. Saving releases this item correction to the student and recomputes a draft final when complete. For synchronized Quiz/Attendance, the original source score remains intact.</Text>
      {button('Release correction & recompute',()=>void save(),!valid||blocked)}
      {button('Cancel edit',()=>{setSelected(null);setValue('');setReason('')})}
    </View>:r.editable?button('Edit score',()=>{setSelected(r.item_id);setValue(r.score==null?'':String(r.score));setReason('')},blocked):<Text style={{color:theme.muted}}>Read-only: locked or managed by its original source.</Text>}
   </View>)}
   {rows.length===0&&<Text style={{color:theme.muted}}>No grade items configured yet.</Text>}
  </>}
 </View>;
}
