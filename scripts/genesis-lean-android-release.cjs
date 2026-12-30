'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
function check(receipt,sha,bytes){
  assert.match(sha,/^[0-9a-f]{40}$/);
  assert.equal(receipt.sha,sha);
  assert.equal(receipt.package,'org.mzbministry.buklod');
  assert.equal(receipt.runtime,'2.0.6-genesis-production-rc');
  assert.equal(receipt.publicationAuthorized,false);
  assert.equal(receipt.flags.EXPO_PUBLIC_BUKLOD_ACADEMY_ENABLED,'true');
  assert.equal(receipt.flags.EXPO_PUBLIC_SALIKSIK_ENABLED,'true');
  assert(bytes.includes('yhanxndaqbmuzbdqlblu.supabase.co'));
  assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),receipt.bundleSha256);
  return receipt.bundleSha256;
}
module.exports=check;
if(require.main===module){
  const fs=require('node:fs'),path=require('node:path');
  const receipt=JSON.parse(fs.readFileSync('rc/genesis-consolidated-export.json'));
  const bundle=fs.realpathSync(path.resolve('rc',receipt.bundle));
  assert(bundle.startsWith(fs.realpathSync('rc')+path.sep));
  console.log('Verified Android candidate',check(receipt,process.env.GITHUB_SHA,fs.readFileSync(bundle)));
}
