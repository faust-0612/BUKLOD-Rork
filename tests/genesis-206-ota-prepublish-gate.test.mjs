import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,symlinkSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import test from 'node:test';
import {verifyGenesisArtifact} from '../scripts/genesis-206-ota-prepublish-gate.mjs';

const relative='_expo/static/js/android/index-fixture.hbc';
const bytes='Synthetic fixture, not an Android payload';
const hash=createHash('sha256').update(bytes).digest('hex');
function fixture(t) {
 const root=mkdtempSync(join(tmpdir(),'genesis-ota-gate-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 mkdirSync(join(root,'_expo/static/js/android'),{recursive:true});
 writeFileSync(join(root,relative),bytes);
 const receipt={scope:'main-android-qa-only',publicationAuthorized:false,sha:'a'.repeat(40),
  package:'org.mzbministry.buklod',runtime:'2.0.6-genesis-production-rc',bundle:relative,bundleSha256:hash,
  flags:{EXPO_PUBLIC_BUKLOD_ACADEMY_ENABLED:'true',EXPO_PUBLIC_SALIKSIK_ENABLED:'true'}};
 const manifest={fileMetadata:{android:{bundle:relative}}};
 const save=()=>{writeFileSync(join(root,'genesis-consolidated-export.json'),JSON.stringify(receipt));writeFileSync(join(root,'metadata.json'),JSON.stringify(manifest));};
 const check=(overrides={})=>verifyGenesisArtifact({root,approvedSha:'a'.repeat(40),approvedBundleHash:hash,channel:'production',...overrides});
 save();
 return {root,receipt,manifest,save,check};
}
test('Genesis prepublish check verifies bytes but conveys no authority',t=>{
 const r=fixture(t).check();assert.equal(r.bundleSha256,hash);assert.equal(r.publicationAuthorized,false);
});
test('wrong path, native runtime, app package or channel never passes',t=>{
 const h=fixture(t);
 assert.throws(()=>h.check({channel:'preview'}),/production channel/);
 for(const [key,value,reason] of [['runtime','1.3.2',/runtime/],['package','org.mzbministry.buklod.connect',/application ID/],['sha','b'.repeat(40),/reviewed commit/]]){
  const saved=h.receipt[key];h.receipt[key]=value;h.save();assert.throws(h.check,reason);h.receipt[key]=saved;
 }
 h.receipt.bundle=h.manifest.fileMetadata.android.bundle='../other.hbc';h.save();
 assert.throws(h.check,/Unexpected Android bundle path/);
});
test('cannot add platform, disable feature flags or self-authorize via QA receipt',t=>{
 const h=fixture(t);
 h.manifest.fileMetadata.web={};h.save();assert.throws(h.check,/Android-only/);delete h.manifest.fileMetadata.web;
 h.receipt.publicationAuthorized=true;h.save();assert.throws(h.check,/may not authorize/);h.receipt.publicationAuthorized=false;
 h.receipt.flags.EXPO_PUBLIC_SALIKSIK_ENABLED='false';h.save();assert.throws(h.check,/feature flags/);
});
test('rewriting the bundle and receipt does not change independent approval',t=>{
 const h=fixture(t);const changed='tampered payload';
 writeFileSync(join(h.root,relative),changed);
 assert.throws(h.check,/receipt digest/);
 h.receipt.bundleSha256=createHash('sha256').update(changed).digest('hex');h.save();
 assert.throws(h.check,/reviewed digest/);
});
test('reject symlinked bundles even when the bytes are identical',t=>{
 const h=fixture(t);renameSync(join(h.root,relative),join(h.root,'copy.hbc'));
 symlinkSync(join(h.root,'copy.hbc'),join(h.root,relative));
 assert.throws(h.check,/Symlink/);
});
