import test from 'node:test';
import assert from 'node:assert/strict';
import {validateGenesisReleaseEvidence,requiredChecks} from '../scripts/genesis-206-release-evidence-gate.mjs';
const now=Date.parse('2026-12-03T17:00:00Z');
function fixture(){
 const approvedSha='a'.repeat(40),approvedBundleHash='b'.repeat(64);
 const target={platform:'android',package:'org.mzbministry.buklod',project:'23dad7d0-389a-406e-8dec-08965dab85d8',runtime:'2.0.6-genesis-production-rc',channel:'production'};
 const packet={kind:'reviewed-release-evidence',target,sourceSha:approvedSha,bundleSha256:approvedBundleHash,liveUsersTested:false,
 checks:requiredChecks.map(id=>({id,status:'pass',reference:'https://github.com/faust-0612/BUKLOD-Rork/actions/runs/12',verifiedAt:new Date(now).toISOString()}))};
 const artifact={check:'artifact-identity-only',sha:approvedSha,bundleSha256:approvedBundleHash,publicationAuthorized:false,target:{...target}};
 return {packet,artifact,approvedSha,approvedBundleHash,now};
}
test('controlled evidence is accepted but not publication authority',()=>{
 const r=validateGenesisReleaseEvidence(fixture());
 assert.equal(r.passedChecks,12);assert.equal(r.publicationAuthorized,false);
});
test('missing features, standby-only status and duplicates fail',()=>{
 let x=fixture();x.packet.checks=x.packet.checks.filter(c=>c.id!=='abaka_secure_scheduler_ready');
 assert.throws(()=>validateGenesisReleaseEvidence(x),/Missing release gate: abaka_secure_scheduler_ready/);
 x=fixture();x.packet.checks.find(c=>c.id==='saliksik_backend_ready').status='standby';
 assert.throws(()=>validateGenesisReleaseEvidence(x),/saliksik_backend_ready/);
 x=fixture();x.packet.checks.push(x.packet.checks[0]);
 assert.throws(()=>validateGenesisReleaseEvidence(x),/duplicate/);
});
test('rejects unsafe untrusted, old or future evidence',()=>{
 let x=fixture();x.packet.checks[0].reference='https://github.com.faust-0612.example/actions/runs/12';
 assert.throws(()=>validateGenesisReleaseEvidence(x),/Trusted/);
 x=fixture();x.packet.checks.find(c=>c.id==='government_official_local_feed').verifiedAt=new Date(now-3*86400000).toISOString();
 assert.throws(()=>validateGenesisReleaseEvidence(x),/Stale/);
 x=fixture();x.packet.checks[0].verifiedAt=new Date(now+2*86400000).toISOString();
 assert.throws(()=>validateGenesisReleaseEvidence(x),/Invalid evidence time/);
});
test('legacy, wrong revision and crafted publication approval fail',()=>{
 let x=fixture();x.artifact.target.runtime='1.3.2';
 assert.throws(()=>validateGenesisReleaseEvidence(x),/Wrong build target/);
 x=fixture();x.packet.sourceSha='f'.repeat(40);
 assert.throws(()=>validateGenesisReleaseEvidence(x),/source mismatch/);
 x=fixture();x.packet.publishAuthorized=true;
 assert.throws(()=>validateGenesisReleaseEvidence(x),/cannot authorize/);
 x=fixture();x.packet.liveUsersTested=true;
 assert.throws(()=>validateGenesisReleaseEvidence(x),/excludes actual-user/);
});
