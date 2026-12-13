type PublishJob = {id:string;ownerId:string;notice:string;status:'running'|'done'|'error'};
type Listener=(jobs:PublishJob[])=>void;
export function createCommunityPublishQueue(schedule:(fn:()=>void,ms:number)=>unknown=setTimeout){
 const listeners=new Map<Listener,string>();
 let jobs:PublishJob[]=[];
 const snapshot=(ownerId:string)=>ownerId?jobs.filter(job=>job.ownerId===ownerId).map(job=>({...job})):[];
 function deliver(listener:Listener,ownerId:string){try{listener(snapshot(ownerId));}catch{/* UI listeners cannot break publication. */}}
 function notify(){for(const [listener,ownerId] of listeners)deliver(listener,ownerId);}
 function subscribe(ownerId:string,listener:Listener){listeners.set(listener,ownerId);deliver(listener,ownerId);return ()=>{listeners.delete(listener);};}
 function getNotice(ownerId:string){const owned=snapshot(ownerId);return (owned.find(job=>job.status==='running')??owned.find(job=>job.status==='error')??owned[0])?.notice??null;}
 function enqueue(ownerId:string,startNotice:string,work:(setNotice:(notice:string)=>void)=>Promise<void>){
  if(!ownerId)throw Error('Posting account required.');
  const job:PublishJob={id:'publish-'+Date.now()+'-'+Math.random().toString(36).slice(2,10),ownerId,notice:startNotice,status:'running'};
  jobs=[...jobs,job];notify();
  void(async()=>{
   try{await work(notice=>{if(job.status==='running'){job.notice=notice;notify();}});job.status='done';job.notice='Posted.';notify();}
   catch{job.status='error';job.notice='Posting needs attention. Check your Community feed.';notify();}
   finally{schedule(()=>{jobs=jobs.filter(item=>item!==job);notify();},job.status==='error'?8000:2500);}
  })();
 }
 return {subscribe,getNotice,enqueue};
}
const queue=createCommunityPublishQueue();
export const subscribeCommunityPublishQueue=queue.subscribe;
export const getCommunityPublishNotice=queue.getNotice;
export const enqueueCommunityPublish=queue.enqueue;
