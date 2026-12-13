import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyGenesisGemini} from './genesis-gemini-release-smoke.mjs';

const env={GEMINI_API_KEY:'fixture-secret'};
const ok=()=>Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:'{"ready":true}'}]}}]});

test('uses fixed Google endpoint, never emits key, deduplicates shared models',async()=>{
  let calls=0;
  const proof=await verifyGenesisGemini({env,request:async(url,opts)=>{
    assert.match(url,/^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-[a-z0-9.-]+:generateContent$/);
    assert.equal(opts.headers['x-goog-api-key'],env.GEMINI_API_KEY);
    assert.equal(opts.redirect,'error');
    assert.doesNotMatch(JSON.stringify(opts.body),/fixture-secret/);
    calls++;return ok();
  }});
  assert.equal(calls,2);
  assert.equal(proof.pass,true);
  assert.doesNotMatch(JSON.stringify(proof),/fixture-secret/);
});

test('fallback success is explicit, not conflated with primary success',async()=>{
  const proof=await verifyGenesisGemini({env,request:async url=>url.includes('3.5')?new Response(null,{status:429}):ok()});
  assert.deepEqual(proof.services.abaka,{primary:'http_429',fallback:'pass',available:true});
  assert.deepEqual(proof.services.saliksik,{primary:'http_429',fallback:'pass',available:false});
  assert.equal(proof.pass,false);
});

test('credential failure and invalid response cannot pass',async()=>{
  const proof=await verifyGenesisGemini({env,request:async url=>url.includes('3.5')?new Response('secret body',{status:403}):Response.json({candidates:[]})});
  assert.equal(proof.pass,false);
  assert.doesNotMatch(JSON.stringify(proof),/secret body/);
});

test('missing key and suspect model fail before sending any request',async()=>{
  const never=async()=>assert.fail('unexpected network call');
  await assert.rejects(verifyGenesisGemini({env:{},request:never}),/key is required/);
  await assert.rejects(verifyGenesisGemini({env:{...env,ABAKA_GEMINI_MODEL:'https://example.org'},request:never}),/Invalid Gemini model/);
});

test('working fallback does not mask a non-retryable primary failure',async()=>{
  const proof=await verifyGenesisGemini({env,request:async url=>url.includes('3.5')?new Response(null,{status:403}):ok()});
  assert.deepEqual(proof.services.abaka,{primary:'http_403',fallback:'pass',available:false});
  assert.equal(proof.pass,false);
});

test('model not found uses fallback for both workers',async()=>{
  const proof=await verifyGenesisGemini({env,request:async url=>url.includes('3.5')?new Response(null,{status:404}):ok()});
  assert.equal(proof.services.saliksik.available,true);
  assert.equal(proof.services.abaka.available,true);
  assert.equal(proof.pass,true);
});
