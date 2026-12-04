import {pathToFileURL} from 'node:url';
const target='https://yhanxndaqbmuzbdqlblu.supabase.co/functions/v1/buklod-abaka-auto-v1';
const skips=new Set(['disabled','daily_limit_or_active','review_backlog']);
export async function driveAbaka({token, enabled, request=fetch}={}){
 if(enabled!=='true')return {status:'skipped',reason:'scheduler_disabled'};
 if(!/^[0-9a-f]{64}$/.test(token??''))throw Error('Protected ABAKA credential is missing or malformed');
 let res;
 try{
  res=await request(target,{method:'POST',redirect:'error',signal:AbortSignal.timeout(105000),
   headers:{'Content-Type':'application/json','x-abaka-cron-secret':token},body:'{}'});
 }catch{throw Error('ABAKA request unavailable; no automatic HTTP retry');}
 if(!res.ok)throw Error('ABAKA worker HTTP '+res.status);
 let d;
 try{d=await res.json();}catch{throw Error('ABAKA worker returned invalid JSON');}
 if(d?.status==='skipped'&&skips.has(d.reason))return {status:'skipped',reason:d.reason};
 if(d?.status==='saved'&&d.published===false)return {status:'draft_saved',published:false};
 throw Error('ABAKA worker did not verify a draft-only result');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await driveAbaka({token:process.env.ABAKA_AUTO_CRON_SECRET,enabled:process.env.ABAKA_EXTERNAL_SCHEDULE_ENABLED})));}
 catch(e){console.error(e.message);process.exitCode=1;}
}
