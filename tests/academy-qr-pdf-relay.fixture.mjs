import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { createAcademyQrIngress } from '../services/academy-qr-ingress/academy-qr-ingress.mjs';
import { academyPaperVerificationLink, createAcademyPaperProof, readAcademyPaperProof } from '../supabase/functions/_shared/academy-paper-verification.mjs';

const dep = createRequire(path.resolve(process.env.ACADEMY_TEST_DEPENDENCIES || '.', 'package.json'));
const readSource = name => readFile(new URL('../' + name, import.meta.url), 'utf8');
const award = {id: 'a1b2c3d4-1234-4567-8000-000000000001'};
const key = '12'.repeat(32);

async function scanPdf() {
  const source = await readSource('supabase/functions/buklod-academy-paper-v1/index.ts');
  // Run just the production QR drawing statements. Storage and issuance stay outside the fixture.
  const drawing = source.split("if(Deno.env.get('BUKLOD_ACADEMY_QR_ISSUANCE_ENABLED')==='true'){")[1]?.split('\n  }')[0];
  assert.ok(drawing?.includes('page.drawImage'), 'locate the production PDF QR drawing block');
  const pdf = await dep('pdf-lib').PDFDocument.create();
  const page = pdf.addPage([842, 595]);
  await runInNewContext('(async () => {' + drawing + '})()', {
    Deno: {env: {get(name) { assert.equal(name, 'BUKLOD_ACADEMY_QR_KEY_V1'); return key; }}},
    QRCode: dep('qrcode'), createAcademyPaperProof, academyPaperVerificationLink, award,
    pdf, page, W: page.getWidth(), drawCentered() {}, regular: {}, colors: {},
  });
  const dir = await mkdtemp(path.join(tmpdir(), 'academy-synthetic-'));
  try {
    const file = path.join(dir, 'fixture.pdf');
    const scan = path.join(dir, 'scan');
    await writeFile(file, await pdf.save());
    execFileSync('pdftoppm', ['-singlefile', '-r', '200', '-png', file, scan]);
    const png = dep('pngjs').PNG.sync.read(await readFile(scan + '.png'));
    const decoded = dep('jsqr')(new Uint8ClampedArray(png.data), png.width, png.height);
    assert.ok(decoded, 'decode rendered PDF QR');
    return new URL(decoded.data);
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
}

test('scanned PDF entry uses only the protected relay and respects denial and rollback', async () => {
  const entry = await scanPdf();
  assert.equal(entry.origin + entry.pathname + entry.search, 'https://buklod.expo.app/verify-academy-certificate.html');
  const proof = entry.hash.slice(1);
  assert.equal(await readAcademyPaperProof(proof, key), award.id);
  const html = await readSource('public' + entry.pathname);
  const client = await readSource('public' + /<script src="(\/verify-academy-certificate\.js)" defer>/.exec(html)[1]);
  const packagedEndpoint = /<meta name="buklod-academy-qr-ingress" content="([^"]*)">/.exec(html)[1];
  assert.equal(packagedEndpoint, '');
  assert.match(html, /connect-src 'none'/);
  const endpoint = 'https://buklod-academy-qr.vercel.app/api/verify-academy-qr';
  const payload = Buffer.from(JSON.stringify({role:'anon', ref:'yhanxndaqbmuzbdqlblu'})).toString('base64url');
  const env = {BUKLOD_ACADEMY_QR_INGRESS_ACTIVE:'true', BUKLOD_ACADEMY_QR_INGRESS_TOKEN_V1:'Z'.repeat(43),
    BUKLOD_ACADEMY_QR_ANON_JWT:'fixture.' + payload + '.fixture'};
  let limited = false;
  let downstream = 0;
  let upstream = 0;
  let body;
  const relay = createAcademyQrIngress({env, rateLimit: async () => ({rateLimited:limited}), fetcher: async (_, options) => {
    upstream++;
    assert.deepEqual(JSON.parse(options.body), {proof});
    return Response.json({status:'issued', private_note:'synthetic'});
  }});
  async function render(config, origin = entry.origin) {
    const result = {};
    body = undefined;
    await runInNewContext(client, {location: entry, AbortController, setTimeout, clearTimeout,
      document: {getElementById: () => result, querySelector: () => ({content:config})},
      fetch: async (url, options) => {
        downstream++;
        assert.equal(url, endpoint);
        assert.equal(options.redirect, 'error');
        const response = await relay(new Request(url, {...options, headers:{...options.headers, Origin:origin}}));
        body = [response.status, await response.clone().json()];
        return response;
      }});
    return result.textContent;
  }
  assert.match(await render(packagedEndpoint), /temporarily unavailable/);
  assert.equal(downstream, 0);
  assert.equal(await render(endpoint), 'Issuance record confirmed.');
  assert.deepEqual(body, [200, {status:'issued'}]);
  assert.equal(upstream, 1);
  assert.match(await render(endpoint, 'https://fixture.invalid'), /temporarily unavailable/);
  assert.deepEqual(body, [403, {status:'unavailable'}]);
  limited = true;
  assert.match(await render(endpoint), /temporarily unavailable/);
  assert.deepEqual(body, [429, {status:'unavailable'}]);
  limited = false;
  env.BUKLOD_ACADEMY_QR_INGRESS_ACTIVE = 'false';
  assert.match(await render(endpoint), /temporarily unavailable/);
  assert.deepEqual(body, [503, {status:'unavailable'}]);
  assert.equal(upstream, 1);
});
