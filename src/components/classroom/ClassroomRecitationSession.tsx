import {useCallback,useEffect,useRef,useState} from 'react';
import {Alert,Pressable,Text,TextInput,View} from 'react-native';
import {useFocusEffect} from 'expo-router';
import {supabase} from '@/lib/supabase';
type Session={id:string;title:string;points_possible:number;term_key:string;occurred_at:string};
type Queue={student_id:string;name:string;joined_at:string;graded_at:string|null;score:number|null};
type Category={id:string;name:string;term_key?:string;category_type?:string};
export function ClassroomRecitationSession({classroomId,faculty,categories}:{classroomId:string;faculty:boolean;categories:Category[]}){
 const [state,setState]=useState<{session:Session|null;queue:Queue[]}>({session:null,queue:[]});
 const [busy,setBusy]=useState(false),[title,setTitle]=useState('Recitation'),[max,setMax]=useState('10'),[category,setCategory]=useState('');
 const [scores,setScores]=useState<Record<string,string>>({}),[error,setError]=useState('');
 const lock=useRef(false),focused=useRef(false),version=useRef(0);
 const load=useCallback(async()=>{
  const token=++version.current;
  const {data,error}=await (supabase as any).rpc('buklod_classroom_recitation_state_v1',{p_classroom_id:classroomId});
  if(!focused.current||token!==version.current)return;
  if(error){setError(error.message);return;}setError('');setState(data??{session:null,queue:[]});
 },[classroomId]);
 useFocusEffect(useCallback(()=>{
  if(!classroomId)return;focused.current=true;void load();
  const channel=supabase.channel('classroom-recitation-'+classroomId).on('postgres_changes',{event:'*',schema:'public',table:'buklod_classroom_recitation_queue',filter:'classroom_id=eq.'+classroomId},()=>void load()).subscribe();
  return()=>{focused.current=false;++version.current;void supabase.removeChannel(channel);};
 },[classroomId,load]));
 useEffect(()=>{setScores({});},[state.session?.id]);
 const action=async(name:string,args:Record<string,unknown>)=>{
  if(lock.current)return;lock.current=true;setBusy(true);
  try{const {error}=await (supabase as any).rpc(name,{p_classroom_id:classroomId,...args});if(error)throw error;await load();}
  catch(e:any){Alert.alert('Recitation',e?.message??'Action failed. Refresh and try again.');}
  finally{lock.current=false;setBusy(false);}
 };
 const button=(label:string,onPress:()=>void,disabled=false)=><Pressable disabled={busy||disabled} onPress={onPress} style={{padding:10,borderRadius:8,backgroundColor:'#e5efe8',opacity:busy||disabled?0.45:1}}><Text style={{color:'#20432e',fontWeight:'700'}}>{label}</Text></Pressable>;
 const field={borderColor:'#bac9bd',borderWidth:1,borderRadius:8,padding:8,color:'#20432e',backgroundColor:'#fff'};
 const session=state.session;
 return <View style={{gap:8,padding:12,backgroundColor:'#fff',borderColor:'#d2dfd5',borderWidth:1,borderRadius:12}}>
  <Text style={{color:'#20432e',fontWeight:'800',fontSize:17}}>Recitation session</Text>
  {!!error&&<Text style={{color:'#9e371c'}}>{error}</Text>}
  {button('Refresh session',()=>void load())}
  {!session?faculty?<View style={{gap:6}}>
    <TextInput style={field} value={title} onChangeText={setTitle} placeholder="Session title"/>
    <TextInput style={field} value={max} onChangeText={setMax} keyboardType="decimal-pad" placeholder="Maximum score"/>
    <Text style={{color:'#20432e'}}>Select the Participation category for today's grading period:</Text>
    {categories.filter(c=>c.category_type==='PARTICIPATION').map(c=><View key={c.id}>{button((category===c.id?'✓ ':'')+(c.term_key??'')+' · '+c.name,()=>setCategory(c.id))}</View>)}
    {button('Open live recitation',()=>void action('buklod_classroom_recitation_open_v1',{p_title:title.trim(),p_max:Number(max),p_category_id:category}),!category||!title.trim()||!max.trim()||!Number.isFinite(Number(max))||Number(max)<=0)}
  </View>:<Text style={{color:'#526d59'}}>No active recitation. Refresh when your faculty opens a session.</Text>:<>
    <Text style={{color:'#20432e',fontWeight:'700'}}>{session.title} · {session.term_key} · {session.points_possible} points</Text>
    {faculty?<>
      <Text style={{color:'#526d59'}}>{state.queue.length} student(s) joined · {state.queue.filter(q=>q.graded_at).length} graded</Text>
      {state.queue.map(q=><View key={q.student_id} style={{gap:5,paddingVertical:7,borderBottomColor:'#d2dfd5',borderBottomWidth:1}}>
       <Text style={{color:'#20432e',fontWeight:'700'}}>{q.name}</Text>
       {q.graded_at?<Text style={{color:'#27663a'}}>Released: {q.score} / {session.points_possible}</Text>:<>
        <TextInput style={field} keyboardType="decimal-pad" value={scores[q.student_id]??''} onChangeText={v=>setScores(old=>({...old,[q.student_id]:v}))} placeholder="Recitation score"/>
        {button('Save & release grade',()=>void action('buklod_classroom_recitation_grade_v1',{p_item_id:session.id,p_student_id:q.student_id,p_score:Number(scores[q.student_id])}),!/^\d+(?:\.\d+)?$/.test((scores[q.student_id]??'').trim())||Number(scores[q.student_id])>Number(session.points_possible))}
       </>}
      </View>)}
      {button('Close session',()=>Alert.alert('Close recitation','Ungraded students will remain without a score; no automatic zero.',[{text:'Cancel',style:'cancel'},{text:'Close',onPress:()=>void action('buklod_classroom_recitation_close_v1',{p_item_id:session.id})}]))}
    </>:state.queue.length?<Text style={{color:'#20432e'}}>{state.queue[0].graded_at?'Your grade: '+state.queue[0].score+' / '+session.points_possible:'Joined. Wait for your faculty to grade your recitation.'}</Text>:button('Join recitation',()=>void action('buklod_classroom_recitation_join_v1',{p_item_id:session.id}))}
  </>}
 </View>;
}
