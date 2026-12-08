const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const React = require('react');
const { act, create } = require('react-test-renderer');

const compiled = new Map();
function load(path, resolve) {
  if (!compiled.has(path)) {
    const { outputText } = ts.transpileModule(
      fs.readFileSync('src/' + path, 'utf8'),
      {
        compilerOptions: {
          jsx: ts.JsxEmit.ReactJSX,
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
      },
    );
    compiled.set(path, new Function('exports', 'require', outputText));
  }
  const exports = {};
  compiled.get(path)(exports, resolve);
  return exports;
}
const style = (node) =>
  Object.assign({}, ...[node.props.style].flat(Infinity).filter(Boolean));
function assertTouchable(node) {
  for (let current = node; current; current = current.parent) {
    assert.notEqual(current.props.pointerEvents, 'none');
    assert.ok(current === node || current.props.pointerEvents !== 'box-only');
  }
}
const rgb = (hex) =>
  hex
    .slice(1)
    .match(/../g)
    .map((channel) => parseInt(channel, 16));
const blend = (front, back, alpha) =>
  front.map((v, i) => v * alpha + back[i] * (1 - alpha));
function luminance(rgb) {
  const [r, g, b] = rgb
    .map((n) => n / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}
function checkContrast(node, background) {
  const { color, opacity = 1 } = style(node);
  const a = luminance(blend(rgb(color), background, opacity)),
    b = luminance(background);
  const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  assert.ok(
    ratio >= 4.5,
    node.props.children + ' contrast ' + ratio.toFixed(2),
  );
}

async function verifyWall(genesis, paletteId) {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const light = paletteId === 'cloudWhite';
  const self = { id: 'viewer', full_name: 'Synthetic Viewer' };
  const contact = {
    user_id: 'peer',
    full_name: 'Fixture Peer',
    rank_name: 'Fixture rank',
    thread_id: 'fixture-thread',
  };
  const pushes = [];
  const platform = {
    OS: 'android',
    select: (values) => values.android ?? values.default,
  };
  const native = new Proxy(
    {
      StyleSheet: {
        create: (s) => s,
        absoluteFill: { position: 'absolute', inset: 0 },
      },
      Platform: platform,
      Dimensions: { get: () => ({ width: 390, height: 844 }) },
      Modal: () => null,
    },
    { get: (obj, key) => obj[key] ?? key },
  );
  const gesture = new Proxy({}, { get: () => () => gesture });
  const fixtures = {
    Gesture: new Proxy({}, { get: () => () => gesture }),
    isGenesisPreviewBuild: () => genesis,
    useAuth: () => ({ user: self, profile: self }),
    useBuklodScope: () => ({ activeScope: { scope_type: 'PUBLIC' } }),
    useLocalSearchParams: () => ({}),
    useRuntimeConfig: () => ({ featureEnabled: () => true }),
    useBuklodTheme: () => ({ theme, paletteId }),
    useBuklodScrollBottomInset: () => 0,
    router: { push: (value) => pushes.push(value) },
    useFocusEffect: () => {},
    loadConnectSuggestedContacts: async () => [contact],
    readCachedConnectSuggestedContacts: async () => [contact],
    peekCachedMessagesStatusNote: () => null,
    subscribeMessagesStatusNote: () => () => {},
    repairMojibakeText: (x) => x,
    ConnectThemeProvider: React.Fragment,
    FlashList: ({ ListHeaderComponent, ...props }) =>
      React.createElement('Feed', props, ListHeaderComponent),
    BUKLOD_POST_MOTION_PRESETS: [],
    buildCommunityFeedWithInlineAds: (rows) => rows,
  };
  function resolve(name) {
    if (name === 'react' || name.startsWith('react/')) return require(name);
    if (name === 'react-native') return native;
    return new Proxy(
      { __esModule: true, default: name.split('/').pop() },
      {
        get: (obj, key) =>
          obj[key] ?? fixtures[key] ?? (/^[A-Z]/.test(key) ? key : () => ({})),
      },
    );
  }
  for (const path of [
    'lib/buklodTheme',
    'lib/buklodVisual',
    'lib/buklodThemePresentation',
    'hooks/useBuklodPresentation',
    'app/(tabs)/buklodCommunityStyles',
    'features/season2/genesis/GenesisFirstLightScene',
  ]) {
    Object.assign(
      fixtures,
      load(path + '.ts' + (path.endsWith('Scene') ? 'x' : ''), resolve),
    );
  }
  Object.assign(
    fixtures,
    load('features/season2/genesis/genesisGalleryAssets.ts', (asset) => asset),
  );
  const contract = load('features/season2/genesis/genesisContract.ts', resolve);
  const appearance = load(
    'features/season2/genesis/genesisAppearance.ts',
    resolve,
  );
  const authority = load(
    'features/season2/genesis/seasonThemeAuthority.ts',
    (name) =>
      name === './genesisContract'
        ? contract
        : name === './genesisAppearance'
          ? appearance
          : resolve(name),
  );
  const theme = (
    genesis
      ? authority.getLockedSeasonTheme(paletteId)
      : fixtures.getBuklodGlobalTheme(paletteId)
  ).roles;
  const Rail = load(
    'components/BuklodCommunityWallProfileBubbles.tsx',
    resolve,
  ).default;
  // Exercise the route and the actual native list header. Suppress unrelated feed
  // lifecycle I/O while allowing the mounted rail to hydrate its fixture contacts.
  const Screen = load('app/(tabs)/buklod.tsx', (name) => {
    if (name === 'react')
      return { ...React, useEffect: () => {}, useLayoutEffect: () => {} };
    if (name.endsWith('/BuklodCommunityWallProfileBubbles')) return Rail;
    return resolve(name);
  }).default;
  let tree;
  try {
    await act(async () => {
      tree = create(React.createElement(Screen));
    });
    const root = tree.root;
    const feed = root.findByType('Feed');
    assert.equal(typeof feed.props.onEndReached, 'function');
    assert.equal(typeof feed.props.onRefresh, 'function');
    const scenes = root.findAllByType(fixtures.GenesisFirstLightScene);
    assert.equal(scenes.length, Number(genesis && light));
    assert.equal(
      style(feed).backgroundColor,
      genesis && light ? 'transparent' : theme.canvas,
    );
    if (scenes.length) {
      assert.ok(scenes[0].findAllByType('Circle').length > 0);
      const layer = scenes[0].parent;
      assert.equal(layer.props.pointerEvents, 'none');
      assert.ok(
        layer.parent.children.indexOf(layer) <
          layer.parent.children.indexOf(feed.parent),
      );
    }
    const search = root.findByType('ConnectInboxSearch');
    const rail = search.parent.parent;
    const nebula = rail
      .findAllByType('Image')
      .filter((n) => n.props.source.endsWith('/galaxy/nebula.jpg'));
    assert.equal(nebula.length, Number(genesis && !light));
    if (nebula.length) {
      assert.equal(nebula[0].parent.props.pointerEvents, 'none');
      assert.equal(rail.children[0], nebula[0].parent);
    }
    assert.equal(
      root.findByType('BuklodFirstViewAd').props.placementId,
      'public_wall_entry',
    );
    const avatar = rail
      .findAllByType('ConnectTappableAvatar')
      .find((n) => n.props.userId === 'peer');
    assertTouchable(avatar);
    assertTouchable(search);
    await act(async () => avatar.props.onPress());
    assert.equal(pushes[0].params.threadId, 'fixture-thread');
    const texts = rail.findAllByType('Text');
    if (genesis) {
      // Extremal artwork pixels bound contrast for the text on this surface.
      const artwork = light
        ? [0, 0, 0]
        : blend([255, 255, 255], rgb(theme.canvas), style(nebula[0]).opacity);
      for (const label of [
        'Add note',
        'Synthetic',
        'My note',
        'Fixture',
        'Fixture rank',
      ]) {
        const node = texts.find((n) => n.props.children === label);
        const color = style(node).backgroundColor;
        let background = artwork;
        if (color) {
          const channels = color.match(/^rgba\((\d+),(\d+),(\d+),([.\d]+)\)$/);
          assert.ok(channels, color);
          background = blend(
            channels.slice(1, 4).map(Number),
            artwork,
            Number(channels[4]),
          );
        }
        checkContrast(node, background);
      }
    }
    const addNote = rail.findByProps({
      accessibilityLabel: 'Add profile note',
    });
    assertTouchable(addNote);
    await act(async () => addNote.props.onPress());
    assert.equal(rail.findByType('TextInput').props.placeholder, 'Add note');
  } finally {
    if (tree) await act(async () => tree.unmount());
  }
}
module.exports = verifyWall;
if (require.main === module) {
  const test = require('node:test');
  for (const [genesis, palette] of [
    [true, 'cloudWhite'],
    [true, 'nightPine'],
    [false, 'nightPine'],
  ])
    test(
      'Mounted public Wall with ' +
        (genesis ? 'Genesis ' : 'legacy ') +
        palette,
      () => verifyWall(genesis, palette),
    );
}
