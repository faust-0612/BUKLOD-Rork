import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import test from 'node:test';

const text = path => readFileSync(path, 'utf8');
const { assets, sources } = JSON.parse(text('design-library/genesis/asset-registry.json'));
const editorial = text('src/features/season2/genesis/GenesisEditorialArtwork.tsx');
const fullArchive = process.env.BUKLOD_VERIFY_FULL_ASSET_LIBRARY === '1';

function verifyBytes(path, asset) {
  const bytes = readFileSync(path);
  assert.equal(bytes.length, asset.sizeBytes, path);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), asset.sha256, path);
  if (asset.format === 'WebP') assert.equal(bytes.subarray(8, 12).toString(), 'WEBP', path);
}

test('library entries are unique, attributable, and determine expected local storage', () => {
  assert.ok(assets.length >= 500);
  assert.equal(new Set(assets.map(asset => asset.sha256)).size, assets.length);
  assert.equal(new Set(assets.map(asset => asset.optimizedPath)).size, assets.length);
  for (const asset of assets) {
    assert.ok(asset.width > 0 && asset.height > 0, asset.name);
    assert.ok(asset.usage && asset.author && asset.sourceUrl.startsWith('https://'), asset.name);
    assert.equal(asset.license, sources[asset.sourceId].license);
    assert.ok(existsSync(sources[asset.sourceId].noticePath), asset.sourceId);
    assert.ok(asset.storage === 'git' || asset.storage === 'asset-library-archive', asset.name);
    if (fullArchive || asset.storage === 'git') verifyBytes(asset.optimizedPath, asset);
  }
});

test('Genesis artwork is decorative, offline and within the selected rendition budget', () => {
  assert.match(editorial, /if \(!isGenesisPreviewBuild\(\)\) return null/);
  assert.match(editorial, /accessible=\{false\}/);
  const renditions = assets.flatMap(asset => asset.runtimeRendition ? [asset.runtimeRendition] : []);
  assert.equal(renditions.length, 5);
  for (const entry of renditions) {
    verifyBytes(entry.path, entry);
    assert.ok(editorial.includes(entry.path), entry.path);
  }
  assert.ok(renditions.reduce((sum, entry) => sum + entry.sizeBytes, 0) <= 24 * 1024);
  assert.doesNotMatch(editorial, /design-library|https?:/);
});

test('artwork is mounted on the intended surfaces and leaves their navigation available', () => {
  for (const [route, variant] of [
    ['src/app/(tabs)/buklod.tsx', 'wall'],
    ['src/app/(tabs)/messages.tsx', 'community'],
    ['src/app/(tabs)/learn.tsx', 'reading'],
    ['src/app/notifications/index.tsx', 'notifications'],
    ['src/components/BuklodScopeFaithMonitoringSummary.tsx', 'reading'],
    ['src/components/home/BuklodHomeUtilityCards.tsx', 'reading'],
    ['src/features/season2/genesis/GenesisRewardReveal.tsx', 'milestone'],
  ]) assert.ok(text(route).includes(`<GenesisEditorialArtwork variant="${variant}"`), route);
  assert.match(text('src/components/home/BuklodHomeUtilityCards.tsx'), /router\.push\('\/children-stories'/);
  assert.match(text('src/app/notifications/index.tsx'), /onPress=\{\(\)=>open\(item\)\}/);
  assert.match(text('src/features/season2/genesis/GenesisRewardReveal.tsx'), /active=\{visible && !reduceMotion\}/);
});

test('Wall ad insertion and Connect call ownership still run through existing components', () => {
  const wall = text('src/app/(tabs)/buklod.tsx');
  const thread = text('src/components/BuklodConnectThread.tsx');
  assert.match(wall, /if \(\s*isCommunityFeedInlineAdRow\(/);
  assert.match(wall, /<BuklodCommunityInlineAd\s+slotId=\{item.id\}/);
  assert.match(thread, /StreamCall/);
});
