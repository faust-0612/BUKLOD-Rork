import test from 'node:test';
import assert from 'node:assert/strict';
import {refreshGovernmentSnapshot} from '../scripts/run-government-snapshot-refresh.mjs';
const jwt=role=>'fixture.'+Buffer.from(JSON.stringify({role,ref:'yhanxndaqbmuzbdqlblu'})).toString('base64url')+'.fixture';
const env={GITHUB_REPOSITORY:'faust-0612/BUKLOD-Rork',GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'schedule',
 BUKLOD_GOVERNMENT_REFRESH_ACTIVE:'true',BUKLOD_GOVERNMENT_ANON_JWT:jwt('anon'),BUKLOD_GOVERNMENT_SYNC_TOKEN:'ab'.repeat(32)};
const noRequest=()=>assert.fail('No request allowed');
test('non-main, non-scheduled, service role and standby cannot make requests',async()=>{
 for(const patch of [{GITHUB_REF:'refs/heads/dev'},{GITHUB_EVENT_NAME:'push'},{BUKLOD_GOVERNMENT_ANON_JWT:jwt('service_role')}]){
  await assert.rejects(refreshGovernmentSnapshot({env:{...env,...patch},request:noRequest}));
 }
 assert.deepEqual(await refreshGovernmentSnapshot({env:{...env,BUKLOD_GOVERNMENT_REFRESH_ACTIVE:''},request:noRequest}),{status:'standby'});
});
test('only a fresh bounded snapshot receipt confirms a protected refresh',async()=>{
 const now=Date.now(), generatedAt=new Date(now).toISOString();
 const x=await refreshGovernmentSnapshot({env,now:()=>now,request:async(url,init)=>{
  assert.equal(url,'https://yhanxndaqbmuzbdqlblu.supabase.co/functions/v1/buklod-government-updates');
  assert.equal(init.headers.Authorization,'Bearer '+jwt('anon'));
  assert.equal(init.headers['x-buklod-government-sync'],env.BUKLOD_GOVERNMENT_SYNC_TOKEN);
  assert.equal(init.redirect,'error');
  return Response.json({ok:true,count:0,generatedAt});
 }});
 assert.deepEqual(x,{status:'refreshed',itemCount:0,generatedAt});
 await assert.rejects(refreshGovernmentSnapshot({env,request:async()=>Response.json({ok:true,generatedAt,items:[]})}),/did not confirm/);
 await assert.rejects(refreshGovernmentSnapshot({env,request:async()=>Response.json({ok:true,count:81,generatedAt})}),/did not confirm/);
 await assert.rejects(refreshGovernmentSnapshot({env,request:async()=>new Response('x'.repeat(3000))}),/size/);
});
