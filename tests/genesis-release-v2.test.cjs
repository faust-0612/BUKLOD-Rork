'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,generateKeyPairSync,sign}=require('node:crypto');
const {health,route,runtime,verify,legacy,branch,bundle}=require('../scripts/genesis-release-policy.cjs');
const {backendChecks}=require('../scripts/promote-protected-genesis-android.cjs');
const now=Date.now();
test('runtime-only rollout preserves exact default and rejects invalid shares',()=>{
  const base=randomUUID(),target=randomUUID();
  for(const p of [1,10,100]){
    const r=route(base,target,p);
    assert.equal(r.data[0].branchMappingLogic[1].operand,runtime);
    assert.equal(r.data[0].branchMappingLogic[2].operand,p/100);
    assert.deepEqual(r.data[1],route(base,null,0).data[0]);
  }
  assert.throws(()=>route(base,base,1));
  assert.throws(()=>route(base,target,99));
});
test('small cohorts need full day, independent native telemetry and repeat launches',()=>{
  const h={percent:1,population:144,assigned:2,installs:2,starts:5,crashes:0,
    controlStarts:100,controlCrashes:0,start:now-86400000,transitionAt:now-86400001,end:now,
    nativeDenominator:true,earlyCrashesCovered:true,retainedRelaunch:true,signedCandidate:true,
    matchedBaseline:true,noIncident:true,legacyHealthy:true,financialIntegrity:true,authHealthy:true,
    allObservedRelaunched:true,smallSampleApproved:true};
  health(h,'ten',now);
  health(h,'full',now,true);
  assert.throws(()=>health(h,'full',now));
  assert.throws(()=>health({...h,percent:10},'full',now,true));
  assert.throws(()=>health({...h,crashes:1},'full',now,true));
  assert.throws(()=>health(h,'activate',now,true));
  for(const bad of [{population:0},{installs:1},{crashes:1},{nativeDenominator:false},
    {end:now-400000},{start:now-3600000},{smallSampleApproved:false},{starts:3},{percent:10}])
    assert.throws(()=>health({...h,...bad},'ten',now));
  const wide={...h,population:10000,assigned:100,installs:100,starts:100,start:now-3600000};
  health(wide,'ten',now);
  assert.throws(()=>health({...wide,crashes:1},'ten',now));
});
function fixture(){
  const ota={releaseSha:'a'.repeat(40),sourceSha:'b'.repeat(40),archiveSha256:'c'.repeat(64),bundleSha256:bundle,backendReceiptId:'synthetic-approval'};
  const b={...ota,policy:'genesis32-readiness-v2',receiptId:ota.backendReceiptId,action:'one',
    runtime,build:32,projectId:'23dad7d0-389a-406e-8dec-08965dab85d8',legacyManifestId:legacy,
    legacyHash:'dSE4-h-NpNWWrleZwkdFD6x9ul18TqM4RHTZPceCPsw',channelId:randomUUID(),baseId:randomUUID(),
    embeddedSha256:'3db7c7aabea37f9f2efd53ad592f34f1e2e514c015a57ea3da258ee668d1c89a',
    stagingGroup:'dcc0f007-2a41-4e26-9f28-75e8958e02db',branch,nonce:randomUUID(),previous:'0'.repeat(64),
    issuedAt:now,expiresAt:now+60000,evidence:Object.fromEntries(backendChecks.map((k,i)=>
      [k==='Rollback'?'RollbackReadiness':k,'sha256:'+i.toString(16).repeat(64)])),
    season1RankingsUnchanged:true,season1PayoutsUnchanged:true,compatible:true,noIncident:true,runtimeExclusive:true,
    recoveryAuthority:true,protocolVerified:true,writeFenceReady:true,observerReady:true,protectedExecutor:true,
    evidenceVerified:true,legacyUnchanged:true,cutoffDisabled:true,runtimeRouteRehearsed:true,candidateLocked:true,
    allAssetsVerified:true,riskAccepted:true,updateId:randomUUID(),group:randomUUID(),candidateId:randomUUID()};
  return {ota,b};
}
test('readiness never supplies actual restoration and every feature stays mandatory',()=>{
  const {ota,b}=fixture();
  verify(b,ota,backendChecks,'one',now);
  for(const name of Object.keys(b.evidence)){
    const e={...b.evidence};delete e[name];
    assert.throws(()=>verify({...b,evidence:e},ota,backendChecks,'one',now));
  }
  for(const delta of [{rollbackReady:true},{clientBaselineRestored:true},{cutoffDisabled:false},{action:'ten'},
    {expiresAt:now},{runtimeExclusive:false},{observerReady:false},{season1PayoutsUnchanged:false}])
    assert.throws(()=>verify({...b,...delta},ota,backendChecks,'one',now));
  const rec={...b,action:'restore',writesFenced:true,ledgerReconciled:true,directiveObserved:true,cachedClientsSafe:true,cohortsRecovered:true};
  assert.throws(()=>verify(rec,ota,backendChecks,'restore',now));
  rec.trace={signatureVerified:true,retainedState:true,stableRelaunch:true,sameInstallation:true,noReinstall:true,
    traceDigest:'a'.repeat(64),updateId:b.updateId,from:bundle,to:b.embeddedSha256,launched:now-4,directive:now-3,restored:now-2,relaunched:now-1};
  verify(rec,ota,backendChecks,'restore',now);
  rec.trace.sameInstallation=false;
  assert.throws(()=>verify(rec,ota,backendChecks,'restore',now));
});

test('live Expo insights must corroborate signed time slice, failures, group and platform',()=>{
  const {expoWindow}=require('../scripts/genesis-release-policy.cjs');
  const expo={installs:4,failedInstalls:0,uniqueUsers:2};
  const b={group:randomUUID(),updateId:randomUUID(),health:{start:1,end:2,installs:2,controlCrashes:0,controlStarts:20,expo}};
  const row={platform:'ANDROID',updateId:b.updateId,totals:expo};
  const data={groupId:b.group,timespan:{start:new Date(1).toISOString(),end:new Date(2).toISOString()},platforms:[row]};
  expoWindow(b,data);
  for(const delta of [{groupId:randomUUID()},{timespan:{start:'old'}},{platforms:[]},
    {platforms:[row,row]},{platforms:[{...row,platform:'ios'}]},
    {platforms:[{...row,totals:{...expo,installs:3}}]}])
    assert.throws(()=>expoWindow(b,{...data,...delta}));
  expo.installs=0;
  assert.throws(()=>expoWindow(b,data));
  expo.installs=1000;
  expo.failedInstalls=1;
  assert.throws(()=>expoWindow(b,data));
});

const fs=require('node:fs');
const {verifyPacket,enforce,evidence,approvalDigest,runIdentity}=require('../scripts/genesis-release-verifier.cjs');
const {hash}=require('../scripts/genesis-release-policy.cjs');
function signedFixture(action='one',defer=false,financeDefer=false){
  const {ota,b}=fixture();
  const pins=fs.readFileSync('scripts/read-genesis-protected-android-artifact.cjs','utf8');
  const pin=name=>JSON.parse(pins.split('const '+name+'=Object.freeze(')[1].split(');')[0]);
  Object.assign(ota,pin('originalPin'),{preservedArchive:pin('preservationPin')});
  Object.assign(b,{sourceSha:ota.sourceSha,archiveSha256:ota.archiveSha256,action});
  if(defer)b.deferActualVerification=true;
  if(financeDefer)b.deferFinanceVerification=true;
  const owner=generateKeyPairSync('ed25519'),observer=generateKeyPairSync('ed25519');
  const pem=k=>k.publicKey.export({type:'spki',format:'pem'});
  const signed=(k,data)=>sign(null,Buffer.from(data),k.privateKey).toString('base64');
  const raw=JSON.stringify(b);
  const repo='faust-0612/BUKLOD-Rork';
  const env={GITHUB_REPOSITORY:repo,GITHUB_REF:'refs/heads/main',GITHUB_SHA:ota.releaseSha,
    GITHUB_WORKFLOW_REF:repo+'/.github/workflows/genesis-android-production-promotion.yml@refs/heads/main',
    GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_ACTOR:'faust-0612',GITHUB_TRIGGERING_ACTOR:'faust-0612',
    GITHUB_REF_PROTECTED:'true',GITHUB_RUN_ID:'42',GITHUB_RUN_ATTEMPT:'1',GENESIS_STEP:action,
    GENESIS_APPROVAL_DIGEST:approvalDigest(raw,ota),GENESIS_OBSERVER_KEY:pem(observer)};
  function packet(delta={},signer=observer){
    const observation=JSON.stringify({...b,transitionDigest:hash(raw),authenticatedFinance:true,
      extendedReversal:true,ledgerReconciled:true,historyUnchanged:true,securityVerified:true,
      eligibleInstallations:true,nativeLaunchAttempts:true,earlyCrashCoverage:true,assignmentCoverage:true,...delta});
    return {raw,ota,observation,signature:signed(signer,'genesis-observation-v1\n'+observation)};
  }
  return {env,packet,raw,ota,owner,b};
}
test('GitHub owner dispatch and independent observer must attest the same exact release',()=>{
  const {env,packet,owner}=signedFixture();
  const p=packet();
  assert.match(verifyPacket(env,p),/^[a-f0-9]{64}$/);
  assert.throws(()=>verifyPacket(env,packet({},owner)));
  assert.throws(()=>verifyPacket({...env,GENESIS_APPROVAL_DIGEST:''},p));
  assert.throws(()=>verifyPacket(env,{...p,raw:p.raw+' '}));
  assert.throws(()=>verifyPacket(env,{...p,observation:p.observation+' '}));
  for(const delta of [{authenticatedFinance:false},{extendedReversal:false},{historyUnchanged:false},
    {securityVerified:false},{earlyCrashCoverage:false},{nativeLaunchAttempts:false},{assignmentCoverage:false},
    {transitionDigest:hash('old')},{evidence:{}},{ledgerReconciled:false}])
    assert.throws(()=>verifyPacket(env,packet(delta)));
});
test('executor rejects missing verdict, changed inputs and cross-attempt replay',()=>{
  const {env,packet,raw,ota}=signedFixture();
  const p=packet();
  const exec={...env,GITHUB_JOB:'promote',GENESIS_VERIFICATION_PACKET:JSON.stringify(p),
    GENESIS_VERDICT:verifyPacket(env,p)};
  enforce(exec,raw,ota);
  for(const delta of [{GENESIS_VERDICT:''},{GITHUB_RUN_ID:'43'},{GITHUB_RUN_ATTEMPT:'2'},
    {GITHUB_JOB:'verify-owner'},{GITHUB_ACTOR:'other'},{GITHUB_TRIGGERING_ACTOR:'other'},
    {GITHUB_REF_PROTECTED:'false'},{GITHUB_SHA:'f'.repeat(40)},{GITHUB_EVENT_NAME:'push'},
    {GITHUB_REF:'refs/heads/dev'},{GENESIS_STEP:'ten'},{GITHUB_WORKFLOW_REF:'other'}])
    assert.throws(()=>enforce({...exec,...delta},raw,ota));
  assert.throws(()=>enforce(exec,raw+' ',ota));
  assert.throws(()=>enforce(exec,raw,{...ota,artifactId:1}));
});
test('containment stays available during observer outage but cannot close recovery',()=>{
  const {env,raw,ota}=signedFixture('contain');
  assert.match(verifyPacket(env,{raw,ota}),/^[a-f0-9]{64}$/);
  assert.throws(()=>verifyPacket({...env,GENESIS_APPROVAL_DIGEST:''},{raw,ota}));
  assert.match(verifyPacket({...env,GENESIS_OBSERVER_KEY:''},{raw,ota}),/^[a-f0-9]{64}$/);
  assert.throws(()=>evidence({action:'restore'},{raw},env.GENESIS_OBSERVER_KEY));
});
test('verifier has read-only access, no production credentials and controls job admission',()=>{
  const workflow=fs.readFileSync('.github/workflows/genesis-android-production-promotion.yml','utf8');
  const [executor,verifier]=workflow.split('\n  promote:')[1].split('\n  verify-owner:');
  assert.match(executor,/needs: \[verify-owner, standby-audit\]/);
  assert.match(executor,/needs.verify-owner.result == 'success'/);
  assert.match(executor,/GENESIS_VERDICT: .*needs.verify-owner.outputs.verdict/);
  assert.match(executor,/environment: production/);
  assert.match(verifier,/permissions:\s+actions: read\s+deployments: read\s+contents: read\s+runs-on/);
  assert.match(verifier,/run: node scripts\/genesis-release-verifier.cjs/);
  assert.doesNotMatch(verifier,/environment:|EXPO_TOKEN|GENESIS_PG|BUKLOD_SEASON2|promote-protected|write-all/);
  assert.doesNotMatch(workflow,/GENESIS_REVIEWER|continue-on-error/);
});
test('production permits exactly the lowercase main branch and no admin bypass',()=>{
  const {protection}=require('../scripts/genesis-release-verifier.cjs');
  const config={id:29445705048,can_admins_bypass:false,
    deployment_branch_policy:{custom_branch_policies:true,protected_branches:false}};
  const rules={total_count:1,branch_policies:[{type:'branch',name:'main'}]};
  protection(config,rules);
  for(const delta of [{can_admins_bypass:true},{deployment_branch_policy:null},{id:1}])
    assert.throws(()=>protection({...config,...delta},rules));
  for(const delta of [{total_count:2},{branch_policies:[{type:'tag',name:'main'}]},
    {branch_policies:[{type:'branch',name:'Main'}]}])
    assert.throws(()=>protection(config,{...rules,...delta}));
});
test('consolidated inventory admits only scoped publisher changes and stays source-only',()=>{
  const {assertDiff}=require('../scripts/read-genesis-protected-android-artifact.cjs');
  const file='.buklod/scopes/genesis-main-consolidated-20261207.json';
  const m=JSON.parse(fs.readFileSync(file));
  assert.equal(m.productionOtaAuthorized,false);
  assert.equal(m.signedReleaseReady,false);
  assert.equal(m.releaseStatus,'SOURCE_REVIEW_ONLY_NO_PUBLICATION');
  assertDiff([file]);
  for(const scope of ['genesis-recovery-v2-20261212','genesis-verified-web-operator-20261213','genesis-owner-automation-20261213']){
    const path='.buklod/scopes/'+scope+'.json';
    assert(m.componentScopePaths.includes(path));
    const component=JSON.parse(fs.readFileSync(path));
    assertDiff(component.allowedPaths);
    for(const item of component.allowedPaths)assert(m.allowedPaths.includes(item),item);
  }
  for(const path of ['src/app/_layout.tsx','app.config.js','.buklod/scopes/other.json'])
    assert.throws(()=>assertDiff([file,path]));
});

const collector=require('../scripts/genesis-release-collector.cjs');
function collectorData(defer=false,financeDefer=false){
  const {env,ota,owner,b}=signedFixture('one',defer,financeDefer);
  const project='yhanxndaqbmuzbdqlblu';
  const credit={kind:'MentoringFinance',role:'authenticated',isolated:true,project,result:'committed',
    actorAudit:hash('audit'),transaction:hash('credit'),source:hash('source'),historyBefore:hash('before'),
    historyAfter:hash('before'),duplicateMutations:0,unauthorizedWrites:0,at:now-300,bp:8,qmp:4,
    before:{bp:0,qmp:0},after:{bp:8,qmp:4}};
  const reversal={...credit,kind:'MentoringExtendedReversal',actorAudit:hash('audit2'),transaction:hash('reversal'),original:credit.transaction,
    at:now-200,bp:-8,qmp:-4,before:credit.after,after:credit.before};
  const observer=generateKeyPairSync('ed25519');
  env.GENESIS_OBSERVER_KEY=observer.publicKey.export({type:'spki',format:'pem'});
  const files={'observer.pem':observer.privateKey.export({type:'pkcs8',format:'pem'})};
  for(const k of Object.keys(b.evidence)){
    const data=JSON.stringify(k===credit.kind?credit:k===reversal.kind?reversal:{fixture:k});
    files[k+'.receipt']=data;
    b.evidence[k]='sha256:'+hash(data);
  }
  const raw=JSON.stringify(b);
  env.GENESIS_APPROVAL_DIGEST=approvalDigest(raw,ota);
  files['main.json']=JSON.stringify({at:now,project,financeHolds:0,pendingReviews:0,pendingTransitions:0,financeEnabled:false});
  files['security.json']=JSON.stringify({evidence:b.evidence,releaseSha:b.releaseSha,result:'pass',transitionDigest:hash(raw)});
  const installation=hash('install');
  const feed={runtime,build:32,channel:'production',platform:'android',package:'org.mzbministry.buklod',
    signatureVerified:true,capture:'native-pre-js',lostEvents:0,start:now-86400000,end:now,percent:0,eligible:1,assigned:0,
    assignments:[{installation,arm:'baseline'}],totalAttempts:1,attempts:[{installation,attempt:hash('launch'),
      at:now-1000,outcome:'ready',bundle:b.embeddedSha256,matched:true}]};
  files['native.json']=JSON.stringify(feed);
  return {env,files,input:{raw,ota},credit,reversal,owner,feed,b};
}
test('collector issues a verifier-compatible packet only from matching protected evidence',()=>{
  const {input,files,env,owner}=collectorData();
  const collect=(delta={})=>collector.collect(input,k=>({...files,...delta})[k],now);
  assert.match(verifyPacket(env,collect()),/^[a-f0-9]{64}$/);
  assert.throws(()=>verifyPacket(env,collect({'observer.pem':owner.privateKey.export({type:'pkcs8',format:'pem'})})));
  for(const delta of [{'native.json':'{}'},{'security.json':'{}'},{'MentoringFinance.receipt':'tampered'},
    {'main.json':JSON.stringify({...JSON.parse(files['main.json']),at:now-300001})},
    {'main.json':JSON.stringify({...JSON.parse(files['main.json']),financeHolds:1})}])
    assert.throws(()=>collect(delta));
});
test('collector refuses unlinked, unauthorized or history-changing reversals',()=>{
  const {credit,reversal}=collectorData();
  for(const delta of [{actorAudit:credit.actorAudit},{isolated:false},{role:'service_role'},{original:hash('other')},{qmp:-3},{bp:0},
    {after:{bp:1,qmp:0}},{duplicateMutations:1},{unauthorizedWrites:1},{historyAfter:hash('different')}])
    assert.throws(()=>collector.finance(credit,{...reversal,...delta}));
});
test('collector reconstructs the cohort and counts native crashes and individual relaunches',()=>{
  const {feed,b}=collectorData();
  const h={population:2,assigned:2,installs:2,starts:4,crashes:0,controlStarts:2,controlCrashes:0,percent:1,
    start:feed.start,end:feed.end,transitionAt:feed.start,nativeDenominator:true,earlyCrashesCovered:true,
    retainedRelaunch:true,signedCandidate:true,matchedBaseline:true,noIncident:true,legacyHealthy:true,
    financialIntegrity:true,authHealthy:true,allObservedRelaunched:true,smallSampleApproved:true};
  Object.assign(b,{action:'ten',health:h});
  Object.assign(feed,{percent:1,updateId:b.updateId,eligible:2,assigned:2,totalAttempts:6});
  const template=feed.attempts[0];
  feed.assignments=[];feed.attempts=[];
  for(const installation of [hash('a'),hash('b')]){
    feed.assignments.push({installation,arm:'candidate'});
    feed.attempts.push({...template,installation,attempt:hash(installation)});
    for(const i of [1,2])feed.attempts.push({installation,attempt:hash(installation+i),at:now-10+i,
      outcome:'ready',bundle,updateId:b.updateId});
  }
  collector.native(feed,b,now);
  for(const delta of [{capture:'js'},{lostEvents:1},{eligible:145},{totalAttempts:5},{signatureVerified:false}])
    assert.throws(()=>collector.native({...feed,...delta},b,now));
  for(const delta of [{outcome:'early-crash'},{attempt:feed.attempts[1].attempt},{installation:feed.attempts[4].installation}]){
    const f=structuredClone(feed);Object.assign(f.attempts[2],delta);
    assert.throws(()=>collector.native(f,b,now));
  }
});


test('GitHub API run identity is exact and dispatch digest cannot be replayed or substituted',()=>{
  const {env,packet,raw,ota}=signedFixture();
  const record={id:42,run_attempt:1,event:'workflow_dispatch',head_branch:'main',head_sha:ota.releaseSha,
    path:'.github/workflows/genesis-android-production-promotion.yml',repository:{full_name:env.GITHUB_REPOSITORY},
    actor:{login:'faust-0612'},triggering_actor:{login:'faust-0612'}};
  runIdentity(env,record);
  for(const delta of [{id:43},{run_attempt:2},{event:'push'},{head_branch:'dev'},{head_sha:'f'.repeat(40)},
    {path:'other.yml'},{repository:{full_name:'other/repo'}},{actor:{login:'other'}},{triggering_actor:{login:'other'}}])
    assert.throws(()=>runIdentity(env,{...record,...delta}));
  assert.throws(()=>verifyPacket({...env,GENESIS_APPROVAL_DIGEST:approvalDigest(raw+' ',ota)},packet()));
  const w=fs.readFileSync('.github/workflows/genesis-android-production-promotion.yml','utf8');
  assert.match(w,/approval_digest:\s+description:/);
  assert.doesNotMatch(w,/GENESIS_OPERATOR_(?:KEY|PUBLIC_KEY|SIG|SIGNATURE)/);
});

test('single cutover packet is authoritative only after exact protected approval and verifier binding',()=>{
  const {env,packet,raw,ota}=signedFixture();
  const p=packet();
  const exec={...env,GITHUB_JOB:'promote',GENESIS_VERIFICATION_PACKET:JSON.stringify(p),
    GENESIS_VERDICT:verifyPacket(env,p)};
  enforce(exec,JSON.parse(exec.GENESIS_VERIFICATION_PACKET).raw,ota);
  assert.throws(()=>enforce(exec,raw,{...ota,backendReceiptId:'different-approval'}));
  const changed={...p,raw:raw+' '};
  assert.throws(()=>enforce({...exec,GENESIS_VERIFICATION_PACKET:JSON.stringify(changed)},changed.raw,ota));
  const workflow=fs.readFileSync('.github/workflows/genesis-android-production-promotion.yml','utf8');
  const [publisher,verifier]=workflow.split('\n  promote:')[1].split('\n  verify-owner:');
  for(const job of [publisher,verifier])
    assert.match(job,/GENESIS_VERIFICATION_PACKET: .*secrets.GENESIS_VERIFICATION_PACKET/);
  assert.doesNotMatch(workflow,/BUKLOD_GENESIS_BACKEND_CUTOVER_JSON:/);
  assert.match(publisher,/BUKLOD_SEASON2_RELEASE_APPROVAL_JSON: .*secrets.BUKLOD_SEASON2_RELEASE_APPROVAL_JSON/);
});

test('protected publisher uses fixed MAIN session pooler with full TLS and isolated credentials',()=>{
  const {connectionEnv}=require('../scripts/genesis-release-store.cjs');
  const input={PATH:'/fixture',GENESIS_PGUSER:'release_operator',GENESIS_PGPASSWORD:'fixture-only',
    GENESIS_CA_FILE:'/fixture/ca.crt',PGHOST:'other.invalid',PGSSLMODE:'disable',PGPORT:'6543'};
  const env=connectionEnv(input);
  assert.deepEqual(env,{PATH:'/fixture',PGHOST:'aws-0-ap-northeast-1.pooler.supabase.com',
    PGPORT:'5432',PGDATABASE:'postgres',PGUSER:'release_operator.yhanxndaqbmuzbdqlblu',
    PGPASSWORD:'fixture-only',PGSSLMODE:'verify-full',PGSSLROOTCERT:'/fixture/ca.crt',PGCONNECT_TIMEOUT:'10'});
  for(const delta of [{GENESIS_PGUSER:''},{GENESIS_PGUSER:'postgres.otherproject'},
    {GENESIS_PGUSER:'postgres.yhanxndaqbmuzbdqlblu'},{GENESIS_PGPASSWORD:''},{GENESIS_CA_FILE:''}])
    assert.throws(()=>connectionEnv({...input,...delta}));
  const store=fs.readFileSync('scripts/genesis-release-store.cjs','utf8');
  assert.match(store,/BEGIN; SET LOCAL lock_timeout/);
  assert.match(store,/COMMIT;/);
  assert.match(store,/ON_ERROR_STOP=1/);
});

test('owner-only database preflight cannot publish or change production records',()=>{
  const w=fs.readFileSync('.github/workflows/genesis-android-production-promotion.yml','utf8');
  const pre=w.split('\n  db-preflight:')[1].split('\n  verify-owner:')[0];
  assert.match(pre,/inputs.transition == 'db-preflight'/);
  assert.match(pre,/inputs.approval_digest == 'READ_ONLY'/);
  assert.match(pre,/github.ref_protected/);
  assert.match(pre,/github.triggering_actor == 'faust-0612'/);
  assert.match(pre,/environment: production/);
  assert.doesNotMatch(pre,/EXPO_TOKEN|GENESIS_VERIFICATION_PACKET|promote-protected/);
  assert.match(w.split('\n  verify-owner:')[1],/inputs.transition != 'db-preflight'/);
  const store=fs.readFileSync('scripts/genesis-release-store.cjs','utf8').split('function preflight()')[1];
  assert.match(store,/BEGIN READ ONLY/);
  assert.match(store,/ROLLBACK/);
  assert.doesNotMatch(store,/genesis32_claim|genesis32_finish/);
});

test('owner-approved pre-delivery telemetry deferral does not waive finance, security or post-delivery health',()=>{
  for(const action of ['reserve','publish','one']){
    const {env,packet,b,ota}=signedFixture(action,true);
    if(action==='publish'){b.unlinked=true;b.branchAbsent=true;}
    // Verify policy separately for publication-specific identity flags.
    verify(b,ota,backendChecks,action,now);
    for(const later of ['ten','full','activate','cutoff','web','restore'])
      assert.throws(()=>verify({...b,action:later},ota,backendChecks,later,now));
    assert.throws(()=>verify({...b,health:{}},ota,backendChecks,action,now));
    assert.throws(()=>verify({...b,monitoring:{}},ota,backendChecks,action,now));
    assert.throws(()=>verify({...b,writeFenceReady:false},ota,backendChecks,action,now));
    if(action==='publish')continue;
    const deferred={actualVerificationDeferred:true,providerReportsVerified:false,
      eligibleInstallations:false,nativeLaunchAttempts:false,earlyCrashCoverage:false,assignmentCoverage:false};
    assert.match(verifyPacket(env,packet(deferred)),/^[a-f0-9]{64}$/);
    for(const delta of [{authenticatedFinance:false},{extendedReversal:false},{ledgerReconciled:false},
      {securityVerified:false},{historyUnchanged:false},{nativeLaunchAttempts:true},{providerReportsVerified:true}])
      assert.throws(()=>verifyPacket(env,packet({...deferred,...delta})));
  }
  const {input,files,env}=collectorData(true);
  const collect=(delta={})=>collector.collect(input,k=>{
    if(k==='native.json'||k==='provider.json')throw Error('Pre-delivery telemetry must not be read');
    return {...files,...delta}[k];
  },now);
  const packet=collect();
  assert.match(verifyPacket(env,packet),/^[a-f0-9]{64}$/);
  assert.equal(JSON.parse(packet.observation).actualVerificationDeferred,true);
  assert.throws(()=>collect({'MentoringFinance.receipt':'tampered'}));
  assert.throws(()=>collect({'security.json':'{}'}));
});

test('standby finance deferral is explicit and cannot authorize expansion or activation',()=>{
  const {env,packet,b,ota}=signedFixture('one',true,true);
  const deferred={actualVerificationDeferred:true,providerReportsVerified:false,
    eligibleInstallations:false,nativeLaunchAttempts:false,earlyCrashCoverage:false,assignmentCoverage:false,
    financeVerificationDeferred:true,financeStandbyVerified:true,authenticatedFinance:false,
    extendedReversal:false,ledgerReconciled:false};
  assert.match(verifyPacket(env,packet(deferred)),/^[a-f0-9]{64}$/);
  for(const action of ['ten','full','activate','cutoff','web','restore'])
    assert.throws(()=>verify({...b,action},ota,backendChecks,action,now));
  for(const delta of [{financeStandbyVerified:false},{authenticatedFinance:true},{extendedReversal:true},
    {ledgerReconciled:true},{historyUnchanged:false},{securityVerified:false}])
    assert.throws(()=>verifyPacket(env,packet({...deferred,...delta})));
  const f=collectorData(true,true);
  const p=collector.collect(f.input,k=>f.files[k],now);
  assert.equal(JSON.parse(p.observation).financeVerificationDeferred,true);
  assert.equal(JSON.parse(p.observation).authenticatedFinance,false);
  assert.throws(()=>collector.collect(f.input,k=>k==='main.json'?JSON.stringify({...JSON.parse(f.files[k]),financeEnabled:true}):f.files[k],now));
  const sql=fs.readFileSync('scripts/db-reconcile/genesis_release_compatibility.sql','utf8');
  assert.match(sql,/Active or missing flag/);
  assert.match(sql,/Standby schedule drift/);
  const compose=fs.readFileSync('scripts/db-reconcile/compose-genesis-release-v2.mjs','utf8');
  assert.match(compose,/\['reserve','publish','one','ten','full'\].*compatibility/);
});

// The verifier's semantic core can be reused without an external signing key.
 // The existing publisher must never accept unsigned observations.
test('GitHub verifier preparation: evidence validation independent of signing; unsigned publication still fails closed',()=>{
  const {input,files,env}=collectorData(true,true);
  const read=k=>{
    assert.notEqual(k,'observer.pem','semantic checks must not read a signing key');
    return files[k];
  };
  const observation=collector.collectObservation(input,read,now);
  assert.equal(observation.financeStandbyVerified,true);
  assert.equal(observation.authenticatedFinance,false);
  assert.equal(observation.actualVerificationDeferred,true);
  assert.equal(observation.providerReportsVerified,false);
  assert.equal(observation.historyUnchanged,true);
  assert.equal(observation.securityVerified,true);
  const v=require('../scripts/genesis-release-verifier.cjs');
  v.validateObservation(JSON.parse(input.raw),input.raw,observation);
  assert.throws(()=>v.validateObservation(JSON.parse(input.raw),input.raw,{...observation,historyUnchanged:false}));
  assert.throws(()=>v.validateObservation(JSON.parse(input.raw),input.raw,{...observation,authenticatedFinance:true}));
  assert.throws(()=>verifyPacket(env,{...input,observation:JSON.stringify(observation)}));
  assert.throws(()=>collector.collectObservation(input,k=>k==='security.json'?'{}':read(k),now));
  assert.throws(()=>collector.collectObservation(input,k=>k==='RollbackReadiness.receipt'?'tampered':read(k),now));
});

test('GitHub receipts require the pinned attempt, repository, job, steps and actor',()=>{
  const {runs,checkRun}=require('../scripts/genesis-release-github.cjs');
  for(const pin of runs){
    const [id,sha,branch,file,event,expected]=pin;
    const repository={full_name:'faust-0612/BUKLOD-Rork'},actor={login:'faust-0612'};
    const r={id,repository,head_repository:repository,head_sha:sha,head_branch:branch,
      path:'.github/workflows/'+file+'.yml',event,run_attempt:1,actor,triggering_actor:actor,
      status:'completed',conclusion:'success'};
    const jobs=expected.map(([job,name])=>({id:job,name,run_id:id,head_sha:sha,
      conclusion:'success',steps:[{conclusion:'success'}]}));
    checkRun(pin,r,jobs);
    for(const patch of [{run_attempt:2},{head_sha:'other'},{head_repository:{full_name:'fork'}},
      {triggering_actor:{login:'other'}},{path:'copied'},{conclusion:'failure'}])
      assert.throws(()=>checkRun(pin,{...r,...patch},jobs));
    for(const patch of [{run_id:0},{id:0},{steps:[]},{steps:[{conclusion:'skipped'}]}])
      assert.throws(()=>checkRun(pin,r,[{...jobs[0],...patch},...jobs.slice(1)]));
  }
});
test('GitHub standby refuses drift, stale data, missing fields and unverified expansion',()=>{
  const {checkSnapshot,request,snapshotSQL,proof}=require('../scripts/genesis-release-github.cjs');
  const db={at:500000,project:'yhanxndaqbmuzbdqlblu',financeEnabled:false,cutoff:false,
    history:'9c49a9d8030a946af36775c5139b40e7303c8f5340e8c94a219980a687a1318d',
    pendingTransitions:0,financeHolds:0,pendingReviews:0};
  checkSnapshot(db,500000);
  for(const patch of [{at:1},{at:500001},{project:'other'},{history:'changed'},{cutoff:true},
    {financeEnabled:true},{pendingReviews:1},{financeHolds:1},{pendingTransitions:null}])
    assert.throws(()=>checkSnapshot({...db,...patch},500000));
  assert.match(snapshotSQL(''),/^BEGIN .*READ ONLY;[\s\S]*ROLLBACK;$/);
  const {env,raw,ota}=signedFixture('one',true,true);
  const req={...env,GENESIS_GITHUB_REQUEST:JSON.stringify({raw,ota})};
  assert.throws(()=>request({...req,GENESIS_STEP:'full'}));
  assert.throws(()=>request({...req,GENESIS_GITHUB_REQUEST:JSON.stringify({raw,ota,observation:{}})}));
  for(const patch of [{GITHUB_RUN_ID:'100'},{GITHUB_RUN_ATTEMPT:'9'},{GITHUB_SHA:'other'},{GENESIS_STEP:'ten'}])
    assert.notEqual(proof(env,db,'a'),proof({...env,...patch},db,'a'));
  assert.notEqual(proof(env,db,'a'),proof(env,{...db,at:0},'a'));
});
test('preflight cannot publish and the read-only audit gets no Expo credentials',()=>{
  const w=fs.readFileSync('.github/workflows/genesis-android-production-promotion.yml','utf8');
  const [promote,audit]=w.split('\n  promote:')[1].split('\n  db-preflight:')[0].split('\n  standby-audit:');
  assert.match(promote,/inputs.transition != 'github-preflight'/);
  assert.match(promote,/needs.standby-audit.result == 'success'/);
  assert.match(promote,/GENESIS_AUDIT: .*needs.standby-audit.outputs.audit/);
  assert.match(audit,/needs.verify-owner.result == 'success'/);
  assert.doesNotMatch(audit,/EXPO_TOKEN|promote-protected|npm ci/);
});

test('app-only GitHub standby identity is exact and never authorizes expansion or season activation',()=>{
  const {standbyReleaseIdentity}=require('../scripts/genesis-release-github.cjs');
  const {originalPin,preservationPin}=require('../scripts/read-genesis-protected-android-artifact.cjs');
  const releaseSha='a'.repeat(40);
  const ota={...originalPin,preservedArchive:preservationPin,releaseSha,
    packageName:'org.mzbministry.buklod',projectId:'23dad7d0-389a-406e-8dec-08965dab85d8',
    platform:'android',channel:'production',runtime:'2.0.6-genesis-production-rc'};
  const env={GITHUB_SHA:releaseSha,GENESIS_STEP:'reserve'};
  for(const step of ['reserve','publish','one'])
    assert.equal(standbyReleaseIdentity({...env,GENESIS_STEP:step},ota),ota);
  for(const step of ['ten','full','activate','cutoff','web','restore','github-preflight'])
    assert.throws(()=>standbyReleaseIdentity({...env,GENESIS_STEP:step},ota));
  for(const patch of [{releaseSha:'b'.repeat(40)},{bundleSha256:'0'.repeat(64)},
    {preservedArchive:null},{projectId:'other'},{packageName:'other'},
    {channel:'preview'},{platform:'ios'},{runtime:'1.3.2'}])
    assert.throws(()=>standbyReleaseIdentity(env,{...ota,...patch}));
  const audit=fs.readFileSync('scripts/genesis-release-github.cjs','utf8').split('async function audit(env){')[1];
  assert.doesNotMatch(audit,/BUKLOD_SEASON2_RELEASE_APPROVAL_JSON/);
  assert.match(audit,/const db=await snapshot\(env\.GENESIS_STEP\)/);
  assert.match(audit,/observe\(env,packet,db\)/);
  const publisher=fs.readFileSync('scripts/promote-protected-genesis-android.cjs','utf8').split('function approved() {')[1].split('function productionBranch()')[0];
  assert.match(publisher,/if\(githubStandby\)[\s\S]*\.request\(env\)[\s\S]*else\{[\s\S]*verifyProductionCheckout/);
  assert.match(publisher,/\.enforce\(env,raw,ota\)/);
  assert.match(publisher,/policy\.verify\(backend,ota,backendChecks,env\.GENESIS_STEP\)/);
});

test('pinned EAS production channel envelope preserves exact mapping and rejects unrelated channels',()=>{
  const {productionChannel}=require('../scripts/genesis-release-policy.cjs');
  const id=randomUUID(),base=randomUUID();
  const c={id,name:'production',isPaused:false,branchMapping:route(base,null,0),updateBranches:[{name:'production',id:base}]};
  for(const input of [c,{currentPage:c}])assert.equal(productionChannel(input),c);
  for(const patch of [{name:'staging'},{isPaused:true},{id:'wrong'},{updateBranches:null}])
    assert.throws(()=>productionChannel({currentPage:{...c,...patch}}));
});

test('published first cohort keeps journal identity while the protected executor advances',()=>{
  const qa=require('../scripts/genesis-release-github.cjs');
  const v=require('../scripts/genesis-release-verifier.cjs');
  for(const step of ['one','contain','recover']){
    const {env,b,ota}=signedFixture(step);
    Object.assign(b,qa.published,{percent:1,previous:'cb8883dd4dd6113f1cc11967ddc3dfb9364272f7743929041cd4fbfb5cb4e0cd'});
    Object.assign(ota,{releaseSha:b.releaseSha,backendReceiptId:b.receiptId,packageName:'org.mzbministry.buklod',
      channel:'production',platform:'android',projectId:b.projectId,runtime});
    const raw=JSON.stringify(b);
    env.GENESIS_APPROVAL_DIGEST=v.approvalDigest(raw,ota);
    qa.standbyReleaseIdentity(env,ota);
    const verdict=v.binding(env,raw,ota,true);
    assert.notEqual(verdict,v.binding({...env,GITHUB_SHA:'c'.repeat(40)},raw,ota,true));
    for(const key of Object.keys(qa.published))assert.throws(()=>qa.publishedIdentity({...b,[key]:randomUUID()}));
    assert.throws(()=>qa.publishedIdentity({...b,previous:'0'.repeat(64),percent:10}));
    for(const patch of [{GITHUB_ACTOR:'other'},{GENESIS_APPROVAL_DIGEST:'bad'},{GENESIS_STEP:'ten'}])
      assert.throws(()=>v.binding({...env,...patch},raw,ota,true));
    assert.throws(()=>v.binding(env,raw,ota,false));
  }
});
test('only a pending first assignment can survive the emergency journal sequence',()=>{
  const {checkSnapshot}=require('../scripts/genesis-release-github.cjs');
  const db={at:now,project:'yhanxndaqbmuzbdqlblu',financeEnabled:false,cutoff:false,
    history:'9c49a9d8030a946af36775c5139b40e7303c8f5340e8c94a219980a687a1318d',
    pendingTransitions:1,pendingOne:1,financeHolds:0,pendingReviews:0};
  for(const [step,prior] of [['contain','one'],['recover','contain']]){
    checkSnapshot({...db,prior},now,step);
    for(const patch of [{pendingOne:0},{pendingTransitions:2},{prior:'publish'},{financeEnabled:true},
      {financeHolds:1},{pendingReviews:1},{cutoff:true},{history:'changed'},{at:now-300001}])
      assert.throws(()=>checkSnapshot({...db,prior,...patch},now,step));
    assert.throws(()=>checkSnapshot({...db,prior},now,'one'));
  }
});

test('direct full stays on the signed evidence path with the real first-cohort route',()=>{
  const policy=require('../scripts/genesis-release-policy.cjs');
  assert.equal(policy.priorPercent('full',true),1);
  assert.equal(policy.priorPercent('full',false),10);
  assert.throws(()=>policy.priorPercent('one',true));
  const {ota,b}=fixture();
  assert.throws(()=>verify({...b,directFull:true},ota,backendChecks,'one',now));
  assert.throws(()=>verify({...b,action:'full',directFull:true,deferActualVerification:true},ota,backendChecks,'full',now));
  assert.throws(()=>verify({...b,action:'full',directFull:true,deferFinanceVerification:true},ota,backendChecks,'full',now));
  const qa=require('../scripts/genesis-release-github.cjs');
  assert.throws(()=>qa.standbyReleaseIdentity({GENESIS_STEP:'full',GITHUB_SHA:ota.releaseSha},ota));
});

test('signed post-publication requests pin both release and executor, including full recovery',()=>{
  const {published}=require('../scripts/genesis-release-github.cjs');
  const {binding}=require('../scripts/genesis-release-verifier.cjs');
  for(const action of ['ten','full','activate','cutoff','web','contain','recover','restore']){
    const {env,b,ota}=signedFixture(action);
    Object.assign(b,published,{executorSha:env.GITHUB_SHA,percent:100});
    Object.assign(ota,{releaseSha:b.releaseSha,backendReceiptId:b.receiptId,packageName:'org.mzbministry.buklod',
      channel:'production',platform:'android',projectId:b.projectId,runtime});
    function check(delta={},github=false){
      const raw=JSON.stringify({...b,...delta});
      return binding({...env,GENESIS_APPROVAL_DIGEST:approvalDigest(raw,ota)},raw,ota,github);
    }
    assert.match(check(),/^[a-f0-9]{64}$/);
    for(const key of [...Object.keys(published),'executorSha'])assert.throws(()=>check({[key]:'c'.repeat(40)}));
    assert.throws(()=>check({},true));
    if(['contain','recover'].includes(action))assert.throws(()=>check({percent:99}));
  }
});

test('protected Expo delivery audit reads the pinned bytes and does not claim transitions',()=>{
  const audit=require('../scripts/promote-protected-genesis-android.cjs').deliveryAudit.toString();
  assert.match(audit,/await candidate\(b\)/);
  assert.match(audit,/await verifyBytes\(live,policy.bundle\)/);
  assert.match(audit,/routing\(b,percent\)/);
  assert.deepEqual([...audit.matchAll(/cli\('([^']+)'/g)].map(m=>m[1]),['channel:view','update:view']);
  assert.doesNotMatch(audit,/claim\(|approved\(|process\.env\.GENESIS_PG/);
});

test('application delivery rejects activation, other refs and unrelated actors',()=>{
  const {applicationTarget}=require('../scripts/promote-protected-genesis-android.cjs');
  const e={GITHUB_WORKFLOW_REF:'faust-0612/BUKLOD-Rork/.github/workflows/genesis-app-delivery.yml@refs/heads/main',
    GITHUB_REF_PROTECTED:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_ACTOR:'faust-0612',GITHUB_TRIGGERING_ACTOR:'faust-0612',TARGET:'android'};
  for(const TARGET of ['android','web','lean-android','restore-android'])assert.equal(applicationTarget({...e,TARGET}),TARGET);
  for(const key of Object.keys(e))assert.throws(()=>applicationTarget({...e,[key]:'activate'}));
});

test('web rollback requires a unique live alias and matching immutable deployment',async()=>{
  const {webRollbackTarget}=require('../scripts/promote-protected-genesis-android.cjs');
  const {host,webBaseline}=require('../scripts/genesis-release-web.cjs');
  assert.equal(webBaseline,'4e81b573ca96f2af93adebe34a5fcfcca87a04d867d56e36e0b28dc8faedef6e');
  const entry={node:{url:'https://buklod.expo.app',workerDeployment:{deploymentIdentifier:'prev1234',url:'https://buklod--prev1234.expo.app'}}};
  const resolve=(edges,value=webBaseline)=>webRollbackTarget(webBaseline,async()=>value,host,async()=>({
    ok:true,json:async()=>({data:{app:{byId:{workerDeploymentAliases:{edges}}}}})
  }));
  assert.equal(await resolve([entry]),'prev1234');
  await assert.rejects(resolve([]));
  await assert.rejects(resolve([entry,entry]));
  await assert.rejects(resolve([entry],'other'));
});

test('Expo Hosting accepts only exact convergence with bounded stale reads',async()=>{
  const {waitHosting}=require('../scripts/genesis-release-web.cjs');
  let waits=0;
  const pause=async ms=>{assert.equal(ms,5000);waits++;};
  await waitHosting(async()=>waits===2?'new':'old','old','new',pause);
  assert.equal(waits,2);
  await assert.rejects(waitHosting(async()=>'unknown','old','new',pause),/Unrecognized/);
  assert.equal(waits,2);
  waits=0;
  await assert.rejects(waitHosting(async()=>'old','old','new',pause),/converge/);
  assert.equal(waits,24);
});

test('successor lean delivery accepts only exact predecessor and candidate routing with unchanged legacy base',()=>{
 const {current,predecessor}=require('../scripts/genesis-lean-release.cjs');
 const {published:p}=require('../scripts/genesis-release-github.cjs');
 const old={...predecessor,id:randomUUID()};
 const next={id:randomUUID(),name:'next'};
 const c={id:p.channelId,name:'production',branchMapping:route(p.baseId,next.id,100),
  updateBranches:[{name:'production',id:p.baseId},next,old,{id:p.candidateId,name:branch}]};
 assert.equal(current(c,old,next),next);
 assert.equal(current({...c,branchMapping:route(p.baseId,old.id,100)},old,next),old);
 for(const change of [{isPaused:true},{id:randomUUID()},{branchMapping:route(randomUUID(),next.id,100)},
 {branchMapping:route(p.baseId,next.id,1)},{branchMapping:route(p.baseId,randomUUID(),100)},
 {branchMapping:route(p.baseId,p.candidateId,100)}])
   assert.throws(()=>current({...c,...change},old,next));
});
test('lean artifact is bound to the exact protected workflow and digest',()=>{
 const {leanPin:p,verifyGitHubIdentity:verify}=require('../scripts/read-genesis-protected-android-artifact.cjs');
 const repo={full_name:'faust-0612/BUKLOD-Rork'},owner={login:'faust-0612'};
 const run={id:p.workflowRunId,repository:repo,head_repository:repo,head_sha:p.sourceSha,head_branch:'main',
  actor:owner,triggering_actor:owner,event:'workflow_dispatch',path:'.github/workflows/genesis-production-android-rc.yml',conclusion:'success'};
 const file={id:p.artifactId,workflow_run:{id:run.id,head_sha:p.sourceSha},digest:'sha256:'+p.archiveSha256,
  name:'genesis-206-exact-android-rc-'+p.sourceSha,expired:false};
 verify(p,run,file);
 for(const k of Object.keys(p))assert.throws(()=>verify({...p,[k]:null},run,file));
 assert.throws(()=>verify(p,{...run,head_branch:'dev'},file));
 assert.throws(()=>verify(p,run,{...file,expired:true}));
});

test('consolidated #1394 release pairs both platforms with the reviewed source and last live rollback',()=>{
  const {leanPin}=require('../scripts/read-genesis-protected-android-artifact.cjs');
  const {predecessor}=require('../scripts/genesis-lean-release.cjs');
  const {webRollbackBaseline}=require('../scripts/genesis-release-web.cjs');
  const web=require('node:fs').readFileSync(require.resolve('../scripts/verify-genesis-frozen-web-artifact.py'),'utf8');
  const value=key=>web.split('\n').find(line=>line.startsWith(key+'=')).split('=')[1].split(' ')[0];
  assert.equal(leanPin.sourceSha,'cda8ab995da8bb4493b5419f47ab0a9a693a6b58');
  assert.equal(JSON.parse(value('SOURCE')),leanPin.sourceSha);
  assert.equal(leanPin.workflowRunId,53295973445);
  assert.equal(leanPin.artifactId,18464468658);
  assert.equal(leanPin.archiveSha256,'6f908cd6cd6eb2dae7a6c59bf70c9bb3eb848cce36ec2d2f3310227e8566ded5');
  assert.equal(Number(value('RUN')),53296028904);
  assert.equal(Number(value('ARTIFACT')),18465635209);
  assert.equal(predecessor.group,'7d5f82a9-3411-4cad-aa64-5e4ce649e4c4');
  assert.equal(leanPin.bundleSha256,'71f5ac0fab8c96073c42c10f16b71e908385c33a0d351fe9886add8f9d010cf8');
  assert.equal(JSON.parse(value('DIGEST')),'2581a412c4d16339f1e8b17c854a676115e212b5883682a0dd6415f61282ef87');
  assert.equal(Number(value('FILE_COUNT')),430);
  assert.equal(webRollbackBaseline,'b0478514560c374e72b7e451f02a00b4d71dfd844ed9957aef7472ca7318472d');
  assert.equal(predecessor.updateId,'01a2cbcb-9bd3-7865-a52d-5e63662822e9');
  assert.equal(predecessor.sha,'7788687bd0afa52cd443d8c605db9bdbcc619bb05f1a3d69713b5305d1842f80');
  assert.equal(predecessor.name,'genesis-32-'+predecessor.sha.slice(0,12));
  assert.notEqual(predecessor.sha,leanPin.bundleSha256);
});

test('compiled event checks require routes, prize status and explicit MZB consent choices on both platforms',()=>{
  const {verifyEventDisplay,deliver}=require('../scripts/genesis-lean-release.cjs');
  const markers=['Infinix HOT 60i 5G','Planned grand prize','Not open yet',
    'get_my_mzb_anniversary_2027_v1','get_my_buklod_bible_month_2027_v1',
    'save_my_mzb_2027_prize_choice_v1','PUBLISH PRIZE NOTICE','KEEP ORIGINAL TERMS',
    'ACCEPT PHONE PROPOSAL','WITHDRAW FROM GIVEAWAY','APPLY AGREED CHANGE',
    'No response means no consent.','/events/mzb-anniversary','/faith/bible-month'];
  for(const [platform,encoding] of [['Web','utf8'],['Android','utf16le']]){
    verifyEventDisplay(Buffer.from(markers.join('|'),encoding),platform);
    for(const missing of markers){
      const bytes=Buffer.from(markers.filter(token=>token!==missing).join('|'),encoding);
      assert.throws(()=>verifyEventDisplay(bytes,platform),/event display missing/);
    }
  }
  const sequence=deliver.toString();
  const check=sequence.indexOf('await verifyCompiledPair(input)');
  assert(check>sequence.indexOf('await downloadArtifact(') && check<sequence.indexOf("cli('update',"));
});
