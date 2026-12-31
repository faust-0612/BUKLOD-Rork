import {useState} from 'react';
import {Alert,Pressable,Text,TextInput,View} from 'react-native';
import {useClassroomTheme} from '@/hooks/useClassroomTheme';
import {supabase} from '@/lib/supabase';
type Source={batch_id:string;assessment_key:string;title:string;question_set_id:string|null;approved_rows:number;released_at:string};
type Category={id:string;term_key:string;name:string;weight_percent:number};
type Result={matched:number;imported:number;unchanged:number;issues:{source_grade_id:string;reason:string}[];ready:boolean;committed:boolean};
export function ClassroomQuickCheckReconcile({classroomId,categories,onSaved}:{classroomId:string;categories:Category[];onSaved:()=>Promise<void>}){
 const {theme}=useClassroomTheme();
 const [sources,setSources]=useState<Source[]|null>(null),[selected,setSelected]=useState<Source|null>(null);
 const [date,setDate]=useState(''),[category,setCategory]=useState(''),[result,setResult]=useState<Result|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const button=(label:string,press:()=>void,disabled=false)=><Pressable disabled={disabled||busy} onPress={press} style={{borderWidth:1,borderColor:theme.border,backgroundColor:theme.chip,borderRadius:8,padding:9,opacity:disabled||busy?0.5:1}}><Text style={{color:theme.ink,fontWeight:'700'}}>{label}</Text></Pressable>;
 const load=async()=>{if(busy)return;setBusy(true);setError('');try{const {data,error}=await (supabase as any).rpc('buklod_classroom_quickcheck_catalog_v1',{p_classroom_id:classroomId});if(error)throw error;setSources(data??[]);}catch(e:any){setError(e?.message??'Could not open Quick Check records.');}finally{setBusy(false);}};
 const reconcile=async(commit:boolean)=>{
  if(busy||!selected||!category||!/^\d{4}-\d{2}-\d{2}$/.test(date))return;
  setBusy(true);setError('');
  try{
   const {data,error}=await (supabase as any).rpc('buklod_classroom_quickcheck_reconcile_v1',{p_classroom_id:classroomId,p_batch_id:selected.batch_id,p_assessment_key:selected.assessment_key,p_category_id:category,p_occurred_on:date,p_commit:commit});
   if(error)throw error;setResult(data);
   if(commit&&data?.committed)await onSaved();
  }catch(e:any){setError(e?.message??'Quick Check reconciliation failed.');}finally{setBusy(false);}
 };
 return <View style={{padding:12,gap:7,backgroundColor:theme.surfaceRaised,borderWidth:1,borderColor:theme.border,borderRadius:12}}>
  <Text style={{color:theme.ink,fontSize:16,fontWeight:'800'}}>Quick Check reconciliation</Text>
  <Text style={{color:theme.muted}}>Only released, approved Quick Check records linked to this exact classroom can be reconciled. Confirm the actual assessment date and grading category. Existing scores are never silently overwritten.</Text>
  {button(busy?'Working…':'Load released Quick Check records',()=>void load())}
  {!!error&&<Text style={{color:theme.warning}}>{error}</Text>}
  {sources&&sources.length===0&&<Text style={{color:theme.muted}}>No released Quick Check records linked to this classroom.</Text>}
  {sources?.map(s=><View key={s.batch_id+':'+s.assessment_key}>{button((selected?.batch_id===s.batch_id&&selected.assessment_key===s.assessment_key?'✓ ':'')+s.title+' · '+s.approved_rows+' approved scores',()=>{setSelected(s);setResult(null)})}</View>)}
  {selected&&<>
    <TextInput value={date} onChangeText={v=>{setDate(v);setResult(null)}} placeholder="Actual assessment date YYYY-MM-DD" placeholderTextColor={theme.muted} style={{borderColor:theme.border,borderWidth:1,borderRadius:8,padding:9,color:theme.ink}}/>
    {categories.map(c=><View key={c.id}>{button((category===c.id?'✓ ':'')+c.term_key+' · '+c.name,()=>{setCategory(c.id);setResult(null)})}</View>)}
    {button('Preview reconciliation',()=>void reconcile(false),!category||!/^\d{4}-\d{2}-\d{2}$/.test(date))}
    {result&&<>
      <Text style={{color:theme.ink}}>Matched {result.matched} · imported {result.imported} · unchanged {result.unchanged} · issues {result.issues.length}</Text>
      {result.issues.slice(0,20).map((x,i)=><Text key={i} style={{color:theme.warning}}>{x.reason} · source {x.source_grade_id.slice(0,8)}</Text>)}
      {button('Reconcile approved scores',()=>Alert.alert('Reconcile Quick Check','Save new grades and release scores for verified linked students. Existing records remain unchanged.',[{text:'Cancel',style:'cancel'},{text:'Reconcile',onPress:()=>void reconcile(true)}]),!result.ready||result.committed)}
    </>}
  </>}
 </View>;
}
