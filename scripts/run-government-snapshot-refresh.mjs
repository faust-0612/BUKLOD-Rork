import {pathToFileURL} from 'node:url';
const repo='faust-0612/BUKLOD-Rork';
const project='yhanxndaqbmuzbdqlblu';
const endpoint='https://'+project+'.supabase.co/functions/v1/buklod-government-updates';
function anonymousGatewayJwt(value){
 try{
  const parts=value.split('.');
  if(parts.length!==3||!/^[A-Za-z0-9_-]+$/.test(parts[1]))return false;
  const claims=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8'));
  return claims.role==='anon'&&claims.ref===project;
 }catch{return false;}
}
export async function refreshGovernmentSnapshot({env=process.env,request=fetch,now=Date.now}={}) {
 if(env.GITHUB_REPOSITORY!==repo||env.GITHUB_REF!=='refs/heads/main'||
    !['schedule','workflow_dispatch'].includes(env.GITHUB_EVENT_NAME)){
  throw Error('Government refresh requires the protected main workflow');
 }
 if(env.BUKLOD_GOVERNMENT_REFRESH_ACTIVE!=='true')return {status:'standby'};
 const token=env.BUKLOD_GOVERNMENT_SYNC_TOKEN||'';
 const jwt=env.BUKLOD_GOVERNMENT_ANON_JWT||'';
 if(!/^[a-f0-9]{64}$/i.test(token)||!anonymousGatewayJwt(jwt))throw Error('Protected refresh authentication is unavailable');
 const res=await request(endpoint,{
  method:'POST',redirect:'error',signal:AbortSignal.timeout(45000),
  headers:{'Content-Type':'application/json','Authorization':'Bearer '+jwt,
    'x-buklod-government-sync':token},
  body:'{}'
 });
 if(!res.ok)throw Error('Government snapshot refresh refused: HTTP '+res.status);
 // The authenticated scheduler responds with metadata only, not article bodies.
 const length=Number(res.headers.get('content-length')||0);
 if(length>2048)throw Error('Unexpected Government refresh response size');
 const reader=res.body?.getReader();
 if(!reader)throw Error('Missing Government refresh response');
 let total=0;const chunks=[];
 try{
  for(;;){
   const {done,value}=await reader.read(); if(done)break;
   total+=value.length;
   if(total>2048)throw Error('Unexpected Government refresh response size');
   chunks.push(Buffer.from(value));
  }
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 const result=JSON.parse(Buffer.concat(chunks).toString('utf8'));
 const stamp=Date.parse(result.generatedAt), age=now()-stamp;
 if(result.ok!==true||!Object.hasOwn(result,'count')||!Number.isInteger(result.count)||
    !Number.isInteger(result.localCount)||result.localCount<0||result.localCount>result.count||
    !['checked','partial','unavailable'].includes(result.localSourceState)||
    result.count<0||result.count>80||!Number.isFinite(age)||age>120000||age< -30000){
  throw Error('Government refresh did not confirm a new bounded snapshot');
 }
 return {status:'refreshed',itemCount:result.count,localCount:result.localCount,localSourceState:result.localSourceState,generatedAt:new Date(stamp).toISOString()};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 refreshGovernmentSnapshot().then(x=>console.log(JSON.stringify(x))).catch(()=>{
  // Never echo an exception or a response body carrying operational credentials.
  console.error('Government snapshot refresh was not confirmed. Exact protected scheduler evidence is required.');
  process.exitCode=1;
 });
}
