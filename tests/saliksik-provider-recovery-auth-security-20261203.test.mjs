import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const s=readFileSync(new URL('../supabase/functions/saliksik-auto-v1/index.ts',import.meta.url),'utf8');
const policy=s.slice(s.indexOf('const modelList='),s.indexOf('function validateResearchItem('));
assert.match(policy,/generateJSON/);
const js=stripTypeScriptTypes(policy);
const response=()=>Response.json({candidates:[{content:{parts:[{text:'{"ready":true}'}]}}]});
function fixture(results, env={}, schedule=setTimeout){
 const calls=[];
 const generate=vm.runInNewContext(js+'\ngenerateJSON;',{
  Deno:{env:{get:k=>env[k]}},AbortController,TypeError,setTimeout:schedule,clearTimeout,safeError:e=>e.message,
  fetch:async(url,opts)=>{assert.equal(opts.headers['x-goog-api-key'],'fixture');calls.push(url);const result=results.shift();return typeof result==='function'?result(opts.signal):result;},
 });
 return { calls, run:()=>generate('fixture','synthetic input',256) };
}
test('provider 503 tries the configured fallback once and returns its result',async()=>{
 const h=fixture([new Response(null,{status:503}),response()]);
 assert.equal((await h.run()).model,'gemini-3.1-flash-lite');assert.equal(h.calls.length,2);
});
test('double 503 terminates in model_unavailable with no loop',async()=>{
 const h=fixture([503,503].map(status=>new Response(null,{status})));
 await assert.rejects(h.run(),/model_unavailable/);assert.equal(h.calls.length,2);
});
test('authentication and quota errors do not make a second provider call',async()=>{
 for(const [status,code] of [[403,'generation_http_403'],[429,'generation_quota_limited']]){
  const h=fixture([new Response(null,{status}),response()]);
  await assert.rejects(h.run(),new RegExp(code));assert.equal(h.calls.length,1);
 }
});
test('duplicate models are never requested twice',async()=>{
 const h=fixture([new Response(null,{status:503})],{SALIKSIK_GEMINI_MODEL:'gemini-3.1-flash-lite'});
 await assert.rejects(h.run(),/model_unavailable/);assert.equal(h.calls.length,1);
});

test('exhausted calls still use the service-only non-terminal path without settling points',()=>{
 const handler=s.slice(s.lastIndexOf('}catch(error){'));
 assert.match(handler,/saliksik_auto_hold_r4/);
 assert.match(handler,/saliksik_auto_master_hold_r4/);
 assert.match(handler,/p_terminal:false/);
 assert.match(handler,/respond\(503,[\s\S]*retryable:true/);
 assert.doesNotMatch(handler,/settle_r4|auto_store_r4|award|ledger/);
});

test('connection failure falls back once; double failure never logs the underlying URL',async()=>{
 const fail=()=>{throw new TypeError('network detail excluded');};
 const fallback=fixture([fail,response()]);
 assert.equal((await fallback.run()).model,'gemini-3.1-flash-lite');assert.equal(fallback.calls.length,2);
 const double=fixture([fail,fail,response()]);
 await assert.rejects(double.run(),error=>error.message==='model_unavailable');
 assert.equal(double.calls.length,2);
});

test('deadline on fetch or response body is bounded and recovers using fallback',async()=>{
 for(const stage of ['fetch','body']){
  const stopAtDeadline=signal=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  const slow=signal=>stage==='fetch'?stopAtDeadline(signal):{ok:true,status:200,json:()=>stopAtDeadline(signal)};
  const mockDeadline=callback=>setTimeout(callback,1);
  const h=fixture([slow,response()],{},mockDeadline);
  assert.equal((await h.run()).model,'gemini-3.1-flash-lite');assert.equal(h.calls.length,2);
 }
});

test('invalid upstream response does not try another model or bypass validation',async()=>{
 const h=fixture([Response.json({candidates:[{content:{parts:[{text:'broken json'}]}}]}),response()]);
 await assert.rejects(h.run(),error=>error.message==='model_output_invalid_json');
 assert.equal(h.calls.length,1);
});

test('malformed response envelope does not expose the upstream parse message',async()=>{
 const h=fixture([{ok:true,status:200,json:async()=>{throw new SyntaxError('private response omitted');}},response()]);
 await assert.rejects(h.run(),error=>error.message==='generation_response_invalid_json');
 assert.equal(h.calls.length,1);
});
