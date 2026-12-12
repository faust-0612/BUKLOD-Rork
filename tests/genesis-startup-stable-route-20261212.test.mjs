import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
test('native cinematic waits for route and device readiness independently', () => {
 const s=read('src/features/season2/genesis/GenesisCinematicStartup.tsx');
 assert.match(s,/!holdDone \|\| !chromeReady \|\| !routeReady/);
 assert.match(s,/subscribeBuklodStartupRouteReady/);
 assert.match(s,/clearTimeout\(routeBackup\)/);
});
test('web Genesis keeps animation opaque until route is ready', () => {
 const s=read('src/components/BuklodMainBrandIntro.web.tsx');
 assert.match(s,/!animationDone \|\| !routeReady/);
 assert.match(s,/opacity: genesisPreview \? 1 : 0/);
 assert.match(s,/unsubscribe\(\)/);
});
test('route readiness waits for committed non-index path and never redirects', () => {
 const s=read('src/components/BuklodGenesisStartupRouteBridge.tsx');
 assert.match(s,/path === '\/'/);
 assert.match(s,/requestAnimationFrame\(markBuklodStartupRouteReady\)/);
 assert.doesNotMatch(s,/router\.(replace|push)|<Redirect/);
 assert.match(read('src/app/_layout.tsx'),/<BuklodGenesisStartupRouteBridge \/>/);
});
test('Genesis entry waits for observed PUBLIC and does not send hydrating profile to onboarding', () => {
 for(const path of ['src/app/index.tsx','src/app/index.web.tsx']) {
  const s=read(path);
  assert.match(s,/if \(!isGenesisPreviewBuild\(\)\) setBootReady\(true\)/);
  assert.match(s,/scope_type ===\s*'PUBLIC'/);
  assert.match(s,/complianceLoading/);
 }
 const s=read('src/app/(tabs)/_layout.tsx');
 assert.match(s,/!profile[\s\S]*?membershipState === 'loading'[\s\S]*?href="\/onboarding"/);
});
test('one-shot route notification remains independent from chrome notification', () => {
 const s=read('src/lib/buklodStartupChrome.ts');
 assert.match(s,/let routeReady = false/);
 assert.match(s,/if \(routeReady\) return/);
 assert.match(s,/routeListeners.clear\(\)/);
});
