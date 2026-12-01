const assert = require('node:assert/strict');
const test = require('node:test');
const { build, submit } = require('../eas.json');

function resolveBuild(name) {
  const { extends: parent, ...profile } = build[name];
  const inherited = parent ? resolveBuild(parent) : {};
  return {
    ...inherited,
    ...profile,
    env: { ...inherited.env, ...profile.env },
    android: { ...inherited.android, ...profile.android },
  };
}

test('signed staging AAB inherits Genesis 206 runtime flags and keeps the APK profile', () => {
  const apk = resolveBuild('season2-genesis-godot-ota-native-staging');
  const aab = resolveBuild('season2-genesis-206-staging-aab');
  assert.deepEqual(aab, {
    ...apk,
    distribution: 'store',
    android: { ...apk.android, buildType: 'app-bundle' },
  });
  assert.equal(apk.android.buildType, 'apk');
  assert.equal(aab.android.credentialsSource, 'remote');
  assert.equal(aab.channel, 'season2-genesis-library-206-preview');
  assert.equal(aab.environment, 'preview');
  assert.equal(aab.env.EXPO_PUBLIC_BUKLOD_GENESIS_GODOT_V206, 'true');
  assert.equal(aab.autoIncrement, false);
  assert.equal(build.production.channel, 'production');
  assert.equal(Object.hasOwn(submit, 'season2-genesis-206-staging-aab'), false);
});
