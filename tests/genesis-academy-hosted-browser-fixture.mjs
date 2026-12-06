import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { createAcademyPaperProof } from '../supabase/functions/_shared/academy-paper-verification.mjs';

const host = 'https://buklod--qr47602645559.expo.app';
const liveOrigin = 'https://buklod.expo.app';
const endpoint = 'https://yhanxndaqbmuzbdqlblu.supabase.co/functions/v1/buklod-academy-verify-paper-v1';
const edge = 'http://127.0.0.1:8000';
const fixture = 'a1b2c3d4-1234-4567-8000-000000000001';
const key = 'ae'.repeat(32);
const sha = x => createHash('sha256').update(x).digest('hex');
let lookups = 0;

const stub = createServer(async (req, res) => {
  const bytes = [];
  for await (const chunk of req) bytes.push(chunk);
  const valid = req.url === '/rest/v1/rpc/buklod_academy_qr_status_lookup_v1' &&
    req.method === 'POST' && Buffer.concat(bytes).toString() === JSON.stringify({p_award_id:fixture});
  if (valid) lookups++;
  res.writeHead(valid ? 200 : 400, {'Content-Type':'application/json'}).end(
    JSON.stringify(valid ? {status:'ISSUED',paper_status:'READY',private_note:'synthetic'} : {error:'unexpected fixture request'}));
});
stub.listen(0, '127.0.0.1');
await once(stub,'listening');
const worker = spawn('deno', ['run', '--allow-env', '--allow-net=127.0.0.1,0.0.0.0:8000', '--no-lock', '--cached-only', '--node-modules-dir=none', 'supabase/functions/buklod-academy-verify-paper-v1/index.ts'], {
  cwd: process.env.ACADEMY_DENO_FIXTURE,
  env: {...process.env, SUPABASE_URL:'http://127.0.0.1:'+stub.address().port,
    SUPABASE_SERVICE_ROLE_KEY:'fixture-only', BUKLOD_ACADEMY_QR_ENABLED:'true', BUKLOD_ACADEMY_QR_KEY_V1:key},
  stdio:['ignore','inherit','inherit'],
});
let browser;
try {
  for (let attempt=0; ; attempt++) {
    if (worker.exitCode !== null) throw Error('Deno verifier exited');
    const ready = await fetch(edge,{method:'OPTIONS',headers:{Origin:liveOrigin}}).then(r=>r.status===204,()=>false);
    if (ready) break;
    assert.ok(attempt<150, 'Deno verifier did not start');
    await new Promise(r=>setTimeout(r,400));
  }
  for (const ext of ['html','js','css']) {
    const file='verify-academy-certificate.'+ext;
    const asset=await fetch(host+'/'+file,{redirect:'error'});
    assert.equal(asset.status,200);
    assert.equal(sha(Buffer.from(await asset.arrayBuffer())),sha(await readFile('public/'+file)));
  }
  browser=await chromium.launch();
  const page=await browser.newPage({serviceWorkers:'block'});
  let browserPosts=0;
  await page.route('**/*',async route=>{
    const request = route.request();
    const url = request.url();
    if(url.startsWith(host+'/')) return route.continue();
    if(url !== endpoint) return route.abort();
    if(request.method()==='OPTIONS') return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':host,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'content-type'}});
    assert.equal(request.method(),'POST');
    assert.equal(new URL(url).search,'');
    browserPosts++;
    const reply=await fetch(edge,{method:'POST',headers:{Origin:liveOrigin,'Content-Type':'application/json'},body:request.postData()});
    const body=await reply.text();
    assert.deepEqual(JSON.parse(body),{status:'issued'});
    return route.fulfill({status:reply.status,headers:{'Content-Type':'application/json','Access-Control-Allow-Origin':host},body});
  });
  const token=await createAcademyPaperProof(fixture,key);
  await page.goto(host+'/verify-academy-certificate.html#'+token);
  await page.waitForFunction(()=>document.getElementById('result')?.textContent==='Issuance record confirmed.');
  assert.equal(browserPosts,1);
  assert.equal(lookups,1);
  console.log('ACADEMY_BROWSER_TO_DENO_PASS verified static preview + isolated backend; no prod request');
} finally {
  await browser?.close();
  worker.kill();
  stub.close();
}
