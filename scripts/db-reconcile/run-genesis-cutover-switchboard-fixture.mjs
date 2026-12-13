import {compileFunction} from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';
import {driveAbaka} from '../run-abaka-secure-draft-schedule.mjs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {PGlite}=await import(pathToFileURL(process.env.PGLITE_ENTRY));
const db=new PGlite();
const read=p=>readFile(new URL('./'+p,import.meta.url),'utf8');
const rows=(q,p)=>db.query(q,p).then(x=>x.rows);
const receipt={
 releaseSha:'a'.repeat(40),artifactSourceSha:'b'.repeat(40),bundleSha256:'c'.repeat(64),
 runtime:'2.0.6-genesis-production-rc',legacyManifestId:'aaaaaaaa-1111-1111-1111-111111111111',
 legacyCutoffDisabled:true,proofs:Object.fromEntries(['Wall','SALIKSIK','Academy','AcademyQRStandby','Mentoring','ABAKA','Journal','Utos','Reporting','Notifications','MentoringFinance','MentoringExtendedReversal','AdMob','InstantNavigation','CommunityCoordinator','Rollback'].map(n=>[n,'fixture-only:'+n]))
};
const live={runtime:receipt.runtime,bundleSha256:receipt.bundleSha256,legacyManifestId:receipt.legacyManifestId,genesisManifestId:'22222222-2222-2222-2222-222222222222'};
const call=(phase,manifest=receipt,observed=null)=>rows('select private.buklod_genesis_switchboard_v1($1,$2,$3) result',[phase,manifest,observed]).then(x=>x[0].result);
const flagNames=['mentoring_entry','mentoring_assessment','mentoring_session_notice','mentoring_photo','mentoring_worker','mentee_reminder','timed_reward','mentoring_dispatch','mentor_accountability','mentoring_share','mentoring_extended_reward','mentoring_finance_operator'];
const wall1='public.get_buklod_public_community_feed_v8_page(uuid,text,integer,integer,timestamptz,uuid)';
const wall2='public.get_buklod_public_community_feed_v8_session(uuid,uuid,boolean,integer,integer)';
const acl=(role,fn)=>rows('select has_function_privilege($1,$2,$3) ok',[role,fn,'execute']).then(x=>x[0].ok);
try {
 await db.exec(`
 create role anon; create role authenticated; create role service_role;
 create schema private; create schema cron; create schema auth; grant usage on schema auth to authenticated;
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 create table cron.job(jobid bigint primary key,jobname text unique,schedule text,command text,active boolean);
 create function cron.alter_job(p_id bigint,active boolean) returns void language sql as $$update cron.job set active=$2 where jobid=$1$$;
 create table public.saliksik_rollout(id boolean primary key,member_enabled boolean);
 insert into public.saliksik_rollout values(true,false);
 create table public.buklod_point_rules(activity_type text primary key,base_points int,is_active boolean);
 insert into public.buklod_point_rules values ('saliksik_discover',10,false),('saliksik_investigate',20,false),('saliksik_master',35,false),('saliksik_series',50,false);
 create function public.get_buklod_public_community_feed_v8_page(uuid,text,integer,integer,timestamptz,uuid) returns boolean language sql as $$select true$$;
 create function public.get_buklod_public_community_feed_v8_session(uuid,uuid,boolean,integer,integer) returns jsonb language sql as $$select '{}'::jsonb$$;
 revoke all on function ${wall1},${wall2} from public,anon,authenticated,service_role;
 create function public.submit_formation_mission_journal_v1(jsonb) returns uuid language plpgsql security definer as $$
 begin if auth.uid() is null then raise exception 'Authentication required';end if;return auth.uid();end $$;
 grant execute on function public.submit_formation_mission_journal_v1(jsonb) to authenticated,service_role;
 insert into cron.job values
 (1,'buklod-abaka-draft-worker-v1','30 21 * * *','select private.buklod_abaka_dispatch_cron_v1()',false),
 (2,'buklod-action-tracker-reminders-v1','30 0 * * *','select private.buklod_action_dispatch_daily_v1()',false),
 (3,'buklod-mentee-reminders-v1','*/15 0-11 * * *','select public.buklod_dispatch_mentee_reminders_v1(25)',false),
 (4,'buklod-mentor-accountability-v1','*/15 * * * *','select public.buklod_reconcile_mentor_accountability_batch_v1(100)',false),
 (5,'buklod-mentor-finalization-v1','2-59/5 * * * *','select public.buklod_finalize_mentoring_batch_v1(25)',false),
 (6,'buklod-mentor-reward-dispatch-v1','4-59/5 * * * *','select public.buklod_dispatch_mentoring_rewards_v1(25)',false),
 (7,'buklod-report-deadline-push-r1','*/15 * * * *','select true',true);
 ${flagNames.map(n=>`create table private.buklod_${n}_cutover_v1(singleton boolean primary key,enabled boolean,activated_at timestamptz);insert into private.buklod_${n}_cutover_v1 values(true,false,'2026-11-20T00:00:00Z');`).join('\n')}
 `);
 await db.exec(`
   create table public.buklod_abc_doctrinal_lessons(lesson_id text primary key, series_key text, published boolean,
     position int, title text, created_at timestamptz);
   create table private.buklod_abc_doctrine_publication_audit(lesson_id text, action text);
   create table public.bible_verses as select b as book_no, c as chapter_no, 1 as verse_no,
     'KJV'::text as translation_code, 'Synthetic reference'::text as verse_text
     from generate_series(1,50) b cross join generate_series(1,24) c;
 `);
 await db.exec(await read('../../supabase/migrations/20261202103000_abaka_endless_draft_worker.sql'));
 await db.exec(await read('genesis_coordinated_cutover_switchboard_candidate.sql'));
 await db.exec(await read('genesis_mission_journal_member_grant_candidate.sql'));
 assert.equal(await acl('anon','public.submit_formation_mission_journal_v1(jsonb)'),false);
 assert.equal(await acl('authenticated','public.submit_formation_mission_journal_v1(jsonb)'),true);
 assert.equal(await acl('authenticated','private.buklod_genesis_switchboard_v1(text,jsonb,jsonb)'),false);
 const fixtureMember='fa000000-0000-0000-0000-000000000323';
 await db.exec('set role authenticated');
 await rows("select set_config('request.jwt.claim.sub',$1,false)",[fixtureMember]);
 assert.deepEqual(await rows("select public.submit_formation_mission_journal_v1('{}') as member"),[{member:fixtureMember}]);
 await db.exec('reset role');
 await assert.rejects(call('prepare', {...receipt,proofs:{Wall:'fixture-only:Wall'}}),/Missing authenticated cutover evidence/);
 await assert.rejects(call('prepare',{...receipt,proofs:{...receipt.proofs,GovernmentUpdates:'fixture-only:retired'}}),/Incomplete exact coordinated release receipt/);
 const obsoleteQrProofs={...receipt.proofs,AcademyQR:'fixture-only:obsolete-live-qr'};delete obsoleteQrProofs.AcademyQRStandby;
 await assert.rejects(call('prepare',{...receipt,proofs:obsoleteQrProofs}),/Incomplete exact coordinated release receipt/);
 for(const name of Object.keys(receipt.proofs)){
  const incomplete={...receipt,proofs:{...receipt.proofs}};delete incomplete.proofs[name];
  await assert.rejects(call('prepare',incomplete),new RegExp('Missing authenticated cutover evidence for '+name));
 }
 await assert.rejects(call('prepare'),/Canonical SALIKSIK/);
 await db.exec('update public.saliksik_rollout set member_enabled=true; update public.buklod_point_rules set is_active=true;');
 assert.equal(await call('prepare'),'prepared');
 assert.equal(await acl('authenticated',wall1),true);
 assert.deepEqual(await rows('select array_agg(jobid order by jobid) as active from cron.job where active'),[{active:[7]}]);
 await assert.rejects(call('enable', receipt,{...live,bundleSha256:'d'.repeat(64)}),/Verified Android delivery/);
 await assert.rejects(call('rollback', receipt,{}),/Client baseline/);
 // Execute the operator's generated enable transaction against this in-memory catalog.
 const composer=fileURLToPath(new URL('./compose-genesis-coordinated-cutover.mjs',import.meta.url));
 const enableSql=execFileSync(process.execPath,[composer,'enable'],{encoding:'utf8'});
 const literal=value=>"'"+JSON.stringify(value).replaceAll("'","''")+"'";
 const enable=observed=>db.exec(enableSql.replace(":'genesis_receipt'",literal(receipt))
   .replace(":'genesis_observed'",literal(observed)));
 await assert.rejects(enable({...live,genesisManifestId:receipt.legacyManifestId.toUpperCase()}),/Verified Android delivery/);
 await db.exec('ROLLBACK');
 assert.deepEqual(await rows('select phase from private.buklod_genesis_cutover_receipt_v1'),[{phase:'prepared'}]);
 assert.deepEqual(await rows('select jobid from cron.job where active'),[{jobid:7}]);
 // A late failing singleton leaves already-touched cron rows unchanged.
 await db.exec('update private.buklod_abaka_auto_cutover_v1 set enabled=true');
 await assert.rejects(call('enable',receipt,live),/Genesis standby flag drift/);
 assert.deepEqual(await rows('select array_agg(jobid order by jobid) as active from cron.job where active'),[{active:[7]}]);
 await db.exec('update private.buklod_abaka_auto_cutover_v1 set enabled=false');
 await enable(live);
 assert.deepEqual(await rows('select phase from private.buklod_genesis_cutover_receipt_v1'),[{phase:'enabled'}]);
 for(const n of ['timed_reward','mentoring_dispatch','mentoring_share','mentoring_extended_reward','mentoring_finance_operator'])assert.equal((await rows('select enabled from private.buklod_'+n+'_cutover_v1'))[0].enabled,true);
 assert.deepEqual(await rows('select array_agg(jobid order by jobid) as active from cron.job where active'),[{active:[2,3,4,5,6,7]}]);
 const claimSql='select public.buklod_abaka_auto_claim_v1() as claim';
 await db.exec('set role service_role');
 const [{claim}]=await rows(claimSql);
 assert.equal(claim.status,'claimed');
 await db.exec('reset role');
 const runsBeforeRollback=await rows('select * from private.buklod_abaka_auto_runs');
 await assert.rejects(call('rollback',receipt,{clientBaselineRestored:true}),/Canonical SALIKSIK/);
 await db.exec('update public.saliksik_rollout set member_enabled=false; update public.buklod_point_rules set is_active=false;');
 assert.equal(await call('rollback',receipt,{clientBaselineRestored:true}),'rolled_back');
 // A queued protected tick reaches the actual Edge handler, with only local ports.
 const edge=await read('../../supabase/functions/buklod-abaka-auto-v1/index.ts');
 const worker=compileFunction(stripTypeScriptTypes(edge.replace(/^import .*;$/gm,'')),
   ['Deno','createClient','fetch','validateDraft']);
 const token='a'.repeat(64);
 const env={ABAKA_AUTO_CRON_SECRET:token,ABAKA_AUTO_PROJECT_REF:'fixture',SUPABASE_URL:'https://fixture.supabase.co',
   SUPABASE_SERVICE_ROLE_KEY:'fixture',GEMINI_API_KEY:'fixture'};
 let handler,claims=0,providerCalls=0;
 worker({env:{get:name=>env[name]},serve:fn=>{handler=fn;}},()=>({rpc:async name=>{
   assert.equal(name,'buklod_abaka_auto_claim_v1');
   claims++;
   const [result]=await rows(claimSql);
   return {data:result.claim,error:null};
 }}),()=>{providerCalls++;throw Error('provider_disabled_in_fixture');},()=>assert.fail('Unexpected draft'));
 await db.exec('set role service_role');
 const tick=await driveAbaka({enabled:'true',token,request:(url,options)=>handler(new Request(url,options))});
 assert.equal(providerCalls,0);
 assert.equal(claims,1);
 assert.deepEqual(tick,{status:'skipped',reason:'disabled'});
 await assert.rejects(rows('select public.buklod_abaka_auto_save_v1($1,$2,$3)',[claim.day,claim.token,{}]),
   /ABAKA draft worker disabled/);
 await db.exec('reset role');
 assert.deepEqual(await rows('select * from private.buklod_abaka_auto_runs'),runsBeforeRollback);
 await db.exec(await read('../../supabase/tests/genesis_release_abaka_coordinated_rollback.sql'));
 assert.equal(await acl('authenticated',wall1),false);
 assert.equal(await acl('authenticated',wall2),false);
 assert.deepEqual(await rows('select array_agg(jobid order by jobid) as active from cron.job where active'),[{active:[7]}]);
 const old=await rows('select enabled,activated_at from private.buklod_mentoring_assessment_cutover_v1');
 for(const n of ['timed_reward','mentoring_dispatch','mentoring_share','mentoring_extended_reward','mentoring_finance_operator'])assert.equal((await rows('select enabled from private.buklod_'+n+'_cutover_v1'))[0].enabled,false);
 assert.equal(old[0].enabled,false);
 assert.equal(old[0].activated_at.toISOString(),'2026-11-20T00:00:00.000Z');
 console.log('GENESIS_SWITCHBOARD_PHASES_FIXTURE_PASS');
} finally {await db.close();}
