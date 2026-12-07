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
 CREATE TABLE private.buklod_community_qmp_rule_versions(rule_version text PRIMARY KEY);
 CREATE TABLE private.buklod_community_settlement_periods(id uuid PRIMARY KEY,period_key text UNIQUE,status text,rule_version text);
 CREATE TABLE private.buklod_pf_daily_weight_cutover_v1(singleton boolean PRIMARY KEY,first_period_key text,enabled boolean);
 CREATE TABLE public.profiles(id uuid PRIMARY KEY,is_active boolean,user_deactivated_at timestamptz);
 CREATE TABLE private.buklod_pf_persons(person_id uuid PRIMARY KEY,current_user_id uuid,risk_status text);
 CREATE TABLE private.buklod_pf_user_links(user_id uuid,person_id uuid);
 CREATE TABLE public.buklod_points_ledger(id uuid PRIMARY KEY,user_id uuid,direction text,points int,activity_type text,source_key text,source_id uuid,created_at timestamptz,claim_state text);
 CREATE TABLE public.daily_bible_submissions(id uuid PRIMARY KEY,user_id uuid,status text,reviewed_at timestamptz);
 CREATE TABLE public.devotional_reward_submissions(id uuid PRIMARY KEY,user_id uuid,status text,reviewed_at timestamptz,completion_id uuid,devotional_id uuid);
 CREATE TABLE public.devotional_completions(id uuid PRIMARY KEY,user_id uuid,devotional_id uuid,completed_at timestamptz);
 CREATE TABLE private.buklod_community_qmp_events(id uuid PRIMARY KEY,user_id uuid,source_event_key text UNIQUE,settlement_period_id uuid,state text,metadata jsonb,total_qmp bigint);
 CREATE FUNCTION private.buklod_is_platform_official_v1(uuid) RETURNS boolean LANGUAGE sql IMMUTABLE AS $official$ SELECT $1='00000000-0000-4000-8000-000000000099'::uuid $official$;
 -- Boundary stub: existing canonical recorder has its own tests. Verify caller parameters and deduplication, not the canonical ledger implementation here.
 CREATE FUNCTION private.buklod_community_qmp_record_event_v1(uuid,uuid,text,text,bigint,bigint,text,text,text,jsonb)
 RETURNS uuid LANGUAGE plpgsql AS $recorder$
 DECLARE v_id uuid:=gen_random_uuid();
 BEGIN
 INSERT INTO private.buklod_community_qmp_events VALUES(v_id,$1,$3,(SELECT id FROM private.buklod_community_settlement_periods WHERE status='OPEN'),$7,$10,$5+$6);
 RETURN v_id;
 END $recorder$;
 INSERT INTO private.buklod_community_qmp_rule_versions VALUES('fixture');
 INSERT INTO private.buklod_community_settlement_periods VALUES('00000000-0000-4000-8000-000000000010',to_char(now() at time zone 'Asia/Manila','YYYY-MM'),'OPEN','fixture');
 INSERT INTO private.buklod_pf_daily_weight_cutover_v1 VALUES(true,null,false);
 `);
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
 await db.exec("insert into private.buklod_faith_qmp_policy_v1 values('fixture','daily_bible',7,true),('fixture','devotional',11,true)");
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
 const ledger=await q('select total_qmp from private.buklod_community_qmp_events order by total_qmp');
 assert.deepEqual(ledger.map(x=>Number(x.total_qmp)),[7,11]);
 const holds=async()=>Number((await q("select private.buklod_faith_qmp_evidence_holds_v1(to_char(now() at time zone 'Asia/Manila','YYYY-MM')) n"))[0].n);
 assert.equal(await holds(),0);
 await q("update public.daily_bible_submissions set status='rejected' where id=$1",[id(20)]);
 assert.equal(await holds(),1);
 await q("update public.buklod_points_ledger set claim_state='voided' where id=$1",[id(132)]);
 assert.equal(await holds(),2);
 assert.equal((await q('select count(*) n from private.buklod_community_qmp_events'))[0].n,2);
 console.log('PASS: standby policy, verified reading and word receipt, ownership, identity, duplicate, old date and invalidation detection (canonical recorder stub)');
}finally{await db.close()}
