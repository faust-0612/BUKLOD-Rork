import React,{useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {
 ActivityIndicator,Linking,Pressable,ScrollView,StyleSheet,Text,TextInput,View,
} from 'react-native';
import {MaterialCommunityIcons} from '@expo/vector-icons';
import {router,useLocalSearchParams} from 'expo-router';
import {useAuth} from '@/providers/AuthProvider';
import BuklodSaliksikResearchLab from '@/components/BuklodSaliksikResearchLab';
import {buildSaliksikLearningPaths} from '@/lib/faithStudyJourney.mjs';
import {
 saliksikCatalog,saliksikDetail,saliksikBegin,saliksikSubmit,
 saliksikMasterSubmit,saliksikMasterStatus,saliksikRequestCompleteManuscript,
 saliksikAutoAssessMaster,
 type SaliksikMasterSubmission,
 type SaliksikInvestigation,type SaliksikDetail,
 type SaliksikSession,type SaliksikResult,
} from '@/lib/saliksikClient';

const green='#19593C';
const errorText=(e:unknown)=>e instanceof Error?e.message:String(e);
const nameOf=(s:string)=>({
 understanding:'Understanding',evidence:'Biblical Evidence',
 context:'Context & Interpretation',reasoning:'Critical Reasoning',transfer:'Knowledge Transfer',
} as Record<string,string>)[s]??s;
export default function SaliksikInvestigationScreen(){
 const params=useLocalSearchParams<{scopeId?:string|string[]}>();
 const scopeId=typeof params.scopeId==='string'?params.scopeId:'';
 const {user,loading}=useAuth();
 if(loading)return <ActivityIndicator color={green}/>;
 const unavailable=process.env.EXPO_PUBLIC_SALIKSIK_ENABLED!=='true'
  ? 'SALIKSIK is not enabled in this release.'
  : !user?.id ? 'Sign in to open SALIKSIK.'
  : !scopeId ? 'Open SALIKSIK from an active Cluster Home.' : '';
 if(unavailable)return <View style={styles.content}><Text>{unavailable}</Text>
  <Pressable accessibilityRole="button" onPress={()=>router.back()}><Text>Back</Text></Pressable>
 </View>;
 return <MemberInvestigations key={JSON.stringify([user?.id,scopeId])} scopeId={scopeId}/>;
}
function MemberInvestigations({scopeId}:{scopeId:string}){
 const [catalog,setCatalog]=useState<SaliksikInvestigation[]>([]);
 const [expandedPaths,setExpandedPaths]=useState<Record<string,boolean>>({});
 const [detail,setDetail]=useState<SaliksikDetail|null>(null);
 const [session,setSession]=useState<SaliksikSession|null>(null);
 const [answers,setAnswers]=useState<number[]>([]);
 const [result,setResult]=useState<SaliksikResult|null>(null);
 const [masterAnswers,setMasterAnswers]=useState<string[]>(['','','']);
 const [masterStatus,setMasterStatus]=useState<SaliksikMasterSubmission|null>(null);
 const [busy,setBusy]=useState(false);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const active=useRef(true),submitLock=useRef(false),epoch=useRef(0);
 const load=useCallback(async()=>{
  if(!active.current)return;
  const current=++epoch.current;
  setLoading(true);setError('');
  try{
   const items=await saliksikCatalog(scopeId);
   if(active.current&&current===epoch.current)setCatalog(items);
  }catch(e){if(active.current&&current===epoch.current)setError(errorText(e));}
  finally{if(active.current&&current===epoch.current)setLoading(false);}
 },[scopeId]);
 useLayoutEffect(()=>{active.current=true;return()=>{active.current=false;epoch.current++;};},[]);
 useEffect(()=>{void load();},[load]);
 const open=async(item:SaliksikInvestigation)=>{
  if(!active.current||busy)return;
  setBusy(true);setError('');setSession(null);setResult(null);setMasterStatus(null);
  setMasterAnswers(['','','']);
  try{
   const next=await saliksikDetail(scopeId,item.id);
   if(!active.current)return;
   if(!next?.id)throw new Error('Investigation is not available yet.');
   if(next.tier==='master')setMasterStatus(await saliksikMasterStatus(next.id));
   setDetail(next);
  }catch(e){setError(errorText(e));}finally{setBusy(false);}
 };
 const start=async()=>{
  if(!active.current||!detail?.id||busy)return;
  setBusy(true);setError('');setResult(null);
  try{
   const data=await saliksikBegin(scopeId,detail.id);
   if(data.completed){setResult({ok:true,passed:true,score:100,points:0,competencies:{},reason:'already_completed'});setSession(null);}
   else if(data.attempt_id && data.questions?.length){
    setSession(data);setAnswers(Array(data.questions.length).fill(-1));
   }else throw new Error('Question bank is not available.');
  }catch(e){setError(errorText(e));}finally{setBusy(false);}
 };
 const submit=async()=>{
  if(!active.current||!session?.attempt_id||busy||submitLock.current)return;
  if(answers.length!==session.questions?.length||answers.some(a=>a<0)){
   setError('Sagutan muna ang lahat ng tanong.');return;
  }
  submitLock.current=true;setBusy(true);setError('');
  try{
   const graded=await saliksikSubmit(session.attempt_id,answers);
   if(!graded?.ok)throw new Error('Assessment was not confirmed by the server.');
   setResult(graded);
   setSession(null);
   await load();
  }catch(e){setError(errorText(e));}
  finally{setBusy(false);submitLock.current=false;}
 };
 const submitMaster=async()=>{
  if(!active.current||!detail?.id||busy)return;
  setBusy(true);setError('');
  try{
   const receipt=await saliksikMasterSubmit(scopeId,detail.id,masterAnswers);
   if(!active.current)return;
   if(!receipt?.pending&&!receipt?.completed)throw new Error('Submission not confirmed');
   setMasterAnswers(['','','']);
   const sourceMode=catalog.find(x=>x.id===detail.id)?.source_mode;
   if(receipt.pending&&receipt.submission_id&&sourceMode==='CANONICAL_BIBLE_CORPUS'){
    try{await saliksikAutoAssessMaster(receipt.submission_id);}
    catch{/* private submission stays pending and can be automatically retried */}
   }
   if(!active.current)return;
   setMasterStatus(await saliksikMasterStatus(detail.id));
   await load();
  }catch(e){setError(errorText(e));}
  finally{setBusy(false);}
 };
 const refreshMaster=async()=>{
  if(!active.current||!detail?.id||busy)return;
  setBusy(true);setError('');
  try{
   const existing=await saliksikMasterStatus(detail.id);
   if(!active.current)return;
   if(existing?.status==='pending'&&catalog.find(x=>x.id===detail.id)?.source_mode==='CANONICAL_BIBLE_CORPUS'){
    try{await saliksikAutoAssessMaster(existing.id);}
    catch{setError('Automatic verification unavailable. Submission remains saved for retry.');}
   }
   if(!active.current)return;
   setMasterStatus(await saliksikMasterStatus(detail.id));
   await load();
  }
  catch(e){setError(errorText(e));}finally{setBusy(false);}
 };
 const close=()=>{setDetail(null);setSession(null);setResult(null);setMasterStatus(null);setMasterAnswers(['','','']);setAnswers([]);setError('');};
 const downloadManuscript=async(collectionId:string)=>{
  if(!active.current||busy)return;
  // Also check the current collection at the action boundary. A deep link
  // or stale button cannot ask for a receipt on an incomplete collection.
  const path=collectionProgress.find(item=>item.id===collectionId);
  const entries=path?.entries??[];
  if(!path?.unlocked || !(entries.length===9&&entries.every(x=>x.completed)))return;
  setBusy(true);setError('');
  try{
   const receipt=await saliksikRequestCompleteManuscript(collectionId);
   if(!active.current)return;
   await Linking.openURL(receipt.download_url);
  }catch(e){setError(errorText(e));}finally{setBusy(false);}
 };
 // Display only; SQL rechecks final immutable nine-part series.
 const collectionProgress=buildSaliksikLearningPaths(catalog);
 const current=catalog.find(x=>x.id===detail?.id);
 const currentPath=collectionProgress.find(path=>path.id===current?.collection_id);
 const currentStep=currentPath&&current?currentPath.entries.findIndex(x=>x.id===current.id)+1:0;
 const masterReady=Boolean(currentPath?.masterReady);
 const guidedInstruction=detail?.tier==='discover'
   ? 'Basahin muna ang passage at kilalanin kung ano talaga ang sinasabi nito, bago suriin ang interpretasyon.'
   : detail?.tier==='investigate'
   ? 'Balikan ang konteksto. Ikumpara ang mga posibleng paliwanag at piliin ang suportado ng teksto.'
   : 'Bumuo ng sariling sagot sa research question, na may tiyak na biblical evidence, counterargument at aplikasyon.';
 const remediation:Record<string,string>={
  understanding:'Read the main thesis in short sections and explain each in your own words.',
  evidence:'Open the cited Bible passages and check whether each claim follows the text.',
  context:'Read the surrounding chapter, then compare the passage and the authors interpretation.',
  reasoning:'Explain the main argument and one strong objection with cited evidence.',
  transfer:'Apply the same principle to an unfamiliar scenario without copying earlier answers.',
 };
 const focus=Object.entries(result?.competencies??{}).filter(([key,value])=>
  value<(['evidence','context','reasoning'].includes(key)?70:60)).map(([key])=>key);
 const pending=session?.questions??[];
 return <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
  <Pressable accessibilityRole="button" onPress={()=>{if(detail)close();else router.back();}} style={styles.back}>
   <MaterialCommunityIcons name="chevron-left" color={green} size={22}/>
   <Text style={styles.backText}>{detail?'All investigations':'Cluster Home'}</Text>
  </Pressable>
  <Text style={styles.kicker}>BUKLOD • SALIKSIK</Text>
  <Text style={styles.title}>{detail?.title??'Tuklasin. Suriin. Unawain.'}</Text>
  <Text style={styles.sub}>{detail?.summary??'Interactive Biblical investigations with evidence-based, adaptive comprehension.'}</Text>
  {error?<View style={styles.error}><Text style={styles.errorText}>{error}</Text>
    <Pressable onPress={()=>void load()}><Text style={styles.link}>RETRY</Text></Pressable></View>:null}
  {loading?<ActivityIndicator color={green}/>:null}
  {!detail?<View style={styles.stack}>
    <BuklodSaliksikResearchLab scopeId={scopeId} onPublished={load}/>
   {!loading&&catalog.length===0?<View style={styles.card}>
     <MaterialCommunityIcons name="book-clock-outline" size={27} color={green}/>
     <Text style={styles.cardTitle}>Wala pang available na investigation.</Text>
     <Text style={styles.small}>Hindi pa nailalathala o na-activate ang SALIKSIK. Ipapakita ang mga verified investigations kapag ready na.</Text>
   </View>:null}
   {collectionProgress.map(progress=><View key={'manuscript-'+progress.id} style={styles.card}>
     <Text style={styles.tier}>{progress.canonical?'RESEARCH QUESTION':'STUDY THEME'}</Text>
     <Text style={styles.cardTitle}>{progress.title}</Text>
     <Text style={styles.small}>{progress.done} of 9 verified investigations · Tuklasin → Suriin → Unawain</Text>
     {progress.next?<Pressable accessibilityRole="button" accessibilityLabel={'Continue research: '+progress.next.title}
      disabled={busy} style={styles.primary} onPress={()=>void open(progress.next!)}>
      <Text style={styles.primaryText}>CONTINUE • STEP {progress.entries.indexOf(progress.next)+1}</Text>
      <Text style={styles.nextTitle}>{progress.next.title}</Text>
     </Pressable>:null}
     <Pressable accessibilityRole="button" accessibilityState={{expanded:Boolean(expandedPaths[progress.id])}}
      onPress={()=>setExpandedPaths(old=>({...old,[progress.id]:!old[progress.id]}))}
      style={styles.secondary}>
      <Text style={styles.secondaryText}>{expandedPaths[progress.id]?'HIDE ALL INVESTIGATIONS':'VIEW ALL INVESTIGATIONS'}</Text>
     </Pressable>
     {expandedPaths[progress.id]&&progress.entries.map((item,index)=><Pressable key={item.id}
      style={styles.step} accessibilityRole="button" disabled={busy} onPress={()=>void open(item)}>
      <View style={styles.cardTop}>
       <Text style={styles.tier}>STEP {index+1} · {item.tier.toUpperCase()} • +{item.points} points</Text>
       <MaterialCommunityIcons name={item.completed?'check-decagram':item.tier==='master'&&!progress.masterReady?'lock-outline':'arrow-right'} size={22} color={green}/>
      </View>
      <Text style={styles.questionTitle}>{item.title}</Text>
      <Text style={styles.small}>{item.summary}</Text>
      <Text style={styles.hint}>{item.completed?'Completed • Points already verified':item.tier==='master'&&!progress.masterReady?'Study preview · complete the 8 objective investigations before submission':'Open investigation'}</Text>
     </Pressable>)}
     <View style={styles.note}>
      <View style={styles.cardTop}>
       <Text style={styles.tier}>COMPLETE MANUSCRIPT</Text>
       <MaterialCommunityIcons name={progress.unlocked?'file-download-outline':'lock-outline'} color={green} size={24}/>
      </View>
      <Text style={styles.small}>{progress.unlocked
       ? 'Unlocked: original manuscript when redistribution is authorized, or the complete published study manuscript.'
       : 'Complete all nine investigations to download. No Points claim is required.'}</Text>
      <Pressable accessibilityRole="button"
       accessibilityLabel={'Download complete manuscript: '+progress.title}
       accessibilityState={{disabled:!progress.unlocked||busy}}
       disabled={!progress.unlocked||busy}
       style={[styles.primary,(!progress.unlocked||busy)&&styles.disabled]}
       onPress={()=>void downloadManuscript(progress.id)}>
       <Text style={styles.primaryText}>{progress.unlocked?'DOWNLOAD COMPLETE MANUSCRIPT':'COMPLETE ALL 9 TO UNLOCK'}</Text>
      </Pressable>
     </View>
    </View>)}
  </View>:null}
  {detail&&!session&&!result?<View style={styles.card}>
   {currentPath?<View style={styles.note}>
    <Text style={styles.tier}>{currentPath.canonical?'RESEARCH QUESTION':'STUDY THEME'}</Text>
    <Text style={styles.questionTitle}>{currentPath.title}</Text>
    <Text style={styles.small}>Step {currentStep} of {currentPath.entries.length}</Text>
   </View>:null}
   <Text style={styles.tier}>STUDY BEFORE ASSESSMENT</Text>
   <Text style={styles.noteText}>{guidedInstruction}</Text>
   <Text selectable style={styles.lesson}>{detail.lesson_text}</Text>
   <Text style={styles.small}>Bible references: {(detail.scripture_refs??[]).join(' • ')||'Consult the cited source'}</Text>
   <View style={styles.note}><Text style={styles.noteText}>{detail.author_disclosure}</Text></View>
   <Text style={styles.small}>Earned rewards are pending until claimed through BUKLOD Points. No points for merely opening content or agreeing with the author.</Text>
   {detail.tier==='master'?<>
    <Text style={styles.cardTitle}>WRITTEN MASTER ASSESSMENT • +35 Points</Text>
    <Text style={styles.small}>Unlock by passing all eight objective investigations. Write your own reasoning and specific Bible references. For canonical-source research, two independent automatic assessors verify passages and score all five competencies. Unsupported or disputed research is returned for revision without credit.</Text>
    {masterStatus?<View style={styles.note}>
      <Text style={styles.noteText}>Last submission: {masterStatus.status.toUpperCase()}
      {masterStatus.score!==null?' • '+masterStatus.score+'/100':''}</Text>
      {masterStatus.feedback?<Text style={styles.noteText}>Reviewer feedback: {masterStatus.feedback}</Text>:null}
    </View>:null}
    {!masterReady&&!masterStatus?.id&&!current?.completed?<Text style={styles.hint}>Study preview. Complete the 8 objective investigations first.</Text>:masterStatus?.status==='pending'||current?.completed?
      <Text style={styles.hint}>{current?.completed?'Written mastery verified. Claim your earned points in BUKLOD Points.':'Submission saved; automatic verification can be retried.'}</Text>:
      <>
       {[
        '1. State your thesis and substantiate it with exact passages and their context.',
        '2. Explain a strong counterargument fairly, then respond using evidence and reasoning.',
        '3. Apply your conclusion to a new situation, including uncertainties and limits.',
       ].map((prompt,i)=><View key={i} style={styles.question}>
        <Text style={styles.questionTitle}>{prompt}</Text>
        <TextInput multiline placeholder="Write at least 220 characters, including biblical references and your own explanation."
         accessibilityLabel={'Written mastery response '+(i+1)}
         value={masterAnswers[i]} onChangeText={t=>setMasterAnswers(old=>old.map((v,j)=>j===i?t:v))}
         style={styles.essayInput} maxLength={4000}/>
        <Text style={styles.small}>{masterAnswers[i].trim().length} / 220 minimum</Text>
       </View>)}
       <Pressable style={[styles.primary,(busy||masterAnswers.some(a=>a.trim().length<220))&&styles.disabled]}
        disabled={busy||masterAnswers.some(a=>a.trim().length<220)} onPress={()=>void submitMaster()}>
         <Text style={styles.primaryText}>SUBMIT FOR AUTOMATIC SOURCE VERIFICATION</Text>
       </Pressable>
      </>
    }
    <Pressable style={styles.secondary} onPress={()=>void refreshMaster()}>
      <Text style={styles.secondaryText}>REFRESH / RETRY AUTO VERIFICATION</Text>
    </Pressable>
   </>:null}
   {detail.tier!=='master'?<Pressable style={styles.primary} disabled={busy||current?.completed} onPress={()=>void start()}>
    <Text style={styles.primaryText}>{current?.completed?'ALREADY COMPLETED':'START INDEPENDENT ASSESSMENT'}</Text>
   </Pressable>:null}
  </View>:null}
  {detail&&session?<View style={styles.card}>
   <Text style={styles.tier}>INDEPENDENT COMPREHENSION CHECK</Text>
   <Text style={styles.small}>Fixed mastery requirement: at least 80% weighted score; Investigate additionally requires 70% in each core competency. One reward per investigation.</Text>
   {pending.map((q,i)=><View key={q.id} style={styles.question}>
    <Text style={styles.questionTitle}>{i+1}. {q.prompt}</Text>
    <Text style={styles.skill}>{nameOf(q.competency)}</Text>
    {q.options.map((answer,j)=><Pressable key={j} accessibilityRole="radio"
     accessibilityState={{checked:answers[i]===j}} style={[styles.choice,answers[i]===j&&styles.selected]}
     onPress={()=>setAnswers(previous=>previous.map((x,k)=>k===i?j:x))}>
     <Text style={[styles.choiceText,answers[i]===j&&styles.choiceOn]}>{String.fromCharCode(65+j)}. {answer}</Text>
    </Pressable>)}
   </View>)}
   <Pressable disabled={busy||answers.some(x=>x<0)} style={[styles.primary,(busy||answers.some(x=>x<0))&&styles.disabled]}
    onPress={()=>void submit()}><Text style={styles.primaryText}>{busy?'VERIFYING…':'SUBMIT FOR VERIFIED MASTERY'}</Text></Pressable>
  </View>:null}
  {detail&&result?<View style={styles.card}>
   <MaterialCommunityIcons name={result.passed?'check-decagram':'book-open-page-variant'} color={green} size={30}/>
   <Text style={styles.cardTitle}>{result.passed?'Comprehension verified':'More practice recommended'}</Text>
   {result.reason==='already_completed'?<Text style={styles.small}>You've already completed this investigation. No duplicate points will be awarded.</Text>:
    <><Text style={styles.score}>{result.score}/100</Text>
     {Object.entries(result.competencies??{}).map(([key,value])=><Text key={key} style={styles.small}>{nameOf(key)}: {value}%</Text>)}
     <Text style={styles.hint}>{result.passed
      ?'Points ready to claim: '+(result.points??0)+' • Series bonus: '+(result.series_points??0)
      :'Adaptive study: review the weaker competencies before another independent attempt.'}</Text>
     {!result.passed?<View style={styles.note}>
      <Text style={styles.questionTitle}>FOCUSED REMEDIATION</Text>
      {(focus.length?focus:['evidence','context','reasoning']).map(key=>
       <Text key={key} style={styles.noteText}>• {nameOf(key)}: {remediation[key]}</Text>)}
     </View>:null}</>}
   {!result.passed?<Text style={styles.small}>Puwedeng mag-aral kahit kailan. Sa graded retake: 10-minute review interval at hanggang 3 failed attempts bawat Manila day upang maiwasan ang points farming.</Text>:null}
   {!result.passed?<Pressable style={styles.primary} onPress={()=>setResult(null)}>
     <Text style={styles.primaryText}>RETURN TO STUDY</Text></Pressable>:null}
   <Pressable style={styles.secondary} onPress={close}><Text style={styles.secondaryText}>BACK TO INVESTIGATIONS</Text></Pressable>
  </View>:null}
  <Text style={styles.footer}>Learning progress is private. Exam keys remain server-only. Completed research is academic evidence; University Credits require separate Registrar policy. Points remain individually claimable.</Text>
 </ScrollView>;
}
const styles=StyleSheet.create({
 screen:{backgroundColor:'#F6FAF7',flex:1},content:{maxWidth:820,alignSelf:'center',width:'100%',gap:14,padding:16,paddingBottom:88},
 back:{flexDirection:'row',alignItems:'center',alignSelf:'flex-start'},backText:{color:green,fontSize:12,fontWeight:'700'},
 kicker:{fontSize:11,fontWeight:'900',color:green,letterSpacing:1.5},title:{fontSize:24,fontWeight:'900',color:'#163627'},
 sub:{fontSize:13,color:'#65766A',lineHeight:20},stack:{gap:12},card:{backgroundColor:'#fff',borderWidth:1,borderColor:'#DFEAE2',
 borderRadius:17,padding:16,gap:12},cardTop:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
 tier:{fontSize:10,fontWeight:'900',color:green,letterSpacing:1},
 cardTitle:{fontSize:17,fontWeight:'800',color:'#193C29'},small:{fontSize:12,color:'#728076',lineHeight:20},
 hint:{fontSize:12,fontWeight:'700',color:green},lesson:{fontSize:14,lineHeight:23,color:'#2C4535'},
 note:{padding:12,borderRadius:12,backgroundColor:'#EDF5EF'},noteText:{color:'#466854',fontSize:12,lineHeight:19},
 primary:{padding:15,borderRadius:12,backgroundColor:green,alignItems:'center'},
 nextTitle:{color:'#fff',fontSize:13,textAlign:'center',marginTop:4},step:{borderTopWidth:1,borderTopColor:'#E2EAE4',paddingTop:10,gap:5},
 primaryText:{color:'#fff',fontWeight:'900',fontSize:12},disabled:{opacity:.55},
 question:{borderTopWidth:1,borderTopColor:'#E2EAE4',paddingTop:12,gap:7},
 questionTitle:{fontSize:14,fontWeight:'800',color:'#243C2E',lineHeight:20},
 skill:{fontSize:11,color:'#72897B'},choice:{borderWidth:1,borderColor:'#DCE8DE',borderRadius:11,padding:12},
 choiceText:{color:'#365343',fontSize:13,lineHeight:19},selected:{backgroundColor:'#1D6547',borderColor:'#1D6547'},
 choiceOn:{color:'#fff',fontWeight:'700'},score:{fontSize:30,fontWeight:'900',color:green},
 secondary:{padding:13,borderWidth:1,borderColor:green,borderRadius:10,alignItems:'center'},
 secondaryText:{fontWeight:'800',fontSize:12,color:green},error:{backgroundColor:'#FFF0F0',padding:12,borderRadius:9,gap:5},
 errorText:{color:'#9B2828',fontSize:12},link:{color:'#9B2828',fontWeight:'800',fontSize:12},
 essayInput:{minHeight:125,backgroundColor:'#F7FBF7',borderWidth:1,borderColor:'#D4E3D8',borderRadius:10,padding:12,textAlignVertical:'top',fontSize:13,color:'#233F32',lineHeight:19},
 footer:{fontSize:11,color:'#89958B',lineHeight:17}
});
