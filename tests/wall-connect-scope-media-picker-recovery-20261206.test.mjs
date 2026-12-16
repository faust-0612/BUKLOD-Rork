import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const source = readFileSync('src/lib/buklodResilientMediaPicker.ts', 'utf8');
// Exercise the actual adapter against a fake native bridge, without React Native
// or native permissions in the dependency-free CI runner.
function harness(os, responses = []) {
  const calls = [], alerts = [];
  const code = stripTypeScriptTypes(source)
    .replace(/^import .*;$/gm, '')
    .replace(/export (async function|function)/g, '$1');
  const api = runInNewContext(code + '\n;({launchResilientMediaLibrary,chooseAndroidMediaSource})', {
    Platform: { OS: os },
    Alert: { alert: (...args) => alerts.push(args) },
    ImagePicker: { launchImageLibraryAsync: async options => {
      calls.push(options);
      const next = responses.shift();
      if (next instanceof Error) throw next;
      return next;
    } },
  });
  return { ...api, calls, alerts };
}
const canceled = { canceled: true, assets: null };
const asset = { canceled: false, assets: [{ uri: 'file:///local.mp4', type: 'video', duration: 25000 }] };

test('Android alternative preserves video metadata and duration limits', async () => {
  const h = harness('android', [asset]);
  const pending = h.launchResilientMediaLibrary({ mediaTypes: ['videos'], videoMaxDuration: 30 });
  h.alerts[0][2][1].onPress();
  assert.equal(await pending, asset);
  assert.equal(h.calls[0].legacy, true);
  assert.equal(h.calls[0].videoMaxDuration, 30);
  assert.equal(h.calls[0].mediaTypes[0], 'videos');
});
test('provider rejection retries once; cancellation never reopens', async () => {
  const h = harness('android', [new Error('unavailable'), canceled]);
  const pending = h.launchResilientMediaLibrary({ mediaTypes: ['images'] });
  h.alerts[0][2][2].onPress();
  assert.equal(await pending, canceled);
  assert.equal(h.calls.length, 2);
  assert.equal(h.calls[0].legacy, false);
  assert.equal(h.calls[1].legacy, true);
  const c = harness('android', [canceled]);
  const p = c.launchResilientMediaLibrary({});
  c.alerts[0][2][2].onPress();
  assert.equal(await p, canceled);
  assert.equal(c.calls.length, 1);
});
test('legacy failure returns cancellation and a helpful message', async () => {
  const h = harness('android', [new Error('unavailable')]);
  const p = h.launchResilientMediaLibrary({});
  h.alerts[0][2][1].onPress();
  assert.equal((await p).canceled, true);
  assert.equal(h.calls.length, 1);
  assert.equal(h.alerts[1][0], 'Media unavailable');
});
test('Android source dialog dismissal never opens provider', async () => {
  const h = harness('android');
  const p = h.launchResilientMediaLibrary({});
  h.alerts[0][3].onDismiss();
  assert.equal((await p).canceled, true);
  assert.equal(h.calls.length, 0);
});
for (const os of ['web','ios']) test(os + ' retains immediate original picker gesture', async () => {
  const h = harness(os, [asset]);
  const options = { mediaTypes: ['videos'], quality: 1 };
  const pending = h.launchResilientMediaLibrary(options);
  assert.equal(h.calls[0], options);
  assert.equal(await pending, asset);
  assert.equal(h.alerts.length, 0);
});
test('Wall retains photo-only fallback, limits and alternate source before gallery', () => {
  const wall = readFileSync('src/lib/buklodPickCommunityPhotos.ts','utf8');
  assert.equal((wall.match(/await chooseAndroidMediaSource\(\)/g)||[]).length, 1);
  assert.match(wall, /if \(pickerOptions\.legacy\) throw originalError/);
  assert.match(wall, /type: 'image\/\*'/);
  assert.match(wall, /if \(remainingPhotos <= 0\) throw legacyError/);
  assert.doesNotMatch(wall, /videoMaxDuration/);
  assert.match(wall, /mediaTypes: \['images'\]/);
  assert.match(wall, /options.hasVideo \|\| options.photoRemaining < 1/);
  assert.match(wall, /pickCommunityPhotos\(\{remaining:1, maxPhotos:1\}\)/);
  assert.match(wall, /photos, videoAsset:null/);
  assert.match(wall, /slice\(0, remainingPhotos\)/);
});
test('Connect, scoped Community, Cluster home and Bulletin use shared recovery', () => {
  for (const [file, count] of [
    ['src/lib/buklodConnect.ts',2],
    ['src/lib/buklodScopeHomeAssets.ts',1],
    ['src/components/BuklodExclusiveScopeCommunity.tsx',2],
    ['src/app/scope/bulletin-editor.tsx',1],
  ]) {
    const s = readFileSync(file,'utf8');
    assert.equal((s.match(/launchResilientMediaLibrary\s*\(/g)||[]).length,count,file);
    assert.match(s,/from '@\/lib\/buklodResilientMediaPicker'/);
  }
});
