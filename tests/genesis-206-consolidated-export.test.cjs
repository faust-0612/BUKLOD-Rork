'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {resolveExportEnv}=require('../scripts/genesis-206-ci-export.cjs');
const profile=require('../eas.json').build['season2-genesis-production-aab'];
const main={APP_VARIANT:'production',EXPO_PUBLIC_APP_ENV:'production',BUKLOD_APP_TARGET:'main'};

test('the consolidated QA uses the flags Metro reads without changing the AAB profile',()=>{
  const env=resolveExportEnv({...main,EXPO_PUBLIC_BUKLOD_ACADEMY_ENABLED:'false',
    EXPO_PUBLIC_SALIKSIK_ENABLED:'false',EXPO_PUBLIC_BUKLOD_ARENA_RANKED_ENABLED:'true'},true);
  assert.equal(env.EXPO_NO_DOTENV,'1');
  assert.equal(env.EXPO_PUBLIC_BUKLOD_ACADEMY_ENABLED,'true');
  assert.equal(env.EXPO_PUBLIC_SALIKSIK_ENABLED,'true');
  assert.equal(env.EXPO_PUBLIC_BUKLOD_ARENA_RANKED_ENABLED,'false');
  assert.equal(profile.env.EXPO_PUBLIC_BUKLOD_ACADEMY_ENABLED,'false');
  assert.equal(profile.env.EXPO_PUBLIC_BUKLOD_SALIKSIK_ENABLED,'false');
});

test('full export rejects the wrong app or nonproduction build before bundling',()=>{
  for(const changes of [{BUKLOD_APP_TARGET:'classroom'},{BUKLOD_APP_TARGET:'connect'},
    {APP_VARIANT:'staging'},{EXPO_PUBLIC_APP_ENV:'preview'}, {BUKLOD_APP_TARGET:undefined}]){
    assert.throws(()=>resolveExportEnv({...main,...changes},true),/requires/);
  }
  const env=resolveExportEnv(main);
  assert.equal(env.EXPO_PUBLIC_BUKLOD_ACADEMY_ENABLED,'false');
  assert.equal(env.EXPO_PUBLIC_SALIKSIK_ENABLED,undefined);
});
