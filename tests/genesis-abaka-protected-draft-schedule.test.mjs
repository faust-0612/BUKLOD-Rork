import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {driveAbaka} from '../scripts/run-abaka-secure-draft-schedule.mjs';
const token='a'.repeat(64);
const enabled='true';
test('blocks missing opt-in and invalid credentials without outbound traffic',async()=>{
 const fail=()=>assert.fail('unexpected outbound request');
 assert.equal((await driveAbaka({request:fail})).reason,'scheduler_disabled');
 await assert.rejects(driveAbaka({enabled,token:'other',request:fail}),/credential/);
});
test('one direct fixed request; no redirects, secret or draft IDs in output',async()=>{
 let calls=0;
 const r=await driveAbaka({enabled,token,request:async (url,opts)=>{
   calls++; assert.equal(url,'https://yhanxndaqbmuzbdqlblu.supabase.co/functions/v1/buklod-abaka-auto-v1');
   assert.equal(opts.headers['x-abaka-cron-secret'],token);assert.equal(opts.body,'{}');assert.equal(opts.redirect,'error');
   return Response.json({status:'saved',published:false,lesson_id:token});
 }});
 assert.equal(calls,1);assert.deepEqual(r,{status:'draft_saved',published:false});
});
test('disabled worker is recognized and failure is redacted and not retried',async()=>{
 assert.equal((await driveAbaka({enabled,token,request:async()=>Response.json({status:'skipped',reason:'disabled'})})).reason,'disabled');
 let calls=0;
 await assert.rejects(driveAbaka({enabled,token,request:async()=>{calls++;return new Response(token,{status:503});}}),/^Error: ABAKA worker HTTP 503$/);
 assert.equal(calls,1);
});
test('a success response without explicit unpublished status is rejected',async()=>{
 for(const d of [{status:'saved'},{status:'saved',published:true},{status:'skipped',reason:'unknown'}]){
  await assert.rejects(driveAbaka({enabled,token,request:async()=>Response.json(d)}),/draft-only/);
 }
});
test('workflow stays limited to MAIN, protected environment and disabled-by-default opt-in',()=>{
 const y=readFileSync(new URL('../.github/workflows/genesis-abaka-protected-draft-schedule.yml',import.meta.url),'utf8');
 assert.match(y,/github\.repository == 'faust-0612\/BUKLOD-Rork' && github\.ref == 'refs\/heads\/main' && vars\.ABAKA_EXTERNAL_SCHEDULE_ENABLED == 'true'/);
 assert.match(y,/environment: abaka-draft-worker/);
 assert.match(y,/contents: read/);
 assert.doesNotMatch(y,/^\s*(push|pull_request_target|workflow_dispatch):|pg_net|contents:\s*write|eas update|supabase db push/m);
});
