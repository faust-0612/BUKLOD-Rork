import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {academyPaperPublicStatus,createAcademyPaperProof} from '../supabase/functions/_shared/academy-paper-verification.mjs';
import {createAcademyQrIngress} from '../services/academy-qr-ingress/academy-qr-ingress.mjs';
const token='Z'.repeat(43),wrong='Y'.repeat(43), key='c1'.repeat(32);
const awardId='a1b2c3d4-1234-4567-8000-000000000001';
const jwt='fixture.'+Buffer.from(JSON.stringify({role:'anon',ref:'yhanxndaqbmuzbdqlblu'})).toString('base64url')+'.fixture';
const origin='https://buklod.expo.app';
const proof=await createAcademyPaperProof(awardId,key);
const source=await readFile(new URL('../supabase/functions/buklod-academy-verify-paper-v2/index.ts',import.meta.url),'utf8');
function edge({active='true',budget={status:'ISSUED',paper_status:'READY'},rpcSpy=()=>{}}={}){
  let handle;
  runInNewContext(stripTypeScriptTypes(source.replace(/^import .*;$/gm,'')),{
    Uint8Array,TextDecoder,Response,academyPaperPublicStatus,
    Deno:{env:{get:name=>({BUKLOD_ACADEMY_QR_INGRESS_UPSTREAM_ENABLED:active,BUKLOD_ACADEMY_QR_INGRESS_TOKEN_V1:token,
      BUKLOD_ACADEMY_QR_KEY_V1:key,SUPABASE_URL:'https://fixture.invalid',SUPABASE_SERVICE_ROLE_KEY:'fixture-only'})[name]},
      serve:fn=>{handle=fn;}},
    createClient:()=>({rpc:(name,input)=>{
      assert.equal(name,'buklod_academy_qr_status_lookup_v1');assert.equal(input.p_award_id,awardId);
      rpcSpy();
      return {data:budget,error:null};
    }})
  });
  return handle;
}
const req=(credential,bodyProof=proof)=>new Request('https://fixture.invalid/api/verify-academy-qr',{
  method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(credential?{'x-buklod-qr-ingress':credential}:{})},
  body:JSON.stringify({proof:bodyProof})
});
test('upstream standby and missing/wrong gateway tokens reject without database access',async()=>{
 const rpcSpy=()=>assert.fail('unexpected database call');
 assert.equal((await edge({active:'false',rpcSpy})(req(token))).status,503);
 assert.equal((await edge({rpcSpy})(req(null))).status,403);
 assert.equal((await edge({rpcSpy})(req(wrong))).status,403);
 assert.deepEqual(await (await edge({rpcSpy})(req(token,awardId))).json(),{status:'not_verified'});
});
test('fixture proof traverses the metered ingress to token-gated Edge and returns status only',async()=>{
 let looked=0;
 const env={BUKLOD_ACADEMY_QR_INGRESS_ACTIVE:'true',BUKLOD_ACADEMY_QR_INGRESS_TOKEN_V1:token,BUKLOD_ACADEMY_QR_ANON_JWT:jwt};
 for(const budget of [{status:'ISSUED',paper_status:'READY',hidden:'fixture'}, {limited:true}]){
  const upstream=edge({budget,rpcSpy:()=>looked++});
  const ingress=createAcademyQrIngress({env,rateLimit:async()=>({rateLimited:false}),fetcher:(url,options)=>upstream(new Request(url,options))});
  const result=await ingress(req(null));
  assert.equal(result.status,budget.limited?429:200);
  assert.deepEqual(await result.json(),{status:budget.limited?'unavailable':'issued'});
 }
 assert.equal(looked,2);
});
