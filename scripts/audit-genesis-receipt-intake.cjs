'use strict';
// Read-only receipt intake. No deployment, backend mutation, or secret output.
const {validateBackendReceipt,backendChecks}=require('./promote-protected-genesis-android.cjs');
const {identity}=require('./read-genesis-protected-android-artifact.cjs');
const fs=require('node:fs');
const assert=require('node:assert/strict');
function audit(ota,backend,releaseSha,now=Date.now()){
 const required=backendChecks.map(name=>({name,status:typeof backend?.evidence?.[name]==='string'&&/^[a-zA-Z0-9_.:/-]{12,160}$/.test(backend.evidence[name])?'reference-present':'missing-or-invalid'}));
 let receiptShapeValid=false;
 try{validateBackendReceipt(ota,backend,releaseSha,now);receiptShapeValid=true;}catch{}
 const artifactIdentityValid=identity(ota)&&ota.releaseSha===releaseSha&&ota.runtime==='2.0.6-genesis-production-rc'&&ota.packageName==='org.mzbministry.buklod'&&ota.projectId==='23dad7d0-389a-406e-8dec-08965dab85d8'&&ota.channel==='production'&&ota.platform==='android';
 return {artifactIdentityValid,receiptShapeValid,required,independentEvidenceVerificationRequired:true,publicationAuthorized:false};
}
function selfTest(){
 const sha='a'.repeat(40),now=Date.parse('2026-12-12T00:00:00Z');
 const ota={sourceSha:sha,releaseSha:sha,workflowRunId:1,artifactId:2,archiveSha256:'b'.repeat(64),bundleSha256:'c'.repeat(64),backendReceiptId:'synthetic-fixture',runtime:'2.0.6-genesis-production-rc',packageName:'org.mzbministry.buklod',projectId:'23dad7d0-389a-406e-8dec-08965dab85d8',channel:'production',platform:'android'};
 const backend={...ota,receiptId:ota.backendReceiptId,state:'release-ready',cutoverPhase:'prepared',rollbackReady:true,cutoffDisabled:true,legacyManifestId:'11111111-1111-1111-1111-111111111111',verifiedAt:new Date(now).toISOString(),evidence:Object.fromEntries(backendChecks.map(k=>[k,'synthetic-only:'+k]))};
 const valid=audit(ota,backend,sha,now);assert.equal(valid.receiptShapeValid,true);assert.equal(valid.artifactIdentityValid,true);assert.equal(valid.publicationAuthorized,false);
 for(const name of backendChecks){const evidence={...backend.evidence};delete evidence[name];const result=audit(ota,{...backend,evidence},sha,now);assert.equal(result.receiptShapeValid,false);assert.equal(result.required.filter(x=>x.status==='missing-or-invalid').length,1);}
 assert.equal(audit(ota,backend,sha,now+3600001).receiptShapeValid,false);
 assert.equal(audit(ota,{...backend,rollbackReady:false},sha,now).receiptShapeValid,false);
 assert.equal(audit({...ota,channel:'staging'},backend,sha,now).artifactIdentityValid,false);
 assert.equal(audit(ota,null,sha,now).receiptShapeValid,false);
 assert.equal(audit(ota,backend,'d'.repeat(40),now).artifactIdentityValid,false);
 console.log('SYNTHETIC_RECEIPT_INTAKE_SELF_TEST_PASS (no production evidence)');
}
if(require.main===module){
 if(process.argv[2]==='--self-test')selfTest();
 else{
  try{
   const input=JSON.parse(fs.readFileSync(0,'utf8'));
   const result=audit(input.ota,input.backend,input.releaseSha);
   console.log(JSON.stringify(result,null,2));
   if(!result.receiptShapeValid||!result.artifactIdentityValid)process.exitCode=1;
  }catch{console.error('Receipt intake failed; supply JSON through stdin. No input values logged.');process.exitCode=1;}
 }
}
module.exports={audit};
