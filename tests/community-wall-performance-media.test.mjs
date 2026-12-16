import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
function harness() {
  const metrics = [];
  const code = stripTypeScriptTypes(readFileSync('src/lib/communityMediaPrefetch.ts', 'utf8'))
    .replace(/import\s+[\s\S]*?from\s+['"][^'"]+['"];?/g, '')
    .replace(/^export\s+/gm, '');
  const api = vm.runInNewContext(code + '\n({ runCommunityMediaPrefetch, planCommunityMediaPrefetch })', {
    ExpoImage: {},
    recordCommunityFeedMetric: metric => metrics.push(metric),
    classifyNetworkQuality: () => 'normal',
    communityPhotoPrefetchBudget: quality => quality === 'offline' ? { concurrency: 0, burst: 0 } : quality === 'degraded' ? { concurrency: 1, burst: 2 } : { concurrency: 2, burst: 8 },
  });
  return { ...api, metrics };
}
test('overlapping refreshes cannot exceed the global speculative download budget', async () => {
  const { runCommunityMediaPrefetch } = harness();
  let active = 0, peak = 0;
  const releases = [];
  const deps = { load: async () => {
    active++; peak = Math.max(peak, active);
    await new Promise(resolve => releases.push(resolve)); active--;
  }};
  const first = runCommunityMediaPrefetch(['https://example.test/a', 'https://example.test/b'], { quality: 'normal', deps });
  const second = await runCommunityMediaPrefetch(['https://example.test/c', 'https://example.test/d'], { quality: 'normal', deps });
  assert.equal(peak, 2);
  assert.equal(second.skipped, 2);
  releases.forEach(resolve => resolve());
  const result = await first;
  assert.equal(result.misses, 2);
  assert.equal(active, 0);
});
test('offline downloads nothing, failures are not reported as cache hits, and the cap recovers', async () => {
  const { runCommunityMediaPrefetch, metrics } = harness();
  let calls = 0;
  const offline = await runCommunityMediaPrefetch(['https://example.test/a'], { quality: 'offline', deps: { load: async () => { calls++; } } });
  assert.equal(offline.jobs.length, 0);
  assert.equal(calls, 0);
  const failure = await runCommunityMediaPrefetch(['https://example.test/b'], { quality: 'normal', deps: { load: async () => { throw new Error('failed'); } } });
  assert.equal(failure.failures, 1);
  assert.equal(metrics.at(-1).status, 'error');
  const retry = await runCommunityMediaPrefetch(['https://example.test/b'], { quality: 'normal', deps: { load: async () => { calls++; } } });
  assert.equal(retry.misses, 1);
  assert.equal(calls, 1);
});
test('Android visible-only photo priority is not weakened', () => {
  const policy = readFileSync('src/lib/communityMediaPrefetchPolicy.ts', 'utf8');
  const allow = vm.runInNewContext(stripTypeScriptTypes(policy).replace('export ', '') +
    '\nallowBackgroundCommunityPhotoPrefetch');
  for (const platform of ['android','ios','web']) {
    for (const quality of ['normal','degraded','offline']) assert.equal(allow(platform,quality),false);
  }
});

test('fair feed uses existing authorized media hydration and retains cached rows on failed rotation',()=>{
 const wall=readFileSync('src/app/(tabs)/buklod.tsx','utf8');
 assert.match(wall,/let feedRows=\s*onlyVisiblePosts\(\(data\?\?\[\]\) as any\[\]\)/);
 assert.match(wall,/loadCommunityPostMediaByPostIds\(postIds\)/);
 assert.match(wall,/preservePendingCommunityWallMedia\(previous, next\)/);
 assert.match(wall,/if\(appendPage186L\) return -1/);
 assert.match(wall,/setPosts\(previous => previous.length \? previous : onlyVisiblePosts\(cachedPosts\)\)/);
});
