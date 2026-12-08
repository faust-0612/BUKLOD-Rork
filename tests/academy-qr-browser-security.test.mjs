import test from 'node:test';import assert from 'node:assert/strict';import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const reviewedOrigin='https://buklod-academy-qr.vercel.app';
import {createAcademyQrIngress} from '../services/academy-qr-ingress/academy-qr-ingress.mjs';
const html=await readFile(new URL('../public/verify-academy-certificate.html',import.meta.url),'utf8');
const js=await readFile(new URL('../public/verify-academy-certificate.js',import.meta.url),'utf8');
const proof='v1.'+'a'.repeat(59);
async function browser(endpoint,fetcher,clock={setTimeout,clearTimeout}){
 const output={textContent:''};
 await runInNewContext(js,{document:{getElementById:()=>output,querySelector:()=>({content:endpoint})},location:{hash:'#'+proof},AbortSignal:{},AbortController,...clock,fetch:fetcher});
 return output.textContent;
}
test('unconfigured or unreviewed host never receives opaque certificate proof',async()=>{
 assert.match(html,/connect-src 'none'/);assert.doesNotMatch(js,/supabase\.co/);
 for(const endpoint of ['', 'https://elsewhere.invalid/api/verify-academy-qr',reviewedOrigin+'.evil.test/api/verify-academy-qr',reviewedOrigin+'/api/verify-academy-qr?x=1']){
  assert.match(await browser(endpoint,()=>assert.fail('unconfigured endpoint fetched')),/temporarily unavailable/);
 }
});
test('packaging rejects a proposed origin and caller-supplied receipts without changing the export', async () => {
 const entry = fileURLToPath(new URL('../scripts/configure-academy-qr-web-export.mjs', import.meta.url));
 const dir = await mkdtemp(join(tmpdir(), 'qr-export-'));
 const page = join(dir, 'verify-academy-certificate.html');
 const client = join(dir, 'verify-academy-certificate.js');
 try {
  await writeFile(page, html);
  await writeFile(client, js);
  const receipt = {receiptId: 'synthetic', sourceSha: 'a'.repeat(40), archiveSha256: 'b'.repeat(64)};
  const receiptPath = join(dir, 'receipt.json');
  await writeFile(receiptPath, JSON.stringify(receipt));
  for (const extra of [[], [receiptPath]]) {
   const env = extra.length ? {
    BUKLOD_SEASON2_RELEASE_APPROVAL_JSON: JSON.stringify({androidOta: receipt}),
    BUKLOD_GENESIS_BACKEND_CUTOVER_JSON: JSON.stringify(receipt),
   } : {};
   const result = spawnSync(process.execPath, [entry, dir, reviewedOrigin, ...extra], {env, encoding: 'utf8'});
   assert.ifError(result.error);
   assert.equal(result.status, 1);
   assert.match(result.stderr, /protected web artifact approval unavailable/);
   assert.equal(await readFile(page, 'utf8'), html);
   assert.equal(await readFile(client, 'utf8'), js);
  }
 } finally {
  await rm(dir, {recursive: true, force: true});
 }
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

test('Android browser without AbortSignal.timeout still verifies through the reviewed relay',async()=>{
 let timeout, cleared;
 const result=await browser(reviewedOrigin+'/api/verify-academy-qr',async(_url,options)=>{
   assert.equal(options.signal.aborted,false);
   return Response.json({status:'issued'});
 },{setTimeout(callback,ms){assert.equal(ms,8000);timeout=callback;return 1;},clearTimeout(id){cleared=id;}});
 assert.equal(typeof timeout,'function');
 assert.equal(cleared,1);
 assert.match(result,/Issuance record confirmed/);
});
test('a stalled verification request times out without exposing a credential or starting a retry',async()=>{
 let expire, calls=0, cleared=false;
 const result=browser(reviewedOrigin+'/api/verify-academy-qr',(_url,options)=>{
   calls++;
   return new Promise((_resolve,reject)=>{
     options.signal.addEventListener('abort',()=>reject(new Error('fixture timeout')),{once:true});
   });
 },{setTimeout(callback,ms){assert.equal(ms,8000);expire=callback;return 2;},clearTimeout(id){assert.equal(id,2);cleared=true;}});
 assert.equal(typeof expire,'function');
 expire();
 assert.match(await result,/temporarily unavailable/);
 assert.equal(calls,1);
 assert.equal(cleared,true);
});
