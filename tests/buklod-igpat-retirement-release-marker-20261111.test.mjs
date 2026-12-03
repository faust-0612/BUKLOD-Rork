import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const read = file => readFileSync(file, 'utf8');
const marker = JSON.parse(read('.buklod/scopes/nov11-igpat-retirement-production-marker.json'));

test('Production marker only promotes verified compiled Main RC source', () => {
  assert.equal(marker.baseRef, 'd670b1177c87d7aa1a8eabf1d47a59c024ebf2db');
  assert.equal(marker.sourceMergeSha, marker.baseRef);
  assert.equal(marker.rc.sha, 'b01ac0511010a07fe2e5751d4398b44286f8390c');
  assert.equal(marker.rc.checksPassed, 4);
  assert.equal(marker.rc.androidFiles, 263);
  assert.equal(marker.rc.webFiles, 254);
  assert.deepEqual(marker.allowedPaths, [
    '.buklod/scopes/nov11-igpat-retirement-production-marker.json',
    'tests/buklod-igpat-retirement-release-marker-20261111.test.mjs',
  ]);
});

test('Android OTA and Expo Web production publishing are review-marker only', () => {
  const android = read('.github/workflows/production_android_ota.yml');
  const web = read('.github/workflows/production_web_deploy.yml');
  assert.equal(marker.releasePrefix, 'BUKLOD_CONSOLIDATED_PROD_20261108');
  assert.ok(android.includes("startsWith(github.event.head_commit.message, 'BUKLOD_CONSOLIDATED_PROD_20261108')"));
  assert.ok(web.includes("startsWith(github.event.head_commit.message, 'BUKLOD_CONSOLIDATED_PROD_20261108')"));
  assert.match(android, /--channel production --platform android/);
  assert.match(android, /node scripts\/android-ota-rc\.cjs verify/);
  assert.match(android, /node scripts\/android-ota-rc\.cjs published/);
  assert.match(web, /eas-cli@latest deploy --prod --export-dir dist/);
  assert.equal(marker.target.runtimeVersion, '1.3.2');
  assert.equal(marker.target.androidVersionCode, 30);
  assert.equal(marker.target.androidPackage, 'org.mzbministry.buklod');
  assert.equal(marker.target.easProjectId, '23dad7d0-389a-406e-8dec-08965dab85d8');
  // The historical marker is still pinned to 1.3.2; the separately signed
  // Genesis production RC has its own runtime and must never reuse this OTA.
  const evaluate = (env) => {
    const module = {exports:{}};
    runInNewContext(read('app.config.js'),{module,process:{env}});
    return module.exports({config:{}});
  };
  const legacy = evaluate({APP_VARIANT:'production',EXPO_PUBLIC_APP_ENV:'production',EXPO_PUBLIC_BUKLOD_SEASON2_GENESIS_PREVIEW:'true'});
  assert.equal(legacy.runtimeVersion,marker.target.runtimeVersion);
  assert.equal(legacy.android.package,marker.target.androidPackage);
  assert.equal(legacy.android.versionCode,marker.target.androidVersionCode);
  const profile=JSON.parse(read('eas.json')).build['season2-genesis-production-aab'];
  assert.equal(profile.channel,'production');
  const genesis=evaluate(profile.env);
  assert.equal(genesis.runtimeVersion,'2.0.6-genesis-production-rc');
  assert.equal(genesis.android.package,marker.target.androidPackage);
  assert.equal(genesis.android.versionCode,32);
  assert.notEqual(genesis.runtimeVersion,legacy.runtimeVersion);
  for(const unsafe of [
    {EXPO_PUBLIC_BUKLOD_SEASON2_GENESIS_PREVIEW:'true'},
    {EXPO_PUBLIC_BUKLOD_ARENA_RANKED_ENABLED:'true'},
    {EXPO_PUBLIC_BUKLOD_ARENA_EXPERIMENTAL:'true'},
    {EXPO_PUBLIC_BUKLOD_GENESIS_SHARED_BACKEND_REVIEW:'true'},
    {EXPO_PUBLIC_BUKLOD_GENESIS_GODOT_V206:'false'},
  ]) assert.throws(()=>evaluate({...profile.env,...unsafe}),/Genesis production RC requires exact native flags/);
  const staging=evaluate({...profile.env,APP_VARIANT:'staging',EXPO_PUBLIC_APP_ENV:'staging',EXPO_PUBLIC_BUKLOD_GENESIS_PRODUCTION_RC:'false',EXPO_PUBLIC_BUKLOD_SEASON2_GENESIS_PREVIEW:'true'});
  assert.equal(staging.runtimeVersion,'2.0.6-genesis-godot-ota');
  assert.notEqual(staging.android.package,genesis.android.package);
  const classroom=evaluate({...profile.env,BUKLOD_APP_TARGET:'classroom'});
  assert.equal(classroom.runtimeVersion,'1.3.0');
  assert.notEqual(classroom.android.package,genesis.android.package);
});

test('IGPAT is retired but Marites, Wall and Kingdom content remains in the release source', () => {
  assert.match(read('src/app/igpat/index.tsx'), /export default function RetiredIgpatRoute/);
  assert.match(read('src/app/igpat/create.tsx'), /export default function RetiredIgpatRoute/);
  assert.match(read('src/app/igpat/index.web.tsx'), /export default function RetiredIgpatRoute/);
  assert.match(read('src/app/igpat/create.web.tsx'), /export default function RetiredIgpatRoute/);
  assert.doesNotMatch(read('src/components/BuklodWallQuickLinks.tsx'), /IGPAT|\/igpat/);
  assert.match(read('supabase/migrations/20261111151816_retire_igpat_preserve_history_v1.sql'), /trg_buklod_retired_igpat_write/);
  for (const file of [
    'src/components/BuklodMaritesBoard.tsx',
    'src/components/BuklodMaritesStoryAudio.tsx',
    'src/features/games/trudice/PlaygroundPathGameV2.tsx',
    'src/features/games/kingdom/BuklodKingdomMapPremium.tsx',
    'src/lib/buklodCanonicalAdminEconomy.ts',
    'src/app/personal-home/ptt.web.tsx',
  ]) assert.ok(existsSync(file), file);
});
