'use strict';
// The pinned run and tree, not a dispatch payload, identify the QA evidence.
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {hash,verify}=require('./genesis-release-policy.cjs');
const artifact=require('./read-genesis-protected-android-artifact.cjs');
const {originalPin:source,preservationPin:archive}=artifact;
const repo='faust-0612/BUKLOD-Rork';
const runs=[
 [source.workflowRunId,source.sourceSha,'qa/genesis-206-coordinated-final-20261206','genesis-206-coordinated-final-export-qa','push',
  [[153033814365,'client'],[153033814574,'Exact cumulative regression summary (no release)'],[153033814602,'backend']]],
 [archive.workflowRunId,archive.sourceSha,'dev/genesis-artifact-preservation-20261212','genesis-exact-artifact-preservation','push',[[153036191440,'preserve']]],
 [49683106575,'fa7b6388a32398da8df45b79ff12e7f90f893a49','release/genesis-conso-exact-staging-20261212','genesis-conso-exact-staging-20261212','push',[[153037336938,'publish-staging']]],
 [49683463632,'4fa31f4d0b3f14611735d465b29b26605a988934','dev/music-1344-genesis-delivery','genesis-android-production-promotion','pull_request',[[153038585030,'recovery-policy']]]
];
const suites={
 Wall:'community-wall-v8-navigation-access',SALIKSIK:'saliksik-backend-security-20261112',
 Academy:'academy-auth-navigation-security-20261126',AcademyQRStandby:'academy-qr-database-budget',
 Mentoring:'mentoring-assessment-gate-security',ABAKA:'abaka-private-rls-20261203',
 Journal:'genesis-mission-journal-submission.test.cjs',Utos:'genesis-scope-faith-theme-navigation-appwide-20261204',
 Reporting:'faith-accomplishment-report-v2',Notifications:'connect-notification-alert-sync-20261206',
 MentoringFinance:'genesis-mentoring-finance-standby-security',MentoringExtendedReversal:'genesis-mentoring-share-reversal-security',
 AdMob:'genesis-ad-coverage-database-security',InstantNavigation:'community-wall-performance-navigation-session',
 CommunityCoordinator:'community-coordinator-navigation-auth-offline',RollbackReadiness:'genesis-coordinated-release-cutover-switchboard-security'
};
function checkRun(pin,r,jobs){
 const [id,sha,branch,name,event,required]=pin;
 assert.equal(r.repository.full_name,repo);
 assert.equal(r.head_repository.full_name,repo);
 assert.equal(r.id,id); assert.equal(r.head_sha,sha); assert.equal(r.head_branch,branch);
 assert.equal(r.path,'.github/workflows/'+name+'.yml');
 assert.equal(r.event,event); assert.equal(r.run_attempt,1);
 assert.equal(r.actor.login,'faust-0612'); assert.equal(r.triggering_actor.login,'faust-0612');
 assert.equal(r.status,'completed'); assert.equal(r.conclusion,'success');
 for(const [jobId,title] of required){
   const job=jobs.find(j=>j.id===jobId);
   assert(job && job.run_id===id && job.head_sha===sha && job.name===title);
   assert.equal(job.conclusion,'success');
   assert(job.steps.length && job.steps.every(s=>s.conclusion==='success'),'Incomplete evidence job '+title);
 }
}
function receipts(){
 const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
 const changed=new Set(git('diff','--name-only','--diff-filter=ACMR','7660dc1e7a509f8ca1ccf148b81a8e8f14cce190',source.sourceSha,'--','tests').split('\n'));
 const result={};
 for(const [name,file] of Object.entries(suites)){
   const path='tests/'+file+(file.endsWith('cjs')?'':'.test.mjs');
   assert(changed.has(path),'Missing from executed cumulative range: '+path);
   const blob=git('rev-parse',source.sourceSha+':'+path);
   result[name]=JSON.stringify({source,run:runs[0],suite:path,blob,
     recovery:name==='RollbackReadiness'?runs[3]:undefined});
 }
 return result;
}
const digestMap=files=>Object.fromEntries(Object.entries(files).map(([k,v])=>[k,'sha256:'+hash(v)]));
async function authenticate(get,sha){
 const records=await Promise.all(runs.map(async pin=>{
   const url='/actions/runs/'+pin[0];
   const [r,j]=await Promise.all([get(url),get(url+'/attempts/1/jobs?per_page=100')]);
   checkRun(pin,r,j.jobs);
   return r;
 }));
 artifact.verifyPreservedIdentity({...source,preservedArchive:archive},records[0],records[1],
   await get('/actions/artifacts/'+archive.artifactId));
 artifact.verifySourceTree(source.sourceSha,sha);
 execFileSync('git',['merge-base','--is-ancestor',runs[3][1],sha]);
 return receipts();
}
function request(env){
 const packet=JSON.parse(env.GENESIS_GITHUB_REQUEST);
 assert.deepEqual(Object.keys(packet).sort(),['ota','raw']);
 const {raw,ota}=packet;
 assert(typeof raw==='string'&&Buffer.byteLength(raw)<=16384);
 const b=JSON.parse(raw);
 assert.equal(raw,JSON.stringify(b));
 assert(['reserve','publish','one'].includes(env.GENESIS_STEP));
 assert.equal(b.deferActualVerification,true); assert.equal(b.deferFinanceVerification,true);
 assert.equal(ota.releaseSha,env.GITHUB_SHA);
 assert(artifact.identity(ota)&&ota.preservedArchive);
 assert.deepEqual(b.evidence,digestMap(receipts()));
 verify(b,ota,require('./promote-protected-genesis-android.cjs').backendChecks,env.GENESIS_STEP);
 return packet;
}
module.exports={authenticate,checkRun,runs,receipts,digestMap,request};

// Historical rows are hashed in the database. Never export identities or individual balances.
const history='9c49a9d8030a946af36775c5139b40e7303c8f5340e8c94a219980a687a1318d';
const ledgers=[
 ['public.buklod_rank_seasons'],['public.buklod_rank_season_results'],
 ['private.buklod_r38_user_cash_ledger','created_at'],['private.buklod_pf_finalized_value_ledger','finalized_at'],
 ['public.buklod_points_ledger','created_at'],['private.buklod_community_qmp_events','finalized_at']
];
function snapshotSQL(compatibility){
 const hashes=ledgers.map(([table,date])=>
   "(select encode(sha256(convert_to(coalesce(string_agg(encode(sha256(convert_to(to_jsonb(r)::text,'UTF8')),'hex'),'' order by id),''),'UTF8')),'hex') from "+
   table+" r "+(date?"where "+date+"<'2026-12-16 00:00:00+00'":"")+")");
 return [
  "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL TIMEZONE='UTC'; SET LOCAL statement_timeout='25s'; SET LOCAL lock_timeout='2s';",
  compatibility,
  "select json_build_object('history',encode(sha256(convert_to(jsonb_build_array("+hashes.join(',')+")::text,'UTF8')),'hex'),",
  "'at',floor(extract(epoch from statement_timestamp())*1000)::bigint,'project','yhanxndaqbmuzbdqlblu',",
  "'financeEnabled',(select enabled from private.buklod_mentoring_finance_operator_cutover_v1 where singleton),",
  "'financeHolds',(select count(*) from private.buklod_mentoring_reversal_finance_holds_v1),",
  "'pendingReviews',(select count(*) from private.buklod_mentoring_reward_review_v1),",
  "'cutoff',(select enabled from private.buklod_package_runtime_policy_v1 where package_name='org.mzbministry.buklod' and minimum_supported_version='2.0.6' and recommended_version='2.0.6'),",
  "'pendingTransitions',(select count(*) from private.genesis32_steps where completed_at is null),",
  "'previous',(select digest from private.genesis32_steps s where not exists(select from private.genesis32_steps n where n.previous=s.digest)),",
  "'prior',(select action from private.genesis32_steps s where not exists(select from private.genesis32_steps n where n.previous=s.digest)));",
  "ROLLBACK;"
 ].join('\n');
}
function checkSnapshot(db,now=Date.now()){
 assert.equal(db.project,'yhanxndaqbmuzbdqlblu');
 assert(Number.isSafeInteger(db.at)&&db.at<=now&&now-db.at<=300000);
 assert.equal(db.history,history,'Financial history mismatch');
 for(const key of ['pendingTransitions','financeHolds','pendingReviews'])assert.equal(db[key],0);
 assert.equal(db.financeEnabled,false); assert.equal(db.cutoff,false);
}
async function snapshot(){
 const {compatibility}=await import('./db-reconcile/compose-genesis-release-v2.mjs');
 const {connectionEnv}=require('./genesis-release-store.cjs');
 const data=execFileSync('psql',['-X','-qAt','-v','ON_ERROR_STOP=1'],{
    env:connectionEnv(process.env),input:snapshotSQL(compatibility),stdio:'pipe',encoding:'utf8',timeout:60000});
 const db=JSON.parse(data);
 checkSnapshot(db);
 return db;
}
function proof(env,db,verdict){
 return hash(JSON.stringify(['github-standby-v1',env.GITHUB_SHA,env.GITHUB_RUN_ID,
   env.GITHUB_RUN_ATTEMPT,env.GENESIS_STEP,verdict,db]));
}
function observe(env,packet,db){
 checkSnapshot(db);
 const b=JSON.parse(packet.raw);
 assert.equal(db.prior,({reserve:null,publish:'reserve',one:'publish'})[b.action]);
 assert.equal(b.previous,db.previous??'0'.repeat(64));
 const files=receipts();
 // A security review is specific to this owner request, pinned jobs and checked history.
 assert.deepEqual(digestMap(files),b.evidence);
 assert.equal(env.GITHUB_SHA,b.releaseSha);
 const security={result:'pass',releaseSha:env.GITHUB_SHA,evidence:digestMap(files),transitionDigest:hash(packet.raw)};
 const read=name=>{
   if(name==='main.json')return JSON.stringify(db);
   if(name==='security.json')return JSON.stringify(security);
   assert(name.endsWith('.receipt')&&Object.hasOwn(files,name.slice(0,-8)));
   return files[name.slice(0,-8)];
 };
 return require('./genesis-release-collector.cjs').collectObservation(packet,read);
}
async function audit(env){
 assert.equal(env.GITHUB_JOB,'standby-audit');
 assert.match(env.GENESIS_VERDICT,/^[a-f0-9]{64}$/);
 const db=await snapshot();
 console.log('Protected read-only history, finance, security, cutoff and journal checks passed');
 const gate=require('./buklod-season2-production-embargo.cjs');
 if(!env.BUKLOD_SEASON2_RELEASE_APPROVAL_JSON)throw Error('Protected Season 2 release record unavailable');
 gate.verifyProductionCheckout({releaseScope:'genesis-main-android-ota-only'});
 const auth=JSON.parse(env.BUKLOD_SEASON2_RELEASE_APPROVAL_JSON);
 assert.equal(auth.stagingRcVerifiedUpdateId,'01a27c3d-e932-789c-9053-0ea0a2a8f818');
 assert.equal(auth.androidOta.packageName,'org.mzbministry.buklod');
 assert.equal(auth.androidOta.projectId,'23dad7d0-389a-406e-8dec-08965dab85d8');
 assert.equal(auth.androidOta.channel,'production');
 assert.equal(auth.androidOta.platform,'android');
 assert.equal(auth.androidOta.runtime,require('./genesis-release-policy.cjs').runtime);
 assert(artifact.identity(auth.androidOta)&&auth.androidOta.preservedArchive&&auth.androidOta.releaseSha===env.GITHUB_SHA);
 if(env.GENESIS_STEP==='github-preflight'){
   console.log('Exact protected release record matched. Read only.');
   return;
 }
 const packet=request(env);
 assert.deepEqual(packet.ota,auth.androidOta);
 observe(env,packet,db);
 const payload=Buffer.from(JSON.stringify(db)).toString('base64');
 require('node:fs').appendFileSync(env.GITHUB_OUTPUT,'snapshot='+payload+'\naudit='+proof(env,db,env.GENESIS_VERDICT)+'\n');
}
module.exports={...module.exports,checkSnapshot,snapshotSQL,snapshot,proof,observe,audit};
if(require.main===module)audit(process.env).catch(e=>{
 const safe=['Protected Season 2 release record unavailable','Financial history mismatch'];
 const reason=safe.includes(e.message)?e.message:e.message.startsWith('SEASON2 PRODUCTION BLOCK')?'Season 2 evidence does not authorize this exact release':'Protected evidence missing or inconsistent';
 console.error(reason+'. No promotion.'); process.exitCode=1;
});
