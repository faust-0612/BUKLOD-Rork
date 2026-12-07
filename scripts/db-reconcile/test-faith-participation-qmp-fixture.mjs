import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
if(!process.env.PGLITE_ENTRY) throw Error('Isolated PostgreSQL runtime required');
const {PGlite}=await import(pathToFileURL(process.env.PGLITE_ENTRY).href);
const db=new PGlite();
const read=p=>readFileSync(p,'utf8');
try{
 await db.exec(`
 CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
 CREATE SCHEMA private;
 CREATE TABLE private.buklod_community_qmp_rule_versions(rule_version text PRIMARY KEY,config jsonb);
 CREATE TABLE private.buklod_community_settlement_periods(id uuid PRIMARY KEY,period_key text UNIQUE,status text,rule_version text);
 CREATE TABLE private.buklod_pf_daily_weight_cutover_v1(singleton boolean PRIMARY KEY,first_period_key text,enabled boolean);
 CREATE TABLE public.profiles(id uuid PRIMARY KEY,is_active boolean,user_deactivated_at timestamptz);
 CREATE TABLE private.buklod_pf_persons(person_id uuid PRIMARY KEY,current_user_id uuid,risk_status text);
 CREATE TABLE private.buklod_pf_user_links(user_id uuid,person_id uuid);
 CREATE TABLE public.buklod_points_ledger(id uuid PRIMARY KEY,user_id uuid,direction text,points int,activity_type text,source_key text,source_id uuid,created_at timestamptz,claim_state text);
 CREATE TABLE public.daily_bible_submissions(id uuid PRIMARY KEY,user_id uuid,status text,reviewed_at timestamptz);
 CREATE TABLE public.devotional_reward_submissions(id uuid PRIMARY KEY,user_id uuid,status text,reviewed_at timestamptz,completion_id uuid,devotional_id uuid);
 CREATE TABLE public.devotional_completions(id uuid PRIMARY KEY,user_id uuid,devotional_id uuid,completed_at timestamptz);
 CREATE TABLE public.kl_episodes(id uuid PRIMARY KEY,status text,approved_at timestamptz,release_at timestamptz);
 CREATE TABLE public.kl_reading_sessions(user_id uuid,episode_id uuid,completed_at timestamptz,PRIMARY KEY(user_id,episode_id));
 CREATE TABLE public.kl_quiz_attempts(id uuid PRIMARY KEY,user_id uuid,episode_id uuid,verified_at timestamptz);
 CREATE TABLE public.member_lesson_attempts(id uuid PRIMARY KEY,user_id uuid,lesson_id uuid,review_status text,admin_reviewed_at timestamptz,is_active_attempt boolean,reset_at timestamptz,supersedes_attempt_id uuid,repeat_request_id uuid);
 CREATE TABLE private.buklod_community_qmp_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,content_id uuid,source_event_key text UNIQUE,contribution_type text,base_qmp bigint,bonus_qmp bigint,total_qmp bigint,settlement_period_id uuid,rule_version text,state text,qualification_state text,reason_code text,metadata jsonb,created_at timestamptz DEFAULT now());
 CREATE TABLE private.buklod_community_qmp_accounts(user_id uuid,settlement_period_id uuid,qualified_qmp bigint,held_qmp bigint,reversed_qmp bigint,updated_at timestamptz,PRIMARY KEY(user_id,settlement_period_id));
 CREATE FUNCTION private.buklod_is_platform_official_v1(uuid) RETURNS boolean LANGUAGE sql IMMUTABLE AS $official$ SELECT $1='00000000-0000-4000-8000-000000000099'::uuid $official$;
 -- Only period creation is stubbed; the real canonical recorder is loaded below.
 CREATE FUNCTION private.buklod_community_qmp_ensure_period_v1() RETURNS private.buklod_community_settlement_periods
 LANGUAGE sql STABLE AS $period$ SELECT * FROM private.buklod_community_settlement_periods WHERE status='OPEN' LIMIT 1 $period$;
 INSERT INTO private.buklod_community_qmp_rule_versions VALUES('fixture','{"activation":{"event_recording_enabled":true}}');
 INSERT INTO private.buklod_community_settlement_periods VALUES('00000000-0000-4000-8000-000000000010',to_char(now() at time zone 'Asia/Manila','YYYY-MM'),'OPEN','fixture');
 INSERT INTO private.buklod_pf_daily_weight_cutover_v1 VALUES(true,null,false);
 `);
 const migration=read('supabase/migrations/20261111082405_buklod_qmp_automatic_qualification_v2.sql');
 const start=migration.indexOf('CREATE OR REPLACE FUNCTION private.buklod_community_qmp_record_event_v1(');
 const end=migration.indexOf('$function$;',start);
 assert.ok(start>=0&&end>start,'canonical recorder definition missing');
 await db.exec(migration.slice(start,end+'$function$;'.length));
 await db.exec(read('supabase/finance-dev/faith_participation_qmp_candidate.sql'));
 await db.exec(read('supabase/tests/buklod_faith_participation_qmp_v1.sql'));
 const q=async(sql,args=[]) => (await db.query(sql,args)).rows;
 const u='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002',official='00000000-0000-4000-8000-000000000099';
 const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
 for(const actor of [u,other,official]){
  await q('insert into public.profiles values($1,true,null)',[actor]);
  await q("insert into private.buklod_pf_persons values($1,$1,'CLEAR')",[actor]);
  await q('insert into private.buklod_pf_user_links values($1,$1)',[actor]);
 }
 const reading=async(n,actor,status='approved',owner=actor,claim='pending')=>{
   await q("insert into public.daily_bible_submissions values($1,$2,$3,now()-interval '1 second')",[id(n),owner,status]);
   await q("insert into public.buklod_points_ledger values($1,$2,'credit',5,'daily_bible',$3,$4,now(),$5)",[id(n+100),actor,'reading:'+n,id(n),claim]);
   return id(n+100);
 };
 const award=async(i)=>(await q('select private.buklod_credit_faith_participation_qmp_v1($1) result',[i]))[0].result;
 const valid=await reading(20,u);
 assert.equal(await award(valid),'NOT_ACTIVE');
 await db.exec("update private.buklod_pf_daily_weight_cutover_v1 set enabled=true,first_period_key=to_char(now() at time zone 'Asia/Manila','YYYY-MM')");
 assert.equal(await award(valid),'POLICY_NOT_ACTIVE');
 // Arbitrary fixture-only weights; not production policy or a BP conversion.
 await db.exec("insert into private.buklod_faith_qmp_policy_v1 values('fixture','daily_bible',7,true),('fixture','devotional',11,true),('fixture','kl_episode_completion',13,true),('fixture','learning_progress_verification',17,true)");
 assert.equal(await award(valid),'RECORDED:QUALIFIED');
 assert.equal(await award(valid),'ALREADY_RECORDED:QUALIFIED');
 assert.equal(await award(await reading(21,u,'rejected')),'SOURCE_NOT_VERIFIED');
 assert.equal(await award(await reading(22,u,'approved',other)),'SOURCE_NOT_VERIFIED');
 assert.equal(await award(await reading(23,official)),'INELIGIBLE_IDENTITY');
 assert.equal(await award(await reading(24,u,'approved',u,'voided')),'INVALID_BP_RECEIPT');
 const old=await reading(25,u);
 await q("update public.buklod_points_ledger set created_at=now()-interval '2 days' where id=$1",[old]);
 assert.equal(await award(old),'CORRECTION_REQUIRED');
 await q("insert into public.devotional_completions values($1,$2,$3,now())",[id(30),u,id(31)]);
 await q("insert into public.devotional_reward_submissions values($1,$2,'approved',now()-interval '1 second',$3,$4)",[id(32),u,id(30),id(31)]);
 await q("insert into public.buklod_points_ledger values($1,$2,'credit',5,'devotional','word:fixture',$3,now(),'claimed')",[id(132),u,id(32)]);
 assert.equal(await award(id(132)),'RECORDED:QUALIFIED');
 const episode=id(40);
 await q("insert into public.kl_episodes values($1,'approved',now()-interval '2 days',now()-interval '1 day')",[episode]);
 const kl=async(n,actor,verified=true,validKey=true)=>{
   await q("insert into public.kl_reading_sessions values($1,$2,now()-interval '1 second')",[actor,episode]);
   if(verified)await q("insert into public.kl_quiz_attempts values($1,$2,$3,now()-interval '2 seconds')",[id(n),actor,episode]);
   await q("insert into public.buklod_points_ledger values($1,$2,'credit',5,'kl_episode_completion',$3,$4,now(),'claimed')",[id(n+100),actor,validKey?'kl:episode:'+actor+':'+episode:'forged-kl-key',episode]);
   return id(n+100);
 };
 const kl1=await kl(41,u);
 assert.equal(await award(kl1),'RECORDED:QUALIFIED');
 assert.equal(await award(kl1),'ALREADY_RECORDED:QUALIFIED');
 const kl2=await kl(42,other,false);
 assert.equal(await award(kl2),'SOURCE_NOT_VERIFIED');
 await q("insert into public.kl_quiz_attempts values($1,$2,$3,now()-interval '2 seconds')",[id(43),other,episode]);
 assert.equal(await award(kl2),'RECORDED:QUALIFIED');
 const learning=async(n,actor,owner=actor,repeat=false)=>{
  await q("insert into public.member_lesson_attempts values($1,$2,$3,'approved',now()-interval '1 second',true,null,$4,null)",[id(n),owner,id(n+200),repeat?id(999):null]);
  await q("insert into public.buklod_points_ledger values($1,$2,'credit',5,'learning_progress_verification',$3,$4,now(),'claimed')",[id(n+100),actor,'verification:learning:learner:'+actor+':'+id(n+200),id(n)]);
  return id(n+100);
 };
 const lesson=await learning(50,u);
 assert.equal(await award(lesson),'RECORDED:QUALIFIED');
 assert.equal(await award(lesson),'ALREADY_RECORDED:QUALIFIED');
 assert.equal(await award(await learning(51,u,other)),'SOURCE_NOT_VERIFIED');
 assert.equal(await award(await learning(52,u,u,true)),'SOURCE_NOT_VERIFIED');
 const approver=await learning(53,other,u);
 await q("update public.buklod_points_ledger set source_key=$1 where id=$2",['verification:learning:approver:'+other+':'+id(253),approver]);
 assert.equal(await award(approver),'SOURCE_NOT_VERIFIED');
 const ledger=await q('select total_qmp from private.buklod_community_qmp_events order by total_qmp');
 assert.deepEqual(ledger.map(x=>Number(x.total_qmp)),[7,11,13,13,17]);
 assert.equal(Number((await q('select qualified_qmp from private.buklod_community_qmp_accounts where user_id=$1',[u]))[0].qualified_qmp),48);
 // Canonical recorder must reject a velocity-limited award without adding to the account.
 await db.exec("update private.buklod_community_qmp_rule_versions set config=config || '{\"caps\":{\"hourly_velocity_hold\":1}}'::jsonb");
 assert.equal(await award(await reading(26,u)),'RECORDED:DISQUALIFIED');
 assert.equal(Number((await q('select qualified_qmp from private.buklod_community_qmp_accounts where user_id=$1',[u]))[0].qualified_qmp),48);
 const holds=async()=>Number((await q("select private.buklod_faith_qmp_evidence_holds_v1(to_char(now() at time zone 'Asia/Manila','YYYY-MM')) n"))[0].n);
 assert.equal(await holds(),0);
 await q("update public.daily_bible_submissions set status='rejected' where id=$1",[id(20)]);
 assert.equal(await holds(),1);
 await q("update public.buklod_points_ledger set claim_state='voided' where id=$1",[id(132)]);
 assert.equal(await holds(),2);
 await q('delete from public.kl_quiz_attempts where user_id=$1 and episode_id=$2',[other,episode]);
 assert.equal(await holds(),3);
 await q('update public.member_lesson_attempts set is_active_attempt=false,reset_at=now() where id=$1',[id(50)]);
 assert.equal(await holds(),4);
 assert.equal(Number((await q('select count(*) n from private.buklod_community_qmp_events'))[0].n),6);
 console.log('PASS: standby policy, verified reading and word receipt, ownership, identity, duplicate, old date and invalidation detection (actual canonical recorder and account ledger)');
}finally{await db.close()}
