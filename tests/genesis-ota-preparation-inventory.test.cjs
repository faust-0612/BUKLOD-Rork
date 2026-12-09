'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { inventory } = require('../scripts/genesis-ota-preparation-inventory.cjs');
const { backendChecks } = require('../scripts/promote-protected-genesis-android.cjs');
const source = 'a'.repeat(40), release = 'b'.repeat(40), now = Date.parse('2026-12-09T00:00:00Z');
function sample() {
  const ota = { sourceSha:source, releaseSha:release, workflowRunId:1, artifactId:2,
    archiveSha256:'c'.repeat(64), bundleSha256:'d'.repeat(64), backendReceiptId:'synthetic-only',
    platform:'android', packageName:'org.mzbministry.buklod', projectId:'23dad7d0-389a-406e-8dec-08965dab85d8',
    channel:'production', runtime:'2.0.6-genesis-production-rc' };
  const repository = { full_name:'faust-0612/BUKLOD-Rork' };
  const run = { id:1, repository, head_repository:repository, head_sha:source, status:'completed',
    head_branch:'qa/genesis-206-coordinated-final-20261206', conclusion:'success',
    path:'.github/workflows/genesis-206-coordinated-final-export-qa.yml' };
  const artifact = { id:2, workflow_run:{ id:1, head_sha:source }, name:'genesis-206-exact-android-rc-'+source,
    digest:'sha256:'+ota.archiveSha256, expired:false, expires_at:new Date(now+86400000).toISOString() };
  const backend = { ...ota, receiptId:ota.backendReceiptId, state:'release-ready', cutoverPhase:'prepared',
    rollbackReady:true, cutoffDisabled:true, legacyManifestId:'00000000-0000-0000-0000-000000000001',
    verifiedAt:new Date(now).toISOString(), evidence:Object.fromEntries(backendChecks.map(k=>[k,'synthetic-only/'+k])) };
  return { ota, run, artifact, backend };
}
test('consistent synthetic metadata conveys no staging, activation or publication', () => {
  const report = inventory(source,release,sample(),now);
  assert.deepEqual(report.missing, []);
  for (const key of ['publicationAuthorized','stagingVerified','activationVerified']) assert.equal(report[key],false);
  assert.ok(report.requiresIndependentVerification.includes('Archive and Android bundle bytes'));
});
for (const [name, mutate] of Object.entries({
  historicalRun:p=>p.run.head_sha=release, fork:p=>p.run.head_repository={full_name:'synthetic/fork'},
  expiredArtifact:p=>p.artifact.expires_at=new Date(now).toISOString(),
  staleBackend:p=>p.backend.verifiedAt=new Date(now-3600001).toISOString(),
  futureBackend:p=>p.backend.verifiedAt=new Date(now+1).toISOString(),
  wrongRelease:p=>p.backend.releaseSha=source, swappedBundle:p=>p.backend.bundleSha256=p.ota.archiveSha256,
  wrongCandidate:p=>p.ota.sourceSha=release, activeReceipt:p=>p.backend.cutoverPhase='active'
})) test(name, () => {
  const packet=sample(); mutate(packet);
  assert.equal(inventory(source,release,packet,now).metadataConsistent,false);
});
test('empty evidence enumerates each mandatory backend reference and artifact prerequisite', () => {
  const { missing }=inventory(source,release,{},now);
  for (const key of backendChecks) assert.ok(missing.includes('backend evidence reference: '+key));
  assert.ok(missing.includes('exact QA workflow run'));
  assert.ok(missing.includes('unexpired exact Android artifact metadata'));
});
test('CLI fails closed on absent, oversized and malformed input', () => {
  for (const [input,status] of [['',1],[' '.repeat(65537),2],['[]',2],['{',2]]) {
    assert.equal(spawnSync(process.execPath,[require.resolve('../scripts/genesis-ota-preparation-inventory.cjs'),source,release],{input}).status,status);
  }
});

test('a review before a release checkout exists cannot use a packet-supplied SHA as authority', () => {
  const report = inventory(source, undefined, sample(), now);
  assert.equal(report.release, null);
  assert.equal(report.metadataConsistent, false);
  assert.equal(report.publicationAuthorized, false);
  assert.ok(report.missing.includes('exact protected release checkout SHA'));
  assert.ok(report.missing.includes('exact Android candidate identity'));
  assert.throws(() => inventory(source, 'invalid', sample(), now), /exact release SHA/);
});
