import assert from 'node:assert/strict';
import test from 'node:test';
import {createAcademyQrIngress} from '../services/academy-qr-ingress/academy-qr-ingress.mjs';
const token='Z'.repeat(43);
const jwt=role=>'fixture.'+Buffer.from(JSON.stringify({role,ref:'yhanxndaqbmuzbdqlblu'})).toString('base64url')+'.fixture';
const env={BUKLOD_ACADEMY_QR_INGRESS_ACTIVE:'true',BUKLOD_ACADEMY_QR_INGRESS_TOKEN_V1:token,BUKLOD_ACADEMY_QR_ANON_JWT:jwt('anon')};
const proof='v1.'+'a'.repeat(59);
const origin='https://buklod.expo.app';
const req=(body=JSON.stringify({proof}), op={})=>new Request('https://fixture.invalid/api/academy-qr',{
 method:'POST',body,headers:{Origin:origin,'Content-Type':'application/json'},...op
});
test('unknown provider verdict, rate limit and wrong origin never reach Supabase',async()=>{
 for(const [verdict,code] of [[undefined,503],[{rateLimited:false,error:'config unavailable'},503],[{rateLimited:true},429]]){
   const h=createAcademyQrIngress({env,rateLimit:async()=>verdict,fetcher:()=>assert.fail('No upstream allowed')});
   assert.equal((await h(req())).status,code);
 }
 const h=createAcademyQrIngress({env,rateLimit:()=>assert.fail('Wrong origin used provider'),fetcher:()=>assert.fail('No upstream')});
 assert.equal((await h(req(undefined,{headers:{Origin:'https://elsewhere.invalid','Content-Type':'application/json'}}))).status,403);
});
test('standby and service-role misconfiguration refuse before any provider call',async()=>{
 for(const patch of [{BUKLOD_ACADEMY_QR_INGRESS_ACTIVE:'false'},{BUKLOD_ACADEMY_QR_ANON_JWT:jwt('service_role')},{BUKLOD_ACADEMY_QR_INGRESS_TOKEN_V1:''}]){
   const h=createAcademyQrIngress({env:{...env,...patch},rateLimit:()=>assert.fail('No provider allowed')});
   assert.equal((await h(req())).status,503);
 }
});
test('relay accepts only opaque proof, sends scoped headers and strips all upstream private fields',async()=>{
 let calls=0;
 const h=createAcademyQrIngress({env,rateLimit:async()=>({rateLimited:false}),fetcher:async(url,options)=>{
   calls++;
   assert.match(url,/^https:\/\/yhanxndaqbmuzbdqlblu\.supabase\.co\/functions\/v1\/buklod-academy-verify-paper-v2$/);
   assert.equal(options.redirect,'error');
   assert.equal(options.headers.Authorization,'Bearer '+jwt('anon'));
   assert.equal(options.headers['x-buklod-qr-ingress'],token);
   assert.deepEqual(JSON.parse(options.body),{proof});
   return new Response(JSON.stringify({status:'issued',privateField:'never-returned'}),{status:200});
 }});
 const bad=await h(req(JSON.stringify({proof:'not-an-award-proof'})));
 assert.deepEqual(await bad.json(),{status:'not_verified'});
 assert.equal((await h(req('x'.repeat(257)))).status,400);
 const result=await h(req(JSON.stringify({proof,ignored:'not sent'})));
 assert.equal(result.headers.get('cache-control'),'no-store');
 assert.deepEqual(await result.json(),{status:'issued'});
 assert.equal(calls,1);
});
