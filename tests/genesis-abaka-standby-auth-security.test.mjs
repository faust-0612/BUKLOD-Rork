import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../supabase/functions/buklod-abaka-auto-v1/index.ts',import.meta.url),'utf8');
const compiled = stripTypeScriptTypes(source.replace(/^import .*;$/gm,''));
const values = {
  ABAKA_AUTO_CRON_SECRET: '2b'.repeat(32), SUPABASE_SERVICE_ROLE_KEY: 'fixture',
  GEMINI_API_KEY: 'fixture', ABAKA_AUTO_PROJECT_REF: 'fixture',
  SUPABASE_URL: 'https://fixture.supabase.co',
};
function fixture(env=values) {
 let handle, calls = 0;
 vm.runInNewContext(compiled,{
  Deno:{env:{get:k=>env[k]},serve:f=>{handle=f;}},Response,TextEncoder,crypto,
  createClient:()=>{calls++; return {rpc:async()=>({data:{status:'skipped',reason:'disabled'}})};},
  fetch:()=>assert.fail('standby must not contact any provider')
 });
 return {calls:()=>calls,request:(method,token)=>handle(new Request('https://fixture.test',{
  method,headers:token?{'x-abaka-cron-secret':token}:{}
 }))};
}

test('HEAD validates credentials and project only; no provider or database operation',async()=>{
 const h=fixture();
 assert.equal((await h.request('HEAD')).status,401);
 assert.equal((await h.request('HEAD','0a'.repeat(32))).status,401);
 const result=await h.request('HEAD',values.ABAKA_AUTO_CRON_SECRET);
 assert.equal(result.status,204);
 assert.equal(await result.text(),'');
 assert.equal(result.headers.get('Cache-Control'),'no-store');
 assert.equal(result.headers.get('X-Buklod-Abaka-Auth'),'standby-v1');
 const bad=fixture({...values,SUPABASE_URL:'https://different.supabase.co'});
 assert.equal((await bad.request('HEAD',values.ABAKA_AUTO_CRON_SECRET)).status,503);
 assert.equal(h.calls(),0);
 assert.equal(bad.calls(),0);
});

test('POST still enters the existing draft policy and other methods do not',async()=>{
 const h=fixture();
 assert.equal((await h.request('GET',values.ABAKA_AUTO_CRON_SECRET)).status,405);
 assert.equal((await h.request('POST')).status,401);
 assert.equal(h.calls(),0);
 const r=await h.request('POST',values.ABAKA_AUTO_CRON_SECRET);
 assert.deepEqual(await r.json(),{status:'skipped',reason:'disabled'});
 assert.equal(h.calls(),1);
});

test('probe workflow is main only, manual, disabled during scheduled operation, with no write',()=>{
 const y=readFileSync(new URL('../.github/workflows/genesis-abaka-standby-auth-qa.yml',import.meta.url),'utf8');
 assert.match(y,/^on: workflow_dispatch$/m);
 assert.match(y,/github\.ref == 'refs\/heads\/main'/);
 assert.match(y,/ABAKA_EXTERNAL_SCHEDULE_ENABLED != 'true'/);
 assert.match(y,/environment: abaka-draft-worker/);
 assert.match(y,/method: 'HEAD', redirect: 'error'/);
 assert.match(y,/reply\.status !== 204/);
 assert.doesNotMatch(y,/method: 'POST'|checkout@|pg_net|contents: write|eas (update|deploy)/);
});

test('exact Genesis Android QA reruns and tests ABAKA changes without publishing',()=>{
 const y=readFileSync(new URL('../.github/workflows/genesis-206-final-reconciliation-qa.yml',import.meta.url),'utf8');
 assert.match(y,/branches: \[integration\/genesis-206-final-activation-20261203,[^\]]+\]/);
 assert.match(y,/'supabase\/functions\/buklod-abaka-auto-v1\/\*\*'/);
 assert.match(y,/run: node --test tests\/genesis-abaka-standby-auth-security\.test\.mjs/);
 assert.doesNotMatch(y,/eas(?:-cli@[^ ]+)?\s+(?:update|deploy)(?!:list)\b|supabase functions deploy/);
});
