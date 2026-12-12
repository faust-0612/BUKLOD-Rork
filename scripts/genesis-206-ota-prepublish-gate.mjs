import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,lstatSync} from 'node:fs';
import {resolve,relative,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';

export const genesisTarget=Object.freeze({
  project:'23dad7d0-389a-406e-8dec-08965dab85d8',
  package:'org.mzbministry.buklod',
  runtime:'2.0.6-genesis-production-rc',
  channel:'production',
  platform:'android',
});

export function verifyGenesisArtifact({root,approvedSha,approvedBundleHash,channel}){
  assert.match(approvedSha??'',/^[a-f0-9]{40}$/,'Expected exact review-pinned commit SHA');
  assert.match(approvedBundleHash??'',/^[a-f0-9]{64}$/,'Expected independent review-pinned bundle SHA-256');
  assert.equal(channel,genesisTarget.channel,'Expected Genesis production channel');
  const artifactRoot=resolve(root);
  function readArtifact(path){
    const target=resolve(artifactRoot,path);
    const rel=relative(artifactRoot,target);
    assert.ok(!isAbsolute(rel)&&rel&&!rel.startsWith('..'),'Artifact path outside root');
    let cursor=artifactRoot;
    for(const piece of rel.split(/[\\/]/)){
      cursor=resolve(cursor,piece);
      assert.ok(!lstatSync(cursor).isSymbolicLink(),'Symlink in artifact is not allowed');
    }
    assert.ok(lstatSync(target).isFile(),'Artifact path is not a regular file');
    return readFileSync(target);
  }
  const receipt=JSON.parse(readArtifact('genesis-consolidated-export.json'));
  const manifest=JSON.parse(readArtifact('metadata.json'));
  assert.equal(receipt.scope,'main-android-qa-only','Expected export-only receipt');
  assert.equal(receipt.publicationAuthorized,false,'QA receipt may not authorize publication');
  assert.equal(receipt.sha,approvedSha,'Receipt differs from reviewed commit');
  assert.equal(receipt.package,genesisTarget.package,'Wrong Android application ID');
  assert.equal(receipt.runtime,genesisTarget.runtime,'Wrong native runtime');
  assert.deepEqual(receipt.flags,{
    EXPO_PUBLIC_BUKLOD_ACADEMY_ENABLED:'true',
    EXPO_PUBLIC_SALIKSIK_ENABLED:'true',
  },'Consolidated feature flags are not enabled');
  assert.deepEqual(Object.keys(manifest.fileMetadata??{}),['android'],'Android-only artifact required');
  assert.equal(manifest.fileMetadata.android.bundle,receipt.bundle,'Receipt bundle path differs from manifest');
  assert.match(receipt.bundle??'',/^_expo\/static\/js\/android\/[a-zA-Z0-9._-]+\.hbc$/,'Unexpected Android bundle path');
  const actual=createHash('sha256').update(readArtifact(receipt.bundle)).digest('hex');
  assert.equal(actual,receipt.bundleSha256,'Bundle does not match the receipt digest');
  assert.equal(actual,approvedBundleHash,'Bundle does not match the reviewed digest');
  return {check:'artifact-identity-only',sha:approvedSha,bundleSha256:actual,target:genesisTarget,
    publicationAuthorized:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    assert.equal(process.argv.length,6,'Usage: node gate.mjs ARTIFACT_DIR REVIEWED_SHA REVIEWED_BUNDLE_SHA256 production');
    const [, ,root,approvedSha,approvedBundleHash,channel]=process.argv;
    console.log(JSON.stringify(verifyGenesisArtifact({root,approvedSha,approvedBundleHash,channel})));
  }catch(error){console.error(error.message);process.exitCode=1;}
}
