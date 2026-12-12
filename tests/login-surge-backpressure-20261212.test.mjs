import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createBuklodR4RequestShield } from '../src/lib/buklodR4RequestShield.ts';

test('surge: identical expensive reads share overload, expire, and recover; other accounts and writes stay independent', async () => {
  const originalNow = Date.now;
  let now = originalNow();
  Date.now = () => now;
  const calls = [];
  let status = 503;
  const fetch = createBuklodR4RequestShield(async (url, init) => {
    calls.push([url, init.headers.authorization]);
    return new Response(JSON.stringify({ status }), { status, headers: { 'content-type': 'application/json' } });
  });
  const url = 'https://example.test/rest/v1/rpc/get_buklod_post_comment_previews_v1';
  const request = (account, target = url) => fetch(target, { method: 'POST', headers: { authorization: 'Bearer ' + account }, body: '{}' });
  try {
    const a = await request('surge-a');
    assert.equal(a.status, 503);
    const b = await request('surge-a');
    assert.equal(b.status, 503);
    assert.deepEqual(await b.json(), { status: 503 });
    assert.equal(calls.length, 1);
    await request('surge-b');
    assert.equal(calls.length, 2);
    const gate = 'https://example.test/rest/v1/rpc/get_client_runtime_config';
    await request('surge-a', gate);
    await request('surge-a', gate);
    assert.equal(calls.length, 4);
    const write = 'https://example.test/rest/v1/rpc/buklod_connect_mark_direct_read';
    await request('surge-a', write);
    await request('surge-a', write);
    assert.equal(calls.length, 6);
    now += 4_001;
    status = 200;
    assert.equal((await request('surge-a')).status, 200);
    assert.equal(calls.length, 7);
    assert.equal((await request('surge-a')).status, 200);
    assert.equal(calls.length, 7);
  } finally {
    Date.now = originalNow;
  }
});

test('surge: permanent validation failures are not negatively cached', async () => {
  let calls = 0;
  const fetch = createBuklodR4RequestShield(async () => {
    calls++;
    return new Response('{}', { status: 403 });
  });
  const request = () => fetch('https://example.test/rest/v1/rpc/get_buklod_post_media_v2', { method: 'POST', headers: { authorization: 'Bearer surge-c' }, body: '{}' });
  assert.equal((await request()).status, 403);
  assert.equal((await request()).status, 403);
  assert.equal(calls, 2);
});

test('surge: password path retains single-flight and no automatic replay', () => {
  const source = readFileSync(new URL('../src/lib/buklodAuthResilience.ts', import.meta.url), 'utf8');
  const start = source.indexOf('export async function signInWithPasswordResilient');
  const end = source.indexOf('export type BuklodAccountLifecycleResult', start);
  const grant = source.slice(start, end);
  assert.ok(grant.indexOf('passwordSignInInFlight)') < grant.indexOf('passwordOverloadUntil ?? 0'));
  assert.ok(grant.indexOf('passwordOverloadUntil ?? 0') < grant.indexOf('.signInWithPassword(credentials)'));
  assert.equal((grant.match(/\.signInWithPassword\(credentials\)/g) || []).length, 1);
  assert.match(grant, /\[429, 500, 502, 503, 504, 522\]\.includes\(authErrorStatus\(result.error\)\)/);
  assert.match(grant, /passwordOverloadUntil = Date\.now\(\) \+ 3_000 \+ Math\.floor\(Math\.random\(\) \* 3_001\)/);
});
