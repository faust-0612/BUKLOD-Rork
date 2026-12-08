const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const ts = require('typescript');
const catalog = require('../src/features/games/kingdom/platform/game-catalog.json');
const profile = require('../eas.json').build['season2-genesis-production-aab'];

function loadSource(path, dependencies) {
  const source = readFileSync(resolve(__dirname, '..', path), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022,
  } });
  const exports = {};
  new Function('exports', 'require', outputText)(exports, id => {
    assert.ok(Object.hasOwn(dependencies, id), 'Unexpected module access: ' + id);
    return dependencies[id];
  });
  return exports;
}

test('Genesis MAIN redirects Arena deep links before rendering the game and admits Kingdom stations', t => {
  for (const [key, value] of Object.entries(profile.env)) setProfileValue(t, key, value);
  let pathname;
  const { default: layout } = loadSource('src/app/games/_layout.tsx', {
    'react/jsx-runtime': require('react/jsx-runtime'),
    'expo-router': { usePathname: () => pathname, Redirect: 'Redirect', Slot: 'Slot' },
    '@/features/season2/genesis/genesisContract': require('../src/features/season2/genesis/genesisContract.ts'),
    '@/features/games/kingdom/platform/game-catalog.json': catalog,
    '@/features/games/kingdom/kingdomRoutePolicy': require('../src/features/games/kingdom/kingdomRoutePolicy.ts'),
  });
  for (pathname of ['/games/empire-arena', '/games/empire-arena/', '/games/empire-arena/ranked']) {
    const element = layout();
    assert.equal(element.type, 'Redirect', pathname);
    assert.equal(element.props.href, '/(tabs)/hub');
  }
  for (pathname of ['/games', '/games/practice', ...catalog.characters.map(c => '/games/' + c.stationId)]) {
    assert.equal(layout().type, 'Slot', pathname);
  }
});

function setProfileValue(t, key, value) {
  const previous = process.env[key];
  process.env[key] = value;
  t.after(() => {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  });
}

test('Genesis MAIN Android refuses Arena before loading an asset or asking for the native launcher', async t => {
  for (const [key, value] of Object.entries(profile.env)) setProfileValue(t, key, value);
  assert.equal(profile.env.EXPO_PUBLIC_BUKLOD_ARENA_EXPERIMENTAL, 'false');
  assert.equal(profile.env.EXPO_PUBLIC_BUKLOD_ARENA_RANKED_ENABLED, 'false');
  const attempts = [];
  const bridge = loadSource('modules/buklod-genesis-godot/index.ts', {
    'react-native': { Platform: { OS: 'android' } },
    'expo-asset': { Asset: { fromModule: () => attempts.push('asset') } },
    'expo-modules-core': { requireOptionalNativeModule: () => attempts.push('native') },
    '../../src/features/season2/genesis/godotPackManifest.generated': require('../src/features/season2/genesis/godotPackManifest.generated.ts'),
  });
  assert.equal(await bridge.openBundledEmpireArena(), false);
  assert.deepEqual(attempts, []);
});
