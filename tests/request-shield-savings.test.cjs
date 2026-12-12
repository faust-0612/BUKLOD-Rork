const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { stripTypeScriptTypes } = require('node:module');

const root = process.env.BUKLOD_TEST_ROOT || path.resolve(__dirname, '..');
const code = stripTypeScriptTypes(
  fs.readFileSync(path.join(root, 'src/lib/buklodR4RequestShield.ts'), 'utf8')
).replace(/^export\s+/gm, '');

function makeShield(baseFetch) {
  delete globalThis.__BUKLOD_R4_REQUEST_SHIELD__;
  return new Function('baseFetch', code +
    '\nreturn { fetch: createBuklodR4RequestShield(baseFetch), stats: getBuklodR4RequestShieldStats };'
  )(baseFetch);
}

const countUrl = 'https://project.supabase.co/rest/v1/rpc/buklod_internal_share_count_v2';
const writeUrl = 'https://project.supabase.co/rest/v1/rpc/buklod_internal_share_post_v2';
const countRequest = (token, postId = 'post-a') => ({
  method: 'POST',
  headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
  body: JSON.stringify({ p_post_id: postId }),
});

test('actual local accounting records 40 concurrent reads as one upstream call', async () => {
  let networkCalls = 0;
  const { fetch, stats } = makeShield(async () => {
    networkCalls += 1;
    await new Promise(resolve => setTimeout(resolve, 10));
    return new Response('7', { status: 200 });
  });
  const responses = await Promise.all(Array.from({ length: 40 }, () =>
    fetch(countUrl, countRequest('account-a'))));
  assert.deepEqual(await Promise.all(responses.map(r => r.text())),
    Array(40).fill('7'));
  assert.equal(networkCalls, 1);
  const first = stats();
  assert.equal(first.eligible, 40);
  assert.equal(first.upstream, 1);
  assert.equal(first.inFlightShares, 39);
  assert.equal(first.cacheHits, 0);
  assert.equal(first.savedUpstreamRequests, 39);
  assert.equal(first.savingsPercent, 97.5);
  assert.equal(first.operations[0].operation, 'buklod_internal_share_count_v2');

  assert.equal((await fetch(countUrl, countRequest('account-a'))).status, 200);
  const second = stats();
  assert.equal(networkCalls, 1);
  assert.equal(second.cacheHits, 1);
  assert.equal(second.savingsPercent, 97.6);
});

test('authorization and post identity isolate cached reads; writes still invalidate', async () => {
  let count = 0;
  const { fetch, stats } = makeShield(async (url) => {
    if (String(url).includes('/buklod_internal_share_post_v2')) {
      count += 1;
      return new Response(String(count), { status: 200 });
    }
    return new Response(String(count), { status: 200 });
  });

  await fetch(countUrl, countRequest('account-a', 'post-a'));
  await fetch(countUrl, countRequest('account-b', 'post-a'));
  await fetch(countUrl, countRequest('account-a', 'post-b'));
  assert.equal(stats().upstream, 3);

  await fetch(writeUrl, {
    method: 'POST',
    headers: { Authorization: 'Bearer account-a' },
    body: JSON.stringify({ p_post_id: 'post-a', p_target_kind: 'PUBLIC_WALL' }),
  });
  await fetch(countUrl, countRequest('account-a', 'post-a'));
  assert.equal(stats().upstream, 4);
  assert.equal(stats().operations.length, 1);
});

test('metrics contain no user identifiers, raw query bodies or auth tokens', async () => {
  const { fetch, stats } = makeShield(async () => new Response('1'));
  await fetch(countUrl, countRequest('private-Bearer-token-XYZ', 'secret-post-id'));
  const output = JSON.stringify(stats());
  assert.doesNotMatch(output, /private-Bearer-token-XYZ/);
  assert.doesNotMatch(output, /secret-post-id/);
  assert.match(output, /buklod_internal_share_count_v2/);
});


test('membership reads coalesce simultaneous calls but never reuse a completed pending status', async () => {
  for (const rpc of ['buklod_my_scopes', 'buklod_my_clusters', 'buklod_discover_clusters', 'buklod_cluster_details', 'buklod_cluster_pending_requests']) {
    let calls = 0;
    let status = 'PENDING';
    const { fetch, stats } = makeShield(async () => {
      calls++;
      const captured = status;
      await new Promise(resolve => setTimeout(resolve, 10));
      return new Response(captured);
    });
    const url = 'https://project.supabase.co/rest/v1/rpc/' + rpc;
    const req = countRequest('account-a');
    const before = await Promise.all(Array.from({ length: 8 }, () => fetch(url, req)));
    assert.deepEqual(await Promise.all(before.map(response => response.text())), Array(8).fill('PENDING'));
    assert.equal(calls, 1);
    status = 'ACTIVE';
    assert.equal(await (await fetch(url, req)).text(), 'ACTIVE');
    assert.equal(calls, 2);
    assert.equal(stats().cacheHits, 0);
    await fetch(url, countRequest('account-b'));
    assert.equal(calls, 3);
  }
});

test('successful cluster approval detaches an older in-flight membership snapshot', async () => {
  let status = 'PENDING';
  let finishOld;
  let reads = 0;
  const url = 'https://project.supabase.co/rest/v1/rpc/buklod_my_scopes';
  const mutation = 'https://project.supabase.co/rest/v1/rpc/buklod_review_cluster_request';
  const { fetch } = makeShield(async (url) => {
    if (String(url).endsWith('buklod_review_cluster_request')) {
      status = 'ACTIVE';
      return new Response('ok');
    }
    reads++;
    const captured = status;
    if (reads === 1) await new Promise(resolve => { finishOld = resolve; });
    return new Response(captured);
  });
  const req = countRequest('account-a');
  const old = fetch(url, req);
  while (!finishOld) await new Promise(resolve => setTimeout(resolve, 1));
  await fetch(mutation, req);
  assert.equal(await (await fetch(url, req)).text(), 'ACTIVE');
  finishOld();
  assert.equal(await (await old).text(), 'PENDING');
  assert.equal(await (await fetch(url, req)).text(), 'ACTIVE');
});
