import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import { useNetwork } from '@/providers/NetworkProvider';
import { registerOfflineQueueHandler,subscribeOfflineQueue,getOfflineQueueSnapshot } from '@/lib/offlineSyncQueue';
import { CONNECT_READ_RECEIPT_KIND,replayConnectReadReceipt } from '@/lib/connectReadReceipt';

/** MAIN uses its existing coordinator; Standalone lacks that coordinator. */
export default function ConnectReadReceiptRecovery({standalone=false}:{standalone?:boolean}){
 const {session}=useAuth();
 const userId=session?.user.id;
 const {online,syncNow}=useNetwork();
 useEffect(()=>{
  if(!userId)return;
  return registerOfflineQueueHandler(CONNECT_READ_RECEIPT_KIND,item=>replayConnectReadReceipt(item,userId));
 },[userId]);
 useEffect(()=>{
  if(!standalone||!userId||!online)return;
  let disposed=false,running=false;
  let timer:ReturnType<typeof setTimeout>|undefined;
  const active=()=>!disposed&&AppState.currentState!=='background'&&AppState.currentState!=='inactive';
  const pending=(items:Awaited<ReturnType<typeof getOfflineQueueSnapshot>>['items'])=>items.filter(x=>x.userId===userId&&x.kind===CONNECT_READ_RECEIPT_KIND&&x.attempts<x.maxAttempts&&x.nextAttemptAt<Number.MAX_SAFE_INTEGER);
  const schedule=(delay:number)=>{
   if(!active()||running||timer!==undefined)return;
   timer=setTimeout(()=>{timer=undefined;void run();},delay);
  };
  const run=async()=>{
   if(!active()||running)return;
   running=true;
   let next=0;
   try{
    await syncNow({userId,maxItems:8});
    const rows=pending((await getOfflineQueueSnapshot()).items);
    if(rows.length)next=Math.max(60_000,Math.min(5*60_000,Math.min(...rows.map(x=>x.nextAttemptAt))-Date.now()));
   }catch{next=60_000;}
   finally{running=false;if(next)schedule(next);}
  };
  const off=subscribeOfflineQueue(snapshot=>{if(pending(snapshot.items).length)schedule(350);});
  const app=AppState.addEventListener('change',state=>{if(state==='active'){if(timer)clearTimeout(timer);timer=undefined;void getOfflineQueueSnapshot().then(snapshot=>{if(pending(snapshot.items).length)schedule(350);}).catch(()=>undefined);}});
  return()=>{disposed=true;off();app.remove();if(timer)clearTimeout(timer);};
 },[standalone,userId,online,syncNow]);
 return null;
}
