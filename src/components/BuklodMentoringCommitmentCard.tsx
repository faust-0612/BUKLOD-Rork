import React,{useCallback,useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Pressable,Text,View} from 'react-native';
import {supabase} from '@/lib/supabase';

const VERSION='20261202.v1';
const TERMS=[
 'Mananatili akong active member ng aking Cluster.',
 'Target ko ang isang verified mentoring session bawat 7 araw; susundin ko ang sequential lesson progression.',
 'Kung may approved exemption, verified independent learning ang aking accountability habang nag-aaral.',
 'Nauunawaan ko ang reminders, future reward restrictions, at recovery pathway. Hindi maaapektuhan ang dating legitimate rewards.',
 'Maaari akong humiling ng tulong o extension kapag walang eligible session o may legitimate na dahilan.',
];
export default function BuklodMentoringCommitmentCard({scopeId}:{scopeId:string}){
 const [receipt,setReceipt]=useState<{version:string;accepted_at:string|null}|null>(null);
 const [checked,setChecked]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const seq=useRef(0),lock=useRef(false);
 const read=useCallback(async()=>{
  const n=++seq.current;setReceipt(null);setChecked(false);setError('');
  if(!scopeId)return;
  try{
   const {data,error}=await (supabase as any).rpc('buklod_my_mentoring_commitment_v1',{p_scope_id:scopeId});
   if(n!==seq.current)return;
   // Candidate RPC absent before coordinated rollout; preserve legacy learning.
   if(error?.code==='PGRST202'||error?.code==='42883'||error?.code==='42501')return;
   if(error||data?.version!==VERSION)throw Error('Commitment unavailable. Refresh to try again.');
   setReceipt(data);
  }catch(e){if(n===seq.current)setError(e instanceof Error?e.message:'Unable to load commitment.');}
 },[scopeId]);
 useEffect(()=>{void read();return()=>{seq.current++;};},[read]);
 const accept=async()=>{
  if(lock.current||!checked||!receipt||receipt.accepted_at||receipt.version!==VERSION)return;
  const n=seq.current;lock.current=true;setBusy(true);setError('');
  try{
   const {data,error}=await (supabase as any).rpc('buklod_accept_mentoring_commitment_v1',{p_scope_id:scopeId,p_version:VERSION});
   if(n!==seq.current)return;
   if(error||data?.version!==VERSION||!data?.accepted_at)throw Error('Acceptance not confirmed. Please retry.');
   setReceipt(data);setChecked(false);
  }catch(e){if(n===seq.current)setError(e instanceof Error?e.message:'Acceptance not confirmed.');}
  finally{lock.current=false;setBusy(false);}
 };
 if(!receipt&&!error)return null;
 return <View style={{padding:14,borderRadius:14,borderWidth:1,borderColor:'#CFE4D2',backgroundColor:'#EDF7EF',gap:9}}>
 <Text style={{fontSize:15,fontWeight:'900',color:'#185D38'}}>Discipleship Commitment</Text>
 {error?<Text accessibilityRole="alert" style={{color:'#9A302B'}}>{error}</Text>:null}
 {!receipt?<Pressable accessibilityRole="button" onPress={()=>void read()}><Text style={{color:'#185D38'}}>Retry</Text></Pressable>:receipt.accepted_at?
 <Text style={{color:'#185D38'}}>Accepted · {new Date(receipt.accepted_at).toLocaleDateString()} · {VERSION}</Text>:
 <>
 {TERMS.map(t=><Text key={t} style={{color:'#294F38',fontSize:13}}>• {t}</Text>)}
 <Pressable accessibilityRole="checkbox" accessibilityState={{checked,disabled:busy}} disabled={busy} onPress={()=>setChecked(v=>!v)}>
 <Text style={{fontWeight:'700',color:'#185D38'}}>{checked?'☑':'☐'} I understand and accept this agreement.</Text>
 </Pressable>
 <Pressable accessibilityRole="button" disabled={!checked||busy} onPress={()=>void accept()} style={{padding:12,borderRadius:8,backgroundColor:'#185D38',opacity:checked&&!busy?1:0.5}}>
 {busy?<ActivityIndicator color="#FFFFFF"/>:<Text style={{color:'#FFFFFF',textAlign:'center',fontWeight:'700'}}>Accept Commitment</Text>}
 </Pressable>
 </>}
 </View>;
}
