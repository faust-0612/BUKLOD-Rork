const {test} = require('node:test');
const assert = require('node:assert/strict');
const {getFinishedAndroidBuildUrl: get} = require('../scripts/connect-apk-download.cjs');
const build = {status:'FINISHED',platform:'ANDROID',artifacts:{buildUrl:'https://example.invalid/build.apk'}};
test('accepts exactly one completed Android build',()=>{
  assert.equal(get([build]),'https://example.invalid/build.apk');
  assert.equal(get({...build,artifacts:{applicationArchiveUrl:'https://example.invalid/archive.apk'}}),'https://example.invalid/archive.apk');
});
test('rejects incomplete, failed, wrong platform, multiple and insecure builds',()=>{
  for(const value of [[],[build,build],{...build,status:'ERRORED'},{...build,status:'IN_PROGRESS'},{...build,platform:'IOS'},{...build,artifacts:{}},{...build,artifacts:{buildUrl:'http://example.invalid/a.apk'}}]){
    assert.throws(()=>get(value));
  }
});
