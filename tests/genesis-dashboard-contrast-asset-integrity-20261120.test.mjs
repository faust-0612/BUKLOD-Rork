import verifyWall from './genesis-wall-backdrop.test.cjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const source = {
  cluster: read('src/components/BuklodClusterHomeCommandCenterImpl.tsx'),
  organization: read('src/components/BuklodScopeHomeDashboard.tsx'),
  scope: read('src/app/scope/index.tsx'),
  connect: read('src/components/connect/ConnectThreadBackground.tsx'),
  connectInbox: read('src/app/(tabs)/messages.tsx'),
  gallery: read('src/features/season2/genesis/genesisGalleryAssets.ts'),
  background: read('src/features/season2/genesis/GenesisVisuals.tsx'),
};

test('Bundled Galaxy assets are actual nonempty JPEG binaries, not only a source manifest', () => {
  for (const name of ['nebula', 'creation', 'earth']) {
    const file = readFileSync(new URL('../assets/season2/genesis/galaxy/' + name + '.jpg', import.meta.url));
    assert.ok(file.length >= 4000, name + ' should be an optimized image, not a placeholder');
    assert.equal(file[0], 0xFF);
    assert.equal(file[1], 0xD8);
    assert.equal(file[2], 0xFF);
    assert.equal(file[file.length - 2], 0xFF);
    assert.equal(file[file.length - 1], 0xD9);
    assert.match(source.gallery, new RegExp('galaxy/' + name + '\\.jpg'));
  }
});

test('Genesis Cluster and scope nav meet WCAG AA regular-text contrast, including secondary labels', async t => {
  const {default: verifyClusterScope} = await import('./genesis-cluster-scope-contrast.test.cjs');
  await verifyClusterScope(t);
});

test('Dashboard backdrops are visible in Genesis, without changing Season 1 or native ad creatives', () => {
  assert.match(source.cluster, /GENESIS_CLUSTER \? 'transparent' : '#F2F7FD'/);
  assert.match(source.organization, /GENESIS_ORG \? 'transparent' : '#F2F7FD'/);
  assert.match(source.background, /GENESIS_GALAXY_IMAGES.nebula/);
  assert.match(source.background, /GenesisAtmosphere active=\{active\}/);
  assert.match(source.cluster, /BuklodFirstViewAd placement="cluster"/);
  assert.match(source.connectInbox, /<BuklodAdMobBanner placement="messages" placementId=\{item.id\} format="inline" maxHeight=\{50\} requireViewport showLabel/);
  assert.doesNotMatch(source.connectInbox, /<BuklodFirstViewAd|<BuklodNativeSponsoredCard/);
});

test('Genesis First Light stays behind the interactive public Wall feed', () => verifyWall(true, 'cloudWhite'));

test('Connect inbox uses local static Galaxy imagery while thread backgrounds stay user-safe', () => {
  assert.match(source.connectInbox, /<ConnectThreadBackground style=\{styles.screen\} genesisInbox>/);
  assert.match(source.connect, /genesisInbox = false/);
  assert.match(source.connect, /genesisInbox && isGenesisPreviewBuild\(\)/);
  assert.match(source.connect, /GENESIS_GALAXY_IMAGES.nebula/);
  assert.match(source.connect, /GenesisCosmicSky active=\{false\} minimal transparent/);
  assert.match(source.connect, /pointerEvents="none"/);
  assert.match(source.connect, /<BackgroundLayers[\s\S]*config=\{effectiveBackground\}/);
});
