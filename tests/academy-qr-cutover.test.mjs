import assert from 'node:assert/strict';
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import vm from 'node:vm';

const current = process.cwd();
const repo = process.env.ACADEMY_BASE || current;
const source = await readFile(path.join(current,'supabase/functions/buklod-academy-verify-paper-v1/index.ts'),'utf8');
const { academyPaperPublicStatus, createAcademyPaperProof, academyPaperVerificationLink } =
  await import(pathToFileURL(path.join(repo,'supabase/functions/_shared/academy-paper-verification.mjs')));
const origin = 'https://buklod.expo.app';
const key = 'c1'.repeat(32);
const awardId = 'a1b2c3d4-1234-4567-8000-000000000001';
const proof = await createAcademyPaperProof(awardId,key);
const dep = createRequire(path.join(process.env.ACADEMY_TEST_DEPENDENCIES || current, 'package.json'));

async function scanFixturePdf(proof) {
  const dir = await mkdtemp(path.join(tmpdir(),'academy-qr-fixture-'));
  try {
    const { PDFDocument } = dep('pdf-lib');
    const qr = dep('qrcode');
    const { PNG } = dep('pngjs');
    const jsQR = dep('jsqr');
    const doc = await PDFDocument.create();
    const page = doc.addPage([842,595]);
    const link = academyPaperVerificationLink(proof);
    const embedded = await doc.embedPng(await qr.toBuffer(link,{width:352,margin:4,errorCorrectionLevel:'M'}));
    page.drawText('SYNTHETIC QA CERTIFICATE: no real recipient', {x:100,y:440});
    page.drawImage(embedded,{x:(842-88)/2,y:91,width:88,height:88});
    const src = path.join(dir,'fixture.pdf');
    const output = path.join(dir,'scan');
    await writeFile(src, await doc.save());
    execFileSync('pdftoppm',['-f','1','-l','1','-r','300','-png','-singlefile',src,output]);
    const png = PNG.sync.read(await readFile(output+'.png'));
    const result = jsQR(new Uint8ClampedArray(png.data),png.width,png.height);
    assert.equal(result?.data,link,'QR data must survive rendering the PDF page');
    return new URL(result.data);
  } finally { await rm(dir,{recursive:true,force:true}); }
}
const makeHandler = ({ enabled='true', rpc }) => {
  let handler;
  const ts = source.replace(/^import .+;$/gm,'');
  vm.runInNewContext(stripTypeScriptTypes(ts), {
    academyPaperPublicStatus, TextDecoder, Uint8Array, Response,
    createClient: () => ({ rpc }),
    Deno: { env: { get: k => ({
      BUKLOD_ACADEMY_QR_ENABLED: enabled, BUKLOD_ACADEMY_QR_KEY_V1: key,
      SUPABASE_URL:'https://example.invalid', SUPABASE_SERVICE_ROLE_KEY:'fixture-only',
    })[k] }, serve: f => { handler = f; } },
  });
  return handler;
};
const request = (value, options={}) => new Request(origin + '/fixture', {
  method: 'POST',
  headers: { Origin: origin, 'Content-Type': 'application/json', ...options },
  body: JSON.stringify({ proof: value }),
});

test('standby returns 503 without using lookup', async () => {
  const h = makeHandler({enabled:'false',rpc:() => assert.fail('standby called DB')});
  assert.equal((await h(request(proof))).status,503);
});

test('Edge rejects wrong origin, oversized input and invalid proof without lookup', async () => {
  const h = makeHandler({rpc:() => assert.fail('untrusted input called DB')});
  assert.equal((await h(request(proof,{Origin:'https://example.invalid'}))).status,403);
  assert.equal((await h(request('x'.repeat(300)))).status,400);
  assert.deepEqual(await (await h(request('wrong'))).json(),{ status: 'not_verified' });
});

test('authenticated synthetic proof returns 429 when database lookup budget is exhausted', async () => {
  const h = makeHandler({rpc: async (name,args) => {
    assert.equal(name,'buklod_academy_qr_status_lookup_v1');
    assert.equal(args.p_award_id,awardId);
    return {data:{limited:true}};
  }});
  const result = await h(request(proof));
  assert.equal(result.status,429);
  assert.deepEqual(await result.json(),{status:'unavailable'});
});

test('database failure does not give a false verified response', async () => {
  const h = makeHandler({rpc:async () => ({error:new Error('fixture failure')})});
  assert.equal((await h(request(proof))).status,503);
});

test('isolated host serves canonical HTML, JS and CSS and handles a valid synthetic QR through Edge',async t => {
  const types = {'/verify-academy-certificate.html':'text/html',
                 '/verify-academy-certificate.css':'text/css',
                 '/verify-academy-certificate.js':'text/javascript'};
  const server = createServer(async (req,res) => {
    try {
      const type = types[req.url];
      if (!type) { res.writeHead(404).end(); return; }
      const body = await readFile(path.join(repo,'public',req.url.slice(1)));
      res.writeHead(200,{'Content-Type':type}).end(body);
    } catch {res.writeHead(500).end();}
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(() => server.close());
  const local = 'http://127.0.0.1:' + server.address().port;
  const h = makeHandler({rpc: async (name,args) => {
    assert.equal(name,'buklod_academy_qr_status_lookup_v1');
    assert.equal(args.p_award_id,awardId);
    return {data:{status:'ISSUED',paper_status:'READY',private_note:'must not escape'}};
  }});
  for (const [url,mime] of Object.entries(types)) {
    const res = await fetch(local + url);
    assert.equal(res.status,200);
    assert.equal(res.headers.get('content-type'),mime);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()),await readFile(path.join(repo,'public',url.slice(1))));
  }
  const output = {textContent:''};
  const scanned = await scanFixturePdf(proof);
  assert.equal(scanned.origin, origin);
  assert.equal(scanned.pathname, '/verify-academy-certificate.html');
  assert.equal(scanned.search, '');
  await vm.runInNewContext(await (await fetch(local + '/verify-academy-certificate.js')).text(), {
    document:{getElementById:()=>output}, location:scanned,
    AbortSignal, fetch: async (url,opts) => {
      assert.equal(new URL(url).hash,'');
      assert.equal(new URL(url).search,'');
      const res = await h(new Request(url,{...opts,headers:{...opts.headers,Origin:origin}}));
      assert.deepEqual(await res.clone().json(),{status:'issued'});
      return res;
    },
  });
  assert.equal(output.textContent,'Issuance record confirmed.');
});
