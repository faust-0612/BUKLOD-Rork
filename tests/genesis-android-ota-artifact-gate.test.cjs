'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { target, verifyIdentity, verifyReceipt } = require('../scripts/genesis-android-ota-artifact-gate.cjs');
const sha = '1'.repeat(40), tree = '2'.repeat(40);
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'genesis-qa-'));
  t.after(() => fs.rmSync(dir, {recursive:true,force:true}));
  function write(file, body) {
    const p = path.join(dir,file);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,body);
    return {path:file,bytes:Buffer.byteLength(body),sha256:crypto.createHash('sha256').update(body).digest('hex')};
  }
  const bundle = write('_expo/static/js/android/test.hbc','test Android bundle');
  const asset = write('assets/abc', 'sample');
  const metadata = write('metadata.json',JSON.stringify({fileMetadata:{android:{bundle:bundle.path,assets:[{path:asset.path}]}}}));
  return {dir,receipt:{sourceSha:sha,sourceTree:tree,channelIntended:target.channel,runtimeIntended:target.runtime,buildNumber:32,platform:'android',canPublish:false,bundle,metadata,assets:[asset],assetCount:1}};
}
test('build 32 is accepted; preview, legacy and staging are not',()=>{
  const cfg={version:target.version,runtimeVersion:target.runtime,android:{versionCode:32,package:target.packageName},extra:{eas:{projectId:target.projectId}}};
  const profile={channel:'production',environment:'production'};
  assert.doesNotThrow(()=>verifyIdentity(profile,cfg));
  for (const runtimeVersion of ['1.3.2','2.0.6-genesis-godot-ota']) assert.throws(()=>verifyIdentity(profile,{...cfg,runtimeVersion}));
  assert.throws(()=>verifyIdentity({...profile,channel:'preview'},cfg));
  assert.throws(()=>verifyIdentity(profile,{...cfg,android:{...cfg.android,versionCode:31}}));
});
test('exact bundle and all assets yield a QA-only result',t=>{
  const {dir,receipt}=fixture(t);
  assert.deepEqual(verifyReceipt(receipt,sha,tree,dir),{sourceSha:sha,sourceTree:tree,artifactVerified:true,canPublish:false,assetCount:1});
});
test('wrong source or missing, swapped and tampered artifacts fail closed',t=>{
  const {dir,receipt}=fixture(t);
  assert.throws(()=>verifyReceipt(receipt,'0'.repeat(40),tree,dir));
  assert.throws(()=>verifyReceipt(receipt,sha,'0'.repeat(40),dir));
  assert.throws(()=>verifyReceipt({...receipt,assets:[]},sha,tree,dir));
  assert.throws(()=>verifyReceipt({...receipt,canPublish:true},sha,tree,dir));
  fs.writeFileSync(path.join(dir,receipt.bundle.path),'tampered');
  assert.throws(()=>verifyReceipt(receipt,sha,tree,dir));
});
