import test from 'node:test';import assert from 'node:assert/strict';import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {runInNewContext} from 'node:vm';
import {configureAcademyQrHtml,configureExport,reviewedOrigin} from '../scripts/configure-academy-qr-web-export.mjs';
import {createAcademyQrIngress} from '../services/academy-qr-ingress/academy-qr-ingress.mjs';
const html=await readFile(new URL('../public/verify-academy-certificate.html',import.meta.url),'utf8');
const js=await readFile(new URL('../public/verify-academy-certificate.js',import.meta.url),'utf8');
const proof='v1.'+'a'.repeat(59);
async function browser(endpoint,fetcher){
 const output={textContent:''};
 await runInNewContext(js,{document:{getElementById:()=>output,querySelector:()=>({content:endpoint})},location:{hash:'#'+proof},AbortSignal,fetch:fetcher});
 return output.textContent;
}
test('unconfigured or unreviewed host never receives opaque certificate proof',async()=>{
 assert.match(html,/connect-src 'none'/);assert.doesNotMatch(js,/supabase\.co/);
 for(const endpoint of ['', 'https://elsewhere.invalid/api/verify-academy-qr',reviewedOrigin+'.evil.test/api/verify-academy-qr',reviewedOrigin+'/api/verify-academy-qr?x=1']){
  assert.match(await browser(endpoint,()=>assert.fail('unconfigured endpoint fetched')),/temporarily unavailable/);
 }
 assert.throws(()=>configureAcademyQrHtml(html,'https://elsewhere.invalid'),/Unreviewed/);
});
test('export config binds CSP and exact same reviewed relay, no secrets or upstream direct call',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'qr-export-'));
 try{
  await writeFile(join(dir,'verify-academy-certificate.html'),html);await writeFile(join(dir,'verify-academy-certificate.js'),js);
  await configureExport(dir,reviewedOrigin);
  const result=await readFile(join(dir,'verify-academy-certificate.html'),'utf8');
  assert.ok(result.includes('connect-src '+reviewedOrigin+';'));
  assert.ok(result.includes('content="'+reviewedOrigin+'/api/verify-academy-qr"'));
  assert.doesNotMatch(result,/supabase\.co|service_role|ANON_JWT|INGRESS_TOKEN/);
  await assert.rejects(configureExport(dir,reviewedOrigin),/Unexpected exported/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('browser sends proof only through rate-limited managed ingress and fails closed on denial',async()=>{
 const jwt='fixture.'+Buffer.from(JSON.stringify({role:'anon',ref:'yhanxndaqbmuzbdqlblu'})).toString('base64url')+'.fixture';
 const env={BUKLOD_ACADEMY_QR_INGRESS_ACTIVE:'true',BUKLOD_ACADEMY_QR_INGRESS_TOKEN_V1:'Z'.repeat(43),BUKLOD_ACADEMY_QR_ANON_JWT:jwt};
 for(const denied of [false,true]){
  let upstreamCalls=0;
  const ingress=createAcademyQrIngress({env,rateLimit:async()=>({rateLimited:denied}),fetcher:async(url,options)=>{upstreamCalls++;assert.deepEqual(JSON.parse(options.body),{proof});return Response.json({status:'issued',private:'discard'});}});
  const result=await browser(reviewedOrigin+'/api/verify-academy-qr',(url,opts)=>{
   assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');assert.equal(opts.referrerPolicy,'no-referrer');assert.ok(!url.includes(proof));
   return ingress(new Request(url,{...opts,headers:{...opts.headers,Origin:'https://buklod.expo.app'}}));
  });
  assert.match(result,denied?/temporarily unavailable/:/Issuance record confirmed/);assert.equal(upstreamCalls,denied?0:1);
 }
});
