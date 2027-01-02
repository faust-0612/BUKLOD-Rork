import React,{useEffect,useRef,useState} from 'react';
import {Pressable,Text,TextInput,View} from 'react-native';
import * as ImageManipulator from 'expo-image-manipulator';
import type {ImagePickerAsset} from 'expo-image-picker';
import {retryStoppedAction,subscribeOfflineQueue,type OfflineQueueItem} from '@/lib/offlineSyncQueue';
import {useNetwork} from '@/providers/NetworkProvider';
import {
  mentoringKind,mentoringKey,queueMentoring,readAnswerDraft,saveAnswerDraft,savePrivateJpeg,
  type AnswerDraft,type MentoringAction,
} from '@/lib/mentoringOffline';

export function useMentoringPending(owner:string){
  const [rows,setRows]=useState<OfflineQueueItem[]>([]);
  useEffect(()=>subscribeOfflineQueue(snapshot=>setRows(snapshot.items.filter(i=>
    i.userId===owner&&i.kind===mentoringKind))),[owner]);
  return rows.filter(r=>r.userId===owner);
}

export function PendingMentoring({rows}:{rows:OfflineQueueItem[]}){
  const {online,syncNow}=useNetwork();
  const [error,setError]=useState('');
  if(!rows.length)return null;
  return <View style={{gap:5,padding:6}}>
    <Text accessibilityLiveRegion="polite" style={{color:'#815100'}}>
      Saved on this device · {rows.length} pending. No approval or rewards until server verification.
    </Text>
    {rows.map(row=><View key={row.id}>
      {!!row.lastError&&<Text style={{color:'#872D18'}}>{row.lastError}</Text>}
      {online&&row.userId&&row.nextAttemptAt===Number.MAX_SAFE_INTEGER&&
        <Pressable accessibilityRole="button" onPress={async()=>{
          try{
            if(row.userId && await retryStoppedAction(row.userId,row))
              await syncNow({userId:row.userId,maxItems:3});
          }catch{setError('Could not retry. Your work is still saved.');}
        }}><Text style={{color:'#185D38',fontWeight:'700',padding:8}}>Retry pending {(row.payload as MentoringAction).op}</Text></Pressable>}
    </View>)}
    {!!error&&<Text accessibilityRole="alert">{error}</Text>}
  </View>;
}

export async function prepareMentoringPhoto(owner:string,asset:ImagePickerAsset){
  const edit=ImageManipulator.ImageManipulator.manipulate(asset.uri);
  const edge=Math.max(asset.width,asset.height);
  if(edge>1280)edit.resize(asset.width>=asset.height?{width:1280}:{height:1280});
  const image=await edit.renderAsync();
  let result=await image.saveAsync({format:ImageManipulator.SaveFormat.JPEG,compress:0.68,base64:true});
  if((result.base64?.length??0)>700000)
    result=await image.saveAsync({format:ImageManipulator.SaveFormat.JPEG,compress:0.48,base64:true});
  return savePrivateJpeg(owner,result.base64??'');
}

export function OfflineLessonAnswers({owner,initial}:{owner:string;initial:AnswerDraft}){
  const [value,setValue]=useState(initial);
  const [ready,setReady]=useState(false);
  const [error,setError]=useState('');
  const lock=useRef(false);
  const {online,syncNow}=useNetwork();
  const id=initial.sessionId||initial.lessonId;
  const rows=useMentoringPending(owner).filter(r=>{
    const a=r.payload as MentoringAction;
    return a.op==='answer'&&mentoringKey(a)===id;
  });
  useEffect(()=>{
    let active=true;
    void readAnswerDraft(owner,initial).then(draft=>{
      if(!active)return;
      if(draft){
        if(JSON.stringify(draft.questions)!==JSON.stringify(initial.questions)||draft.enrollmentId!==initial.enrollmentId
          ||draft.scope!==initial.scope||draft.revision!==initial.revision){
          setError('The saved lesson or response changed. Reconnect and check your answers before submitting.');
          return;
        }
        setValue(draft);
      }
      setReady(true);
    }).catch(()=>setError('Saved answers could not be read. Retry without overwriting them.'));
    return ()=>{active=false;};
  },[owner,id]);
  function change(next:AnswerDraft){
    setValue(next);
    void saveAnswerDraft(owner,next).then(()=>setError('')).catch(()=>setError('Unable to save this draft. Check device space.'));
  }
  async function submit(){
    if(!ready||lock.current)return;
    lock.current=true;
    try{
      const answer={...value,answers:value.answers.map(v=>v.trim()),reflection:value.reflection.trim()};
      if(answer.answers.length!==4||answer.answers.some(v=>v.length<10)||answer.reflection.length<20)
        throw Error('Write at least 10 characters per answer and 20 for your reflection.');
      await saveAnswerDraft(owner,answer);
      await queueMentoring(owner,{op:'answer',answer});
      setValue(answer);setError('');
      if(online)await syncNow({maxItems:3,userId:owner});
    }catch(e){setError(e instanceof Error?e.message:'Could not save your submission.');}
    finally{lock.current=false;}
  }
  const field={borderWidth:1,borderColor:'#A7C4AC',borderRadius:8,padding:10,color:'#183F2B',backgroundColor:'#fff'} as const;
  return <View style={{gap:10,padding:12,backgroundColor:'#F0F8F1',borderRadius:12}}>
    <Text style={{fontWeight:'800',color:'#185D38'}}>Saved lesson · four questions and reflection</Text>
    <Text style={{color:'#294F38'}}>Drafts stay on this device. Submit to queue checking when connected. Deadlines still apply.</Text>
    {value.questions.map((question,index)=><View key={index} style={{gap:5}}>
      <Text style={{color:'#183F2B'}}>{index+1}. {question}</Text>
      <TextInput accessibilityLabel={'Question '+(index+1)} multiline editable={ready} maxLength={5000}
        value={value.answers[index]} style={field} onChangeText={v=>change({...value,
          answers:value.answers.map((t,i)=>i===index?v:t)})}/>
    </View>)}
    <Text style={{color:'#183F2B'}}>Personal reflection</Text>
    <TextInput accessibilityLabel="Personal reflection" multiline editable={ready} maxLength={5000}
      style={field} value={value.reflection} onChangeText={reflection=>change({...value,reflection})}/>
    {!!error&&<Text accessibilityRole="alert" style={{color:'#872D18'}}>{error}</Text>}
    <PendingMentoring rows={rows}/>
    <Pressable accessibilityRole="button" disabled={!ready} onPress={()=>void submit()}
      style={{backgroundColor:'#185D38',borderRadius:10,padding:12,opacity:ready?1:0.5}}>
      <Text style={{color:'#fff',fontWeight:'800'}}>{rows.length?'Update pending answers':'Submit when connected'}</Text>
    </Pressable>
  </View>;
}
