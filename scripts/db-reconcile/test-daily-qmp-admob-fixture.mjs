import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
if(!process.env.PGLITE_ENTRY) throw Error('Isolated PostgreSQL runtime required');
const {PGlite}=await import(pathToFileURL(process.env.PGLITE_ENTRY).href);
const db=new PGlite();
const read=p=>readFileSync(p,'utf8');
try {
 await db.exec(`
 CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
 CREATE SCHEMA private; CREATE SCHEMA auth;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $uid$ SELECT nullif(current_setting('fixture.uid',true),'')::uuid $uid$;
 CREATE TABLE private.buklod_pf_daily_weight_cutover_v1(singleton boolean PRIMARY KEY,first_period_key text,enabled boolean);
 INSERT INTO private.buklod_pf_daily_weight_cutover_v1 VALUES(true,null,false);
 CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('fixture.actor',true) $$;
 CREATE TABLE private.buklod_community_qmp_rule_versions(rule_version text PRIMARY KEY);
 CREATE TABLE private.buklod_community_settlement_periods(id uuid PRIMARY KEY,period_key text UNIQUE,status text,starts_at timestamptz,ends_at timestamptz,rule_version text);
 CREATE TABLE public.buklod_points_ledger(id uuid PRIMARY KEY,user_id uuid,direction text,points int,activity_type text,source_key text,source_id uuid,created_at timestamptz,claim_state text);
 CREATE TABLE public.buklod_abc_growth_progress(user_id uuid,lesson_id text,completed_at timestamptz,point_ledger_id uuid UNIQUE,source_key text,PRIMARY KEY(user_id,lesson_id));
 CREATE TABLE private.buklod_bible_v4_attempts(id uuid PRIMARY KEY,user_id uuid,local_date date,difficulty text,state text,points_awarded integer,ledger_id uuid UNIQUE,completed_at timestamptz);
 CREATE TABLE public.daily_bible_submissions(id uuid PRIMARY KEY,user_id uuid,status text,reviewed_at timestamptz);
 CREATE TABLE public.devotional_reward_submissions(id uuid PRIMARY KEY,user_id uuid,status text,reviewed_at timestamptz,completion_id uuid,devotional_id uuid);
 CREATE TABLE public.devotional_completions(id uuid PRIMARY KEY,user_id uuid,devotional_id uuid,completed_at timestamptz);
 CREATE TABLE public.kl_episodes(id uuid PRIMARY KEY,status text,approved_at timestamptz,release_at timestamptz);
 CREATE TABLE public.kl_reading_sessions(user_id uuid,episode_id uuid,completed_at timestamptz,PRIMARY KEY(user_id,episode_id));
 CREATE TABLE public.kl_quiz_attempts(id uuid PRIMARY KEY,user_id uuid,episode_id uuid,verified_at timestamptz);
 CREATE TABLE public.member_lesson_attempts(id uuid PRIMARY KEY,user_id uuid,lesson_id uuid,review_status text,admin_reviewed_at timestamptz,is_active_attempt boolean,reset_at timestamptz,supersedes_attempt_id uuid,repeat_request_id uuid);
 CREATE TABLE private.buklod_community_admob_estimate_snapshots(period_key text PRIMARY KEY,observed_at timestamptz,amount_minor bigint);
 CREATE TABLE private.buklod_admob_daily_preview_v1(report_date date PRIMARY KEY,period_key text,amount_minor bigint,source_reference text,reporting_time_zone text,observed_at timestamptz);
 -- Stub only the legacy monthly writer boundary, not candidate business logic.
 CREATE FUNCTION public.admin_set_buklod_community_admob_estimate_v1(text,numeric,text,text,timestamptz) RETURNS jsonb LANGUAGE plpgsql AS $$
 BEGIN
 IF $3='fixture-fail' THEN RAISE EXCEPTION 'fixture legacy writer failed'; END IF;
 INSERT INTO private.buklod_community_admob_estimate_snapshots VALUES($1,$5,round($2*100)::bigint)
 ON CONFLICT(period_key) DO UPDATE SET observed_at=excluded.observed_at,amount_minor=excluded.amount_minor;
 RETURN '{}'::jsonb; END $$;
 CREATE TABLE public.profiles(id uuid PRIMARY KEY,is_active boolean,user_deactivated_at timestamptz);
 CREATE TABLE private.buklod_community_qmp_events(user_id uuid,created_at timestamptz,total_qmp bigint,settlement_period_id uuid,state text,qualification_state text,source_event_key text,metadata jsonb);
 CREATE TABLE private.buklod_community_qmp_accounts(user_id uuid,settlement_period_id uuid,qualified_qmp bigint);
 CREATE TABLE private.buklod_pf_user_links(user_id uuid,person_id uuid);
 CREATE TABLE private.buklod_pf_persons(person_id uuid,current_user_id uuid,risk_status text);
 CREATE TABLE private.buklod_pf_config(singleton boolean PRIMARY KEY,user_pool_bps integer);
 CREATE FUNCTION private.buklod_is_platform_official_v1(uuid) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT $1='00000000-0000-4000-8000-000000000099'::uuid $$;
 INSERT INTO private.buklod_pf_config VALUES(true,3000);
 `);
 for(const path of ['admob_full_date_batch_candidate.sql','faith_participation_qmp_candidate.sql','faith_qmp_dispatch_candidate.sql','daily_qmp_preview_v1.sql','monthly_daily_weight_reconciliation_v1.sql','member_daily_earnings_candidate.sql'])
  await db.exec(read('supabase/finance-dev/'+path));
 await db.exec(read('supabase/tests/buklod_admob_full_date_batch_v1.sql'));
 await db.exec(read('supabase/tests/buklod_daily_qmp_finance_reconciliation_v1.sql'));
 await db.exec(read('supabase/tests/buklod_daily_earnings_member_acl.sql'));
 const query=async(q,args=[]) => (await db.query(q,args)).rows;
 const [{start,end,key}]=await query("select (date_trunc('month',now() at time zone 'Asia/Manila')-interval '1 month')::date::text start,(date_trunc('month',now() at time zone 'Asia/Manila')::date-1)::text \"end\",to_char(date_trunc('month',now() at time zone 'Asia/Manila')-interval '1 month','YYYY-MM') key");
 const period='00000000-0000-4000-8000-000000000010',u1='00000000-0000-4000-8000-000000000001',u2='00000000-0000-4000-8000-000000000002',official='00000000-0000-4000-8000-000000000099';
 await query("insert into private.buklod_community_settlement_periods(id,period_key,status,starts_at,ends_at) values($1,$2,'OPEN',$3::date::timestamp at time zone 'Asia/Manila',($4::date+1)::timestamp at time zone 'Asia/Manila')",[period,key,start,end]);
 for(const [u,w] of [[u1,1],[u2,3],[official,999]]){
  await query("insert into public.profiles values($1,true,null)",[u]);
  await query("insert into private.buklod_pf_user_links values($1,$1)",[u]);
  await query("insert into private.buklod_pf_persons values($1,$1,'CLEAR')",[u]);
  await query("insert into private.buklod_community_qmp_events(user_id,created_at,total_qmp,settlement_period_id,state,qualification_state) values($1,$2::date::timestamp at time zone 'Asia/Manila',$3,$4,'QUALIFIED','QUALIFIED')",[u,start,w,period]);
  await query("insert into private.buklod_community_qmp_accounts values($1,$2,$3)",[u,period,w]);
 }
 const days=(await query("select to_char(d,'YYYY-MM-DD') as \"reportDate\",case when d::date=$1::date then '10000000' else '0' end as \"earningsMicros\" from generate_series($1::date,$2::date,interval '1 day') d",[start,end]));
 const call=async(payload,offset=0,source='fixture-ok',tz='Asia/Manila')=>(await query("select public.buklod_write_admob_report_batch_v1($1,$2,$3::jsonb,$4,$5,now()-($6::integer*interval '1 second')) as result",[key,end,JSON.stringify(payload),source,tz,offset]))[0].result;
 const rows=async()=>query('select activity_date::text,person_id,estimated_share_centavos::text,status from private.buklod_pf_daily_qmp_preview_v1($1) order by activity_date,person_id',[key]);
 const count=async()=>Number((await query('select count(*) n from private.buklod_admob_daily_report_batches_v1'))[0].n);
 await db.exec("set fixture.actor='authenticated'");
 await assert.rejects(call(days,100),/Trusted AdMob scheduler/);
 await db.exec("set fixture.actor='service_role'");
 await assert.rejects(call(days,100,'fixture-ok','UTC'),/Invalid report identity/);
 // Fixed timestamp per transaction guarantees meaningful replay and conflict tests.
 await db.exec('BEGIN');
 assert.equal((await call(days,100)).status,'PRELIMINARY_ONLY');
 assert.equal((await call(days,100)).idempotent_replay,true);
 const corrected=days.map((d,i)=>i===0?{...d,earningsMicros:'20000000'}:d);
 // SQL error aborts a transaction; savepoints isolate deliberate rejection.
 await db.exec('SAVEPOINT conflict');
 await assert.rejects(call(corrected,100),/Conflicting report replay/);
 await db.exec('ROLLBACK TO SAVEPOINT conflict');
 assert.equal(await count(),1);
 assert.equal((await call(days,110)).status,'OLDER_REPORT_IGNORED');
 let first=(await rows()).filter(r=>r.activity_date===start);
 assert.deepEqual(first.map(r=>Number(r.estimated_share_centavos)),[75,225]);
 assert.equal(first.length,2);
 const missing=days.map((d,i)=>i===0?{...d,earningsMicros:null}:d);
 assert.equal((await call(missing,90)).missing_days,1);
 first=(await rows()).filter(r=>r.activity_date===start);
 assert.ok(first.every(r=>r.status==='MISSING_OR_INVALID_REPORT'&&r.estimated_share_centavos===null));
 assert.equal(Number((await query('select amount_minor from private.buklod_community_admob_estimate_snapshots'))[0].amount_minor),1000);
 await db.exec('SAVEPOINT failed_writer');
 await assert.rejects(call(corrected,80,'fixture-fail'),/fixture legacy writer failed/);
 await db.exec('ROLLBACK TO SAVEPOINT failed_writer');
 assert.equal(await count(),2);
 assert.equal((await call(corrected,70)).missing_days,0);
 first=(await rows()).filter(r=>r.activity_date===start);
 assert.deepEqual(first.map(r=>Number(r.estimated_share_centavos)),[150,450]);
 assert.equal(await count(),3);
 await db.exec("set fixture.actor='authenticated'");
 await query("select set_config('fixture.uid',$1,false)",[u1]);
 const member=async()=>(await query('select public.get_my_buklod_daily_earnings_v1($1) as result',[key]))[0].result;
 assert.equal((await member()).status,'NOT_ACTIVE');
 await query('update private.buklod_pf_daily_weight_cutover_v1 set enabled=true,first_period_key=$1',[key]);
 let self=await member();
 assert.equal(self.status,'PRELIMINARY');
 assert.equal(self.estimated_total_minor,150);
 assert.equal(self.days[0].estimated_minor,150);
 assert.deepEqual(Object.keys(self).sort(),['days','estimated_total_minor','period_key','status','withdrawable']);
 assert.deepEqual(Object.keys(self.days[0]).sort(),['date','estimated_minor','status']);
 await query("select set_config('fixture.uid',$1,false)",[u2]);
 self=await member(); assert.equal(self.estimated_total_minor,450);
 await query("select set_config('fixture.uid',$1,false)",[official]);
 assert.equal((await member()).status,'UNAVAILABLE');
 await db.exec("set fixture.actor='service_role'");
 const allocation=await query("select person_id,final_centavos from private.buklod_pf_closed_month_daily_reconciliation_preview_v1($1,1000) order by person_id nulls last",[key]);
 assert.deepEqual(allocation.map(r=>Number(r.final_centavos)),[250,750,0]);
 // Invalidated or missing authoritative evidence must make the month unavailable,
 // including member estimates, rather than quietly settling with unsafe weights.
 await qmpEvidenceHold();
 await db.exec('SAVEPOINT dispatch_hold');
 await query('insert into private.buklod_faith_qmp_dispatch_queue_v1(bp_id,activity_date) values($1,$2)',[u1,start]);
 assert.ok((await rows()).every(r=>r.status==='SOURCE_DISPATCH_REVIEW_REQUIRED'&&r.estimated_share_centavos===null));
 await db.exec('SAVEPOINT blocked_dispatch_settlement');
 await assert.rejects(query('select * from private.buklod_pf_closed_month_daily_reconciliation_preview_v1($1,1000)',[key]),/Incomplete or unreconciled daily evidence/);
 await db.exec('ROLLBACK TO SAVEPOINT blocked_dispatch_settlement');
 await db.exec('ROLLBACK TO SAVEPOINT dispatch_hold');
 async function qmpEvidenceHold(){
  await db.exec('SAVEPOINT source_hold');
  await query("update private.buklod_community_qmp_events set source_event_key='fixture-orphan',metadata=jsonb_build_object('adapter','faith-v1','bp_ledger_id','not-a-uuid') where user_id=$1",[u1]);
  assert.ok((await rows()).every(r=>r.status==='SOURCE_EVIDENCE_REVIEW_REQUIRED'&&r.estimated_share_centavos===null));
  await db.exec('SAVEPOINT blocked_settlement');
  await assert.rejects(query("select * from private.buklod_pf_closed_month_daily_reconciliation_preview_v1($1,1000)",[key]),/Incomplete or unreconciled daily evidence/);
  await db.exec('ROLLBACK TO SAVEPOINT blocked_settlement');
  await db.exec('ROLLBACK TO SAVEPOINT source_hold');
 }

 await db.exec('SAVEPOINT immutable_history');
 await assert.rejects(db.exec("update private.buklod_admob_daily_report_batches_v1 set source_reference='tampered'"),/immutable/);
 await db.exec('ROLLBACK TO SAVEPOINT immutable_history');
 await query("update private.buklod_community_settlement_periods set status='FINALIZED' where id=$1",[period]);
 await db.exec('SAVEPOINT closed_month');
 await assert.rejects(call(days,60),/Open QMP period required/);
 await db.exec('ROLLBACK TO SAVEPOINT closed_month');
 await db.exec('ROLLBACK');
 console.log('PASS: isolated report validation, trusted-role boundary, replay, stale response, missing day, immutable history, atomic rollback, cross-user allocation, official exclusion and finalized-period protection');
}finally{await db.close()}
