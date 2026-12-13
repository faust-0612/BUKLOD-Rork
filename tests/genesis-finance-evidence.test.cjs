const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const validate=require('../tools/genesis-lab/validate.cjs');
test('isolated receipts bind the run, exact ledger and both independent reversals',()=>{
 const env={GITHUB_SHA:'a'.repeat(40),GITHUB_RUN_ID:'1',GITHUB_RUN_ATTEMPT:'2'};
 const doc={commit:env.GITHUB_SHA,run:'1',attempt:'2',sourceDigest:'f'.repeat(64),authentication:'scram-sha-256',
   scope:'isolated-authenticated-finance-v1',production:false,denials:['wrong-password','member'],
   actions:['case:REVERSED','case:ALREADY_REVERSED','extended:REVERSED','extended:ALREADY_REVERSED'],
   ledger:require('../tools/genesis-lab/isolated-readback.json')};
 validate(doc,env);
 for(const delta of [{production:true},{run:'3'},{attempt:'1'},{denials:[]},{actions:doc.actions.slice(0,3)}])
   assert.throws(()=>validate({...doc,...delta},env));
 for(const delta of [{historyAfter:'other'},{qmpAfter:37},{extended:[1,2,'PENDING_VOIDED']},{case:null},{available:[100,98]}])
   assert.throws(()=>validate({...doc,ledger:{...doc.ledger,...delta}},env));
});
test('signing job has no checkout, private key, environment or publisher access',()=>{
 const workflow=fs.readFileSync('.github/workflows/genesis-finance-evidence.yml','utf8');
 const [transaction,rest]=workflow.split('\n  attest:\n');
 const [sign,verify]=rest.split('\n  verify:\n');
 assert.doesNotMatch(transaction+verify,/id-token: write/);
 assert.doesNotMatch(workflow,/secrets\.|environment:|contents: write|pull_request_target/);
 assert.match(sign,/id-token: write/);
 assert.doesNotMatch(sign,/checkout|node |bootstrap|source /);
 assert.match(verify,/--source-digest "\$GITHUB_SHA" --deny-self-hosted-runners/);
});
