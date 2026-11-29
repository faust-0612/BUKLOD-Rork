import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const readText = (path) => readFileSync(path, 'utf8');
const { assets: inventory } = JSON.parse(readText('design-library/genesis/asset-registry.json'));
const assets = inventory.filter((asset) => ['kenney-flare-01', 'kenney-spark-03', 'kenney-star-04'].includes(asset.name));
const startup = readText('src/features/season2/genesis/GenesisCinematicStartup.tsx');

test('Genesis particle assets are licensed, intact, and budgeted for offline use', () => {
  const bundled = assets.filter((asset) => asset.bundled);
  assert.equal(bundled.length, 1);
  assert.ok(bundled[0].sizeBytes < 8192);
  for (const asset of assets) {
    const bytes = readFileSync(asset.optimizedPath);
    assert.equal(bytes.subarray(0, 4).toString(), 'RIFF');
    assert.equal(bytes.subarray(8, 12).toString(), 'WEBP');
    assert.equal(bytes.length, asset.sizeBytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), asset.sha256);
    assert.equal(asset.license, 'CC0-1.0');
    assert.equal(asset.attributionRequired, false);
    assert.equal(asset.optimizedPath.startsWith('assets/'), asset.bundled);
    assert.equal(startup.includes(asset.name), asset.bundled);
  }
});

test('The first-light texture renders within the existing finite startup reveal', () => {
  const burst = startup.slice(startup.indexOf('function FirstLightBurst'), startup.indexOf('export default'));
  assert.match(burst, /<Animated.View pointerEvents="none"/);
  assert.match(burst, /opacity: phase.interpolate/);
  assert.match(burst, /<Image source=\{FIRST_LIGHT_FLARE\}[^>]*fadeDuration=\{0\}/);
  assert.match(startup, /<FirstLightBurst phase=\{reveal\}/);
});
