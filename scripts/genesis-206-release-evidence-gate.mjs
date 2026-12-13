import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export const requiredChecks=Object.freeze([
 'signed_android_compatibility','controlled_device_qa','production_channel_inventory',
 'saliksik_controlled_qa','saliksik_backend_ready','academy_backend_ready',
 'abaka_controlled_draft_qa','abaka_secure_scheduler_ready',
 'mentoring_role_finance_guards','government_official_local_feed',
 'approved_backend_inventory','rollback_ready',
]);
const sha256=/^[0-9a-f]{64}$/;
const repo='https://github.com/faust-0612/BUKLOD-Rork';
const links=new RegExp('^'+repo.replace(/[.]/g,'\\.')+'/(?:actions/runs/[0-9]+(?:/attempts/[0-9]+)?|pull/[0-9]+|issues/[0-9]+)(?:#[-A-Za-z0-9]+)?$');
export function validateGenesisReleaseEvidence({packet,approvedSha,approvedBundleHash,artifact,now=Date.now()}={}){
 assert.match(approvedSha??'',/^[0-9a-f]{40}$/,'Exact reviewed source is required');
 assert.ok(sha256.test(approvedBundleHash??''),'Exact reviewed bundle is required');
 assert.ok(artifact?.check==='artifact-identity-only'&&artifact.publicationAuthorized===false,'Expected byte-verification receipt, never a permission');
 assert.equal(artifact.sha,approvedSha,'Artifact source mismatch');
 assert.equal(artifact.bundleSha256,approvedBundleHash,'Artifact digest mismatch');
 const target={platform:'android',package:'org.mzbministry.buklod',project:'23dad7d0-389a-406e-8dec-08965dab85d8',runtime:'2.0.6-genesis-production-rc',channel:'production'};
 assert.deepEqual(artifact.target,target,'Wrong build target');
 assert.deepEqual(packet?.target,target,'Wrong release target');
 assert.equal(packet?.kind,'reviewed-release-evidence','Reviewed evidence packet required');
 assert.equal(packet.sourceSha,approvedSha,'Evidence source mismatch');
 assert.equal(packet.bundleSha256,approvedBundleHash,'Evidence digest mismatch');
 assert.equal(packet.liveUsersTested,false,'This release plan excludes actual-user verification');
 assert.ok(!Object.hasOwn(packet,'publishAuthorized'),'Evidence cannot authorize publication');
 assert.ok(Array.isArray(packet.checks),'Evidence checks required');
 const audit=new Map();
 for(const c of packet.checks){
  assert.ok(requiredChecks.includes(c?.id)&&!audit.has(c.id),'Unknown or duplicate check');
  assert.equal(c.status,'pass','Release gate has not passed: '+c.id);
  assert.ok(typeof c.reference==='string'&&links.test(c.reference),'Trusted repository evidence link required: '+c.id);
  const time=Date.parse(c.verifiedAt);
  assert.ok(Number.isFinite(time)&&time<=now+60000,'Invalid evidence time: '+c.id);
  const maxDays=(c.id.includes('backend')||c.id.includes('inventory')||c.id.includes('scheduler')||c.id.includes('feed'))?2:7;
  assert.ok(now-time<=maxDays*86400000,'Stale evidence: '+c.id);
  audit.set(c.id,true);
 }
 for(const id of requiredChecks)assert.ok(audit.has(id),'Missing release gate: '+id);
 return {check:'reviewed-evidence-shape-only',sourceSha:approvedSha,bundleSha256:approvedBundleHash,passedChecks:audit.size,publicationAuthorized:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  assert.equal(process.argv.length,6,'Usage: node gate.mjs EVIDENCE.json ARTIFACT_RECEIPT.json SHA BUNDLE_SHA256');
  const [,,packet,artifact,approvedSha,approvedBundleHash]=process.argv;
  console.log(JSON.stringify(validateGenesisReleaseEvidence({packet:JSON.parse(readFileSync(packet,'utf8')),artifact:JSON.parse(readFileSync(artifact,'utf8')),approvedSha,approvedBundleHash})));
 }catch(e){console.error(e.message);process.exitCode=1;}
}
