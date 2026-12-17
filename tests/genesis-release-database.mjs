import {readFileSync} from 'node:fs';
import {randomUUID,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {effects,compatibility} from '../scripts/db-reconcile/compose-genesis-release-v2.mjs';
import {backendChecks} from '../scripts/promote-protected-genesis-android.cjs';
const {PGlite}=await import(process.env.PGLITE_ENTRY);
const db=new PGlite();
const load=name=>readFileSync('scripts/db-reconcile/'+name+'.sql','utf8');
const sha=x=>createHash('sha256').update(x).digest('hex');
const one=async sql=>(await db.query(sql)).rows[0].n;
const base=load('genesis_coordinated_cutover_switchboard_candidate');
const sal=load('saliksik_r4_canonical_cutover_candidate');
const od=load('genesis_open_discipleship_cutover_candidate');
const receipt={releaseSha:'a'.repeat(40),artifactSourceSha:'b'.repeat(40),bundleSha256:'c'.repeat(64),
 runtime:'2.0.6-genesis-production-rc',legacyManifestId:randomUUID(),legacyCutoffDisabled:true,
 proofs:Object.fromEntries(backendChecks.map(x=>[x==='Rollback'?'RollbackReadiness':x,'sha256:'+sha(x)]))};
const live={runtime:receipt.runtime,bundleSha256:receipt.bundleSha256,legacyManifestId:receipt.legacyManifestId,genesisManifestId:randomUUID()};
let previous='0'.repeat(64);
async function step(action,observed=live,finish=true,extra={}){
 const payload={policy:'genesis32-readiness-v2',nonce:randomUUID(),releaseSha:receipt.releaseSha,
  expiresAt:Date.now()+60000,previous,action,health:{transitionAt:Date.now()+1000},
  directiveObserved:action==='restore',trace:{directive:Date.now()+1000,sameInstallation:true},...extra};
 const digest=sha(JSON.stringify(payload));
 await db.transaction(async tx=>{
   await tx.query('select private.genesis32_claim($1,$2)',[payload,digest]);
   await tx.query("select set_config('buklod.release',$1,true), set_config('buklod.observed',$2,true)",[JSON.stringify(receipt),JSON.stringify(observed)]);
   await tx.exec(effects(action,true));
   if(finish) await tx.query('select private.genesis32_finish($1)',[digest]);
 });
 previous=digest;
}
try {
 await db.exec(readFileSync('tests/genesis-release-v2.sql','utf8'));
 await db.exec(load('genesis_release_v2'));
 await db.exec(base);
 // Compile only the ACL surface for installed Wall functions. No fixture member tables.
 await db.exec('set check_function_bodies=off;'+load('genesis_wall_v8_promotion_candidate')+'set check_function_bodies=on;');
 for(const [_,flag] of base.matchAll(/'(buklod_\w+_cutover_v1)'/g)){
  await db.exec(`create table private.${flag}(singleton boolean primary key,enabled boolean,activated_at timestamptz);
   insert into private.${flag} values(true,false,'2026-11-20T00:00:00Z')`);
 }
 await db.exec('insert into cron.job(jobname,schedule,command,active) select n,s,c,false from (values '+
   base.match(/for plan in select \* from \(values([\s\S]+?)\) configured/)[1]+') p(n,s,c,w)');
 const functions=[...sal.matchAll(/\('(saliksik_\w+\([^)]*\))','(?:authenticated|service_role)'\)/g)].map(x=>'public.'+x[1]);
 assert.equal(functions.length,17);
 functions.push('public.saliksik_internal_service_r4()','public.saliksik_admin_master_review_v1(uuid,jsonb,boolean,text)',
   ...[...od.matchAll(/'((?:private|public)\.buklod_\w+\([^)]*\))'/g)].map(x=>x[1]));
 for(const fn of functions) await db.exec(`create function ${fn} returns boolean language sql as $$ select false /* canonical_research_requires_independent_review pg_advisory_xact_lock auth.role() */ $$;
   revoke all on function ${fn} from public,anon,authenticated,service_role;`);
 await db.exec(compatibility);
 assert.equal(await one("select has_table_privilege('authenticated','private.genesis32_steps','select') n"),false);
 await assert.rejects(step('one'),/Invalid Genesis order/);
 const original=previous;
 await step('reserve');
 const reserved=previous;
 previous=original;
 await assert.rejects(step('publish'),/Stale Genesis transition/);
 previous=reserved;
 await assert.rejects(step('reserve'),/Invalid Genesis order/);
 await step('publish',live,false);
 await assert.rejects(step('one'),/Unresolved Expo write/);
 await db.query('select private.genesis32_finish($1)',[previous]);
 await assert.rejects(db.query('select private.genesis32_finish($1)',[previous]),/Genesis claim lost/);
 await step('one');
 await assert.rejects(step('full'),/Invalid Genesis order/);
 await assert.rejects(step('full',live,true,{directFull:true,health:{transitionAt:Date.now()+1000,percent:10}}),/Invalid direct full predecessor/);
 await step('full',live,true,{directFull:true,health:{transitionAt:Date.now()+1000,percent:1}});
 await assert.rejects(step('ten'),/Invalid Genesis order/);
 assert.equal(await one('select count(*)::int n from public.buklod_point_rules where is_active'),0);
 await assert.rejects(step('activate',{...live,genesisManifestId:live.legacyManifestId}),/Verified Android/);
 await db.exec(compatibility);
 await step('activate');
 assert.equal(await one('select count(*)::int n from public.buklod_point_rules where is_active'),4);
 assert.equal(await one('select count(*)::int n from cron.job where active'),5);
 await step('cutoff');
 assert.equal(await one("select count(*)::int n from private.buklod_package_runtime_policy_v1 where enabled"),1);
 await step('web');
 await step('contain');
 assert.equal(await one("select count(*)::int n from private.buklod_package_runtime_policy_v1 where enabled"),0);
 assert.equal(await one('select count(*)::int n from cron.job where active'),0);
 assert.equal(await one('select enabled n from private.buklod_mentoring_finance_operator_cutover_v1'),false);
 assert.equal(await one("select phase n from private.buklod_genesis_cutover_receipt_v1"),'enabled');
 await assert.rejects(step('restore'),/Invalid Genesis order/);
 await step('recover');
 await assert.rejects(step('restore',{clientBaselineRestored:false}),/Client baseline/);
 await step('restore',{clientBaselineRestored:true});
 assert.equal(await one("select phase n from private.buklod_genesis_cutover_receipt_v1"),'rolled_back');
 await db.exec(compatibility);
 console.log('PASS disposable compatibility, activation atomicity, containment, restoration');
} catch(e) {console.error(e.message,e.where,e.position);process.exitCode=1;} finally {await db.close();}
