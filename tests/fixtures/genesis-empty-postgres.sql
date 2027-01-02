-- Disposable EMPTY PostgreSQL database only. Run with psql -X -v ON_ERROR_STOP=1 -f.
-- No external connection is needed. Fixture roles, tables and legacy callbacks
-- are test doubles. This never inspects or updates a member's real records.
\set ON_ERROR_STOP on
do $$begin
 if to_regnamespace('auth') is not null or to_regnamespace('private') is not null
    or exists(select 1 from pg_roles where rolname in ('anon','authenticated','service_role'))
 then raise exception 'Only run this on a new empty test database'; end if;
end$$;
create role anon; create role authenticated; create role service_role; create schema auth; create schema private; create schema storage; grant usage on schema public,private,auth to authenticated; create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;

create table profiles (id uuid primary key,is_active boolean default true,church_id uuid);
create table community_posts(id uuid primary key default gen_random_uuid(),user_id uuid,scope_id uuid,created_at timestamptz default now(),deleted_at timestamptz,is_hidden boolean default false,body text);
create table comments(id uuid primary key default gen_random_uuid(),user_id uuid,post_id uuid,parent_id uuid,body text,is_hidden boolean default false,deleted_at timestamptz);
create table reactions(post_id uuid,user_id uuid,reaction text,created_at timestamptz default now(),primary key(post_id,user_id));
create table comment_reactions(comment_id uuid,user_id uuid,reaction text,primary key(comment_id,user_id));
create table buklod_community_post_meta(post_id uuid primary key,kind text,poll_options jsonb,moderation_state text);
create table feature_flags(feature_key text,scope text,enabled boolean);
create table storage.objects (bucket_id text,name text,metadata jsonb,owner_id text default auth.uid()::text);
create table votes (post_id uuid,user_id uuid,choice smallint,primary key(post_id,user_id));
create table events(verb text);
alter table community_posts enable row level security;
alter table comments enable row level security;
create function can_view_community_post_v2(uuid) returns boolean language sql set search_path=public as $$select exists(select from community_posts where id=$1 and not is_hidden and deleted_at is null and (scope_id is null or user_id=auth.uid()))$$;
create function buklod_scope_social_can_access(uuid) returns boolean language sql set search_path=public as $$select $1='cccccccc-cccc-4ccc-8ccc-cccccccccccc'::uuid$$;
create function buklod_scope_wall_has_post_v1(uuid,uuid) returns boolean language sql set search_path=public as $$select exists(select from community_posts where id=$2 and scope_id=$1)$$;
create function buklod_community_hard_block_v1(text) returns boolean language sql set search_path=public as $$ select $1='forbidden' $$;
create function notify_buklod_community_mentions_v1(uuid,uuid[],text) returns integer language sql set search_path=public as $$select 1$$;
create function create_buklod_community_post_v3(text,uuid,text,text,text,text,bigint,uuid[],numeric,boolean) returns uuid language sql set search_path=public as $$insert into events values ('post');insert into community_posts(user_id,body) values(auth.uid(),$4) returning id$$;
create function buklod_scope_social_create_post_v1(uuid,text,text,text,text,bigint,numeric,boolean) returns uuid language sql set search_path=public as $$insert into community_posts(user_id,scope_id,body) values(auth.uid(),$1,$2) returning id$$;
create function set_buklod_post_media_v7(uuid,jsonb) returns integer language sql set search_path=public as $$select jsonb_array_length($2)$$;
create function add_buklod_post_comment_v4(uuid,text,uuid) returns uuid language sql set search_path=public as $$insert into events values ('comment');insert into comments(user_id,post_id,body,parent_id) values(auth.uid(),$1,$2,$3) returning id$$;
create function buklod_scope_social_add_comment_v1(uuid,uuid,text,uuid) returns uuid language sql set search_path=public as $$select add_buklod_post_comment_v4($2,$3,$4)$$;
create function set_buklod_post_reaction_v3(uuid,text) returns text language plpgsql set search_path=public as $$
declare prior text; begin
insert into events values ('reaction');
delete from reactions where post_id=$1 and user_id=auth.uid() returning reaction into prior;
if prior=$2 then return null;end if;
insert into reactions(post_id,user_id,reaction) values($1,auth.uid(),$2);return $2;end $$;
create function set_buklod_comment_reaction_v1(uuid,text) returns text language plpgsql set search_path=public as $$
declare prior text; begin
delete from comment_reactions where comment_id=$1 and user_id=auth.uid() returning reaction into prior;
if prior=$2 then return null;end if;
insert into comment_reactions(comment_id,user_id,reaction) values($1,auth.uid(),$2);return $2;end $$;
create function buklod_scope_social_set_reaction_v1(uuid,uuid,text) returns text language sql set search_path=public as $$select set_buklod_post_reaction_v3($2,$3)$$;
create function get_buklod_community_poll_v1(uuid) returns jsonb language sql set search_path=public as $$
select jsonb_build_object('post_id',post_id,'options',poll_options,'my_vote',(select choice from votes where post_id=$1 and user_id=auth.uid()),'counts','[0,0]'::jsonb) from buklod_community_post_meta where post_id=$1$$;
create function vote_buklod_community_poll_v1(uuid,smallint) returns jsonb language sql set search_path=public as $$
insert into events values ('vote'); insert into votes values($1,auth.uid(),$2) on conflict(post_id,user_id) do update set choice=excluded.choice;select get_buklod_community_poll_v1($1)$$;

alter table profiles add column is_verified boolean default true, add column user_deactivated_at timestamptz;
create table auth.users(id uuid primary key,created_at timestamptz);
create table private.buklod_pf_persons(person_id uuid primary key,current_user_id uuid,first_seen_at timestamptz,recreation_count int default 0,risk_status text default 'CLEAR');
create table private.buklod_pf_identity_signals(person_id uuid,confidence text,signal_type text);
create table private.buklod_pf_referrals(referral_id uuid primary key,referrer_person_id uuid,referred_person_id uuid unique,
 status text,relationship_locked_at timestamptz,created_at timestamptz,reward_withdrawable_at timestamptz,pending_reward_at timestamptz default now(),one_time_reward_centavos bigint not null default 500);
create table private.buklod_pf_cash_ledger(referral_id uuid,entry_type text);
create table buklod_referrals(referrer_id uuid,referred_id uuid unique,status text,created_at timestamptz);
create table buklod_points_ledger(id uuid default gen_random_uuid(),user_id uuid,direction text default 'credit',points int default 1,
 activity_type text default 'formation_lesson',source_id uuid,source_key text,created_at timestamptz,claim_state text default 'claimed');
create table buklod_education_enrollments(classroom_id uuid, student_user_id uuid,status text);
create table buklod_education_classroom_assignments(id uuid,classroom_id uuid,updated_at timestamptz,status text,
 submission_types text[],available_from timestamptz,due_at timestamptz,closes_at timestamptz,release_rule jsonb);
create table buklod_education_classroom_submissions(id uuid primary key,classroom_id uuid,assignment_id uuid,student_user_id uuid,
 attempt_no int,text_response text,link_url text,status text,submitted_at timestamptz,unique(assignment_id,student_user_id,attempt_no));
create table buklod_education_classroom_engagement_events(classroom_id uuid,user_id uuid,event_type text,source_type text,source_id uuid);
create function buklod_classroom_context_v1(uuid) returns jsonb language sql set search_path=public as $$
 select jsonb_build_object('id',$1,'role',current_setting('test.role',true),'is_student',true) $$;
create table private.buklod_mentoring_entry_cutover_v1(singleton boolean,enabled boolean);
create table private.buklod_mentor_timed_sessions_v1(id uuid primary key default gen_random_uuid(),mentor_id uuid,scope_id uuid,
 lesson_kind text,lesson_id uuid,lesson_version text,request_id uuid,venue text,summary text,state text check(state in ('active','ended_pending_evidence','cancelled')),
 evidence_path text unique,evidence_submitted_at timestamptz,mentor_checkpoint_at timestamptz,started_at timestamptz default now(),
 ended_at timestamptz,unique(mentor_id,request_id));
create table private.buklod_mentor_timed_attendees_v1(session_id uuid,checked_in_at timestamptz,checkpoint_at timestamptz,attendance_confirmed_at timestamptz);
create function buklod_user_is_active_scope_member(uuid,uuid) returns boolean language sql set search_path=public as $$select true$$;
create function has_capability(uuid,text) returns boolean language sql set search_path=public as $$select true$$;
create function private.buklod_timed_lock_users_v1(uuid[]) returns void language sql set search_path=public as $$select$$;
create function private.buklod_timed_next_start_v1(uuid) returns timestamptz language sql set search_path=public as $$select null::timestamptz$$;
create function private.buklod_timed_lesson_version_v1(text,uuid) returns text language sql set search_path=public as $$select 'v1'::text$$;
create function buklod_my_timed_mentoring_context_v2(uuid) returns jsonb language sql set search_path=public as $$select current_setting('test.mentor',true)::jsonb$$;
create function buklod_my_mentoring_assessment_access_v1(uuid,text,uuid) returns jsonb language sql set search_path=public as $$select current_setting('test.decision',true)::jsonb$$;
-- Reproduce the legacy PL/pgSQL ambiguity without any remote validator.
create table public.test_attempts(user_id uuid,question_id text,answer_hash text);
create function public._buklod_ai_answer_hash_v1(text) returns text language sql immutable as $$ select md5(trim($1)) $$;
create function public.assert_buklod_response_validated_v1(p_question_id text,p_response text)
returns void language plpgsql security definer set search_path='' as $$
declare answer_hash text:=public._buklod_ai_answer_hash_v1(p_response);
begin
 if not exists(select from public.test_attempts a where a.user_id=auth.uid() and a.question_id=p_question_id
   and a.answer_hash=answer_hash) then raise insufficient_privilege; end if;
end $$;
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated;
grant insert on storage.objects to authenticated;
\ir ../../supabase/pending/community_wall_replay_1384.sql
\ir ../../supabase/pending/classroom_activity_offline_1381.sql
\ir ../../supabase/pending/mentoring_offline_1381.sql
\ir ../../supabase/pending/qualified_referral_guard_5.sql
\ir ../../supabase/tests/genesis_offline_referral_rpc_security.sql

begin;
select set_config('test.uid','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
insert into profiles(id) values(auth.uid()),('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
insert into public.test_attempts values(auth.uid(),'formation:fixture',public._buklod_ai_answer_hash_v1('fixture answer'));
do $$begin
 perform public.assert_buklod_response_validated_v1('formation:fixture','fixture answer');
 begin
  perform public.assert_buklod_response_validated_v1('formation:fixture','changed answer');
  raise exception 'unchecked answer accepted';
 exception when insufficient_privilege then null; end;
end $$;
insert into feature_flags values('wall_photo_capacity_available','system',true);
set local role authenticated;
do $$
declare
 me uuid:=auth.uid(); operation uuid:=gen_random_uuid(); owner2 uuid:=gen_random_uuid();
 msg jsonb:='{"kind":"post","category":"discussion","body":"A test","audience":"public"}';
 receipt jsonb; post uuid; reply jsonb;
begin
 receipt:=buklod_wall_apply_1384(me,operation,msg);
 post:=(receipt->>'id')::uuid;
 assert receipt->>'ack'='true' and receipt->>'duplicate'='false';
 assert buklod_wall_apply_1384(me,operation,msg)->>'duplicate'='true';
 begin perform buklod_wall_apply_1384(me,operation,msg||'{"body":"changed"}');raise exception 'changed retry'; exception when invalid_parameter_value then null;end;
 begin perform buklod_wall_apply_1384(owner2,operation,msg);raise exception 'identity mismatch'; exception when insufficient_privilege then null;end;
 begin perform buklod_wall_apply_1384(me,gen_random_uuid(),msg||'{"body":"forbidden"}');raise exception 'moderation'; exception when invalid_parameter_value then null;end;
 begin perform buklod_wall_apply_1384(me,gen_random_uuid(),msg||jsonb_build_object('audience','scope','scopeId',owner2));raise exception 'membership'; exception when insufficient_privilege then null;end;
 begin perform buklod_wall_apply_1384(me,gen_random_uuid(),msg||'{"photoBytes":102401}');raise exception 'oversized'; exception when insufficient_privilege then null;end;
 receipt:=buklod_wall_apply_1384(me,gen_random_uuid(),msg||'{"photoBytes":999}');
 assert receipt->>'ack'='false' and receipt->>'upload' like me::text||'/post-%.jpg';
 operation:=gen_random_uuid();
 reply:=jsonb_build_object('kind','comment','postId',post,'body','test reply');
 assert buklod_wall_apply_1384(me,operation,reply)->>'duplicate'='false';
 assert buklod_wall_apply_1384(me,operation,reply)->>'duplicate'='true';
 reply:=jsonb_build_object('kind','reaction','postId',post,'before',null,'desired','amen');
 perform buklod_wall_apply_1384(me,gen_random_uuid(),reply);
 assert buklod_wall_apply_1384(me,gen_random_uuid(),reply)->>'reaction'='amen';
 begin perform buklod_wall_apply_1384(me,gen_random_uuid(),reply||'{"desired":"love"}');raise exception 'overwrote another device'; exception when invalid_parameter_value then null;end;
 perform set_config('test.post',post::text,true);
end $$;
reset role;
insert into buklod_community_post_meta values(current_setting('test.post')::uuid,'poll','["Yes","No"]',null);
do $$
declare p uuid:=current_setting('test.post')::uuid; vote jsonb:=jsonb_build_object('kind','vote','postId',p,'options',jsonb_build_array('Yes','No'),'before',null,'desired',1);
begin
 perform buklod_wall_apply_1384(auth.uid(),gen_random_uuid(),vote);
 assert buklod_wall_apply_1384(auth.uid(),gen_random_uuid(),vote)->'poll'->>'my_vote'='1';
 assert (select count(*) from events)=4;
 assert (select count(*) from community_posts)=1 and (select count(*) from comments)=1;
 begin perform buklod_wall_apply_1384(auth.uid(),gen_random_uuid(),vote||'{"options":["A","B"]}');raise exception 'changed poll'; exception when invalid_parameter_value then null;end;
 update community_posts set is_hidden=true where id=p;
 begin perform buklod_wall_apply_1384(auth.uid(),gen_random_uuid(),vote);raise exception 'hidden post'; exception when insufficient_privilege then null;end;
 update community_posts set is_hidden=false,created_at=now()-interval '168 hours' where id=p;
 begin perform buklod_wall_apply_1384(auth.uid(),gen_random_uuid(),vote);raise exception 'expired post'; exception when insufficient_privilege then null;end;
 assert not exists(select from buklod_wall_choices_1384(auth.uid(),array[p]));
end $$;

do $$
declare
 me uuid:=auth.uid(); room uuid:=gen_random_uuid(); task uuid:=gen_random_uuid();
 op uuid:=gen_random_uuid(); receipt jsonb; later jsonb;
begin
 perform set_config('test.role','STUDENT',true);
 insert into buklod_education_enrollments values(room,me,'ACTIVE');
 insert into buklod_education_classroom_assignments values(task,room,now(),'PUBLISHED',array['TEXT'],null,now()+interval '1 hour',null,'{}');
 begin perform buklod_submit_saved_classwork_v1(gen_random_uuid(),room,task,op,now(),'hi',null);raise exception 'wrong account'; exception when insufficient_privilege then null;end;
 begin perform buklod_submit_saved_classwork_v1(me,room,task,op,now(),null,'https://example.org');raise exception 'unsupported link'; exception when sqlstate '55000' then null;end;
 begin perform buklod_submit_saved_classwork_v1(me,room,task,op,now()-interval '1 day','old',null);raise exception 'stale version'; exception when sqlstate '55000' then null;end;
 perform set_config('test.role','FACULTY',true);
 begin perform buklod_submit_saved_classwork_v1(me,room,task,op,now(),'hi',null);raise exception 'wrong role'; exception when insufficient_privilege then null;end;
 perform set_config('test.role','STUDENT',true);
 receipt:=buklod_submit_saved_classwork_v1(me,room,task,op,now(),'hi',null);
 update buklod_education_classroom_assignments set due_at=now()-interval '1 second';
 later:=buklod_submit_saved_classwork_v1(me,room,task,op,now(),'hi',null);
 assert receipt=later and receipt->>'id'=op::text and receipt->>'attempt'='1';
 assert (select count(*) from buklod_education_classroom_engagement_events)=1;
 begin perform buklod_submit_saved_classwork_v1(me,room,task,op,now(),'changed',null);raise exception 'mismatched replay'; exception when sqlstate '55000' then null;end;
 begin perform buklod_submit_saved_classwork_v1(me,room,task,gen_random_uuid(),now(),'late',null);raise exception 'late'; exception when sqlstate '55000' then null;end;
 update buklod_education_enrollments set status='REVOKED';
 begin perform buklod_submit_saved_classwork_v1(me,room,task,op,now(),'hi',null);raise exception 'revoked'; exception when insufficient_privilege then null;end;
 assert (select count(*) from buklod_education_classroom_submissions)=1;
end $$;

insert into private.buklod_mentoring_entry_cutover_v1 values(true,true);
set local role authenticated;
do $$
declare
 instructor uuid:=auth.uid(); scope uuid:=gen_random_uuid(); lesson uuid:=gen_random_uuid();
 student uuid:=gen_random_uuid(); request uuid:=gen_random_uuid(); picture uuid:=gen_random_uuid();
 t timestamptz:=now()-interval '22 minutes'; result jsonb; photo text; review uuid;
 details text:='A test review for a complete lesson.';
begin
 perform set_config('test.mentor',jsonb_build_object('can_teach',true,'learners',jsonb_build_array(jsonb_build_object('id',student)),
   'lessons',jsonb_build_array(jsonb_build_object('id',lesson,'kind','release')))::text,true);
 begin perform buklod_offline_mentoring_review_v1(scope,request,'release',lesson,array[student],'School',details,t,t+interval '10 minutes',t+interval '19 minutes',true,picture,true);
  raise exception 'early end';exception when invalid_parameter_value then null;end;
 begin perform buklod_offline_mentoring_review_v1(scope,request,'release',lesson,array[student],'School',details,t,t+interval '10 minutes',now(),true,picture,false);
  raise exception 'without consent';exception when insufficient_privilege then null;end;
 result:=buklod_offline_mentoring_review_v1(scope,request,'release',lesson,array[student],'School',details,t,t+interval '10 minutes',now(),true,picture,true);
 review:=(result->>'session_id')::uuid;
 assert result->>'state'='offline_review' and result->>'attached'='false';
 photo:=instructor::text||'/'||review::text||'/'||picture::text||'.jpg';
 begin insert into storage.objects values('buklod-mentoring-evidence',photo||'2',null);
  raise exception 'unreserved photo';exception when insufficient_privilege then null;end;
 begin
  insert into storage.objects values('buklod-mentoring-evidence',photo,'{"mimetype":"image/jpeg","size":525001}');
  perform buklod_offline_mentoring_review_v1(scope,request,'release',lesson,array[student],'School',details,t,t+interval '10 minutes',now(),true,picture,true);
  raise exception 'oversized evidence accepted';
 exception when invalid_parameter_value then null; end;
 insert into storage.objects values('buklod-mentoring-evidence',photo,'{"mimetype":"image/jpeg","size":800}');
 result:=buklod_offline_mentoring_review_v1(scope,request,'release',lesson,array[student],'School',details,t,t+interval '10 minutes',now(),true,picture,true);
 assert result->>'attached'='true' and (result->>'session_id')::uuid=review;
 assert not private.buklod_offline_proof_allowed_v1(photo);
 begin perform buklod_end_saved_mentoring_v1(review,details,now());raise exception 'review became attendance';exception when invalid_parameter_value then null;end;
 perform set_config('test.decision',jsonb_build_object('session_id',review,'allowed',true,'enforced',true,'mode','mentored','deadline',now()-interval '1 second')::text,true);
 begin perform buklod_sync_mentoring_answer_v1(instructor,scope,review,'release',lesson,null,null,'[]',details);
  raise exception 'expired confirmation';exception when insufficient_privilege then null;end;
 perform set_config('test.mentor','{"can_teach":false}',true);
 begin perform buklod_offline_mentoring_review_v1(scope,request,'release',lesson,array[student],'School',details,t,t+interval '10 minutes',now(),true,picture,true);
  raise exception 'revoked mentor';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$ begin
 assert (select count(*) from private.buklod_mentor_timed_sessions_v1 where state='offline_review' and ended_at is null)=1;
 assert not exists(select from private.buklod_mentor_timed_attendees_v1);
 assert not exists(select from buklod_points_ledger);
end $$;

do $$
declare
 child uuid:='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'; parent uuid:=auth.uid();
 p uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); r uuid:=gen_random_uuid();
 t timestamptz:='2024-06-03 00:00+08'; src uuid:=gen_random_uuid(); result record;
begin
 insert into auth.users values(child,t);
 insert into private.buklod_pf_persons(person_id,current_user_id,first_seen_at) values(p,parent,t-interval '10 days'),(c,child,t);
 insert into private.buklod_pf_referrals values(r,p,c,'PENDING',t,t,null,default,default);
 insert into buklod_referrals values(parent,child,'pending',t);
 insert into private.buklod_pf_identity_signals values(c,'STRONG','MOBILE');
 insert into buklod_points_ledger(user_id,source_key,source_id,created_at) values
 (child,'1',src,t+interval '23 hours 59 minutes'),(child,'2',null,t+interval '24 hours'),
 (child,'3',src,t+interval '2 days'),(child,'4',null,now()+interval '2 days');
 insert into buklod_points_ledger(user_id,source_key,activity_type,created_at) values(child,'5','referral',t+interval '2 days');
 insert into buklod_points_ledger(user_id,source_key,claim_state,created_at) values(child,'6','voided',t+interval '3 days');
 assert not exists(select from public.buklod_referral_review_5_v1(r,t));
 insert into buklod_points_ledger(user_id,source_key,created_at) values(child,'7',t+interval '4 days');
 select * into strict result from public.buklod_referral_review_5_v1(r,t);
 assert result.prior_reward_review_required;
 assert result.proposed_centavos=500 and result.payment_enabled=false and result.qualified_day=date '2024-06-07';
 assert result.review_key='qualified-referral-v1/'||c::text;
 assert (select count(*) from public.buklod_referral_week_5_v1('2024-06-03',t) where place=1 and qualified_members=1)=1;
 assert not exists(select from public.buklod_referral_week_5_v1('2024-06-10',t));
 assert not exists(select from public.buklod_referral_review_5_v1(r,null));
 assert not exists(select from public.buklod_referral_review_5_v1(r,t+interval '1 day'));
 update profiles set is_verified=false where id=child;
 assert not exists(select from public.buklod_referral_review_5_v1(r,t));
 update profiles set is_verified=true where id=child;
 update private.buklod_pf_persons set risk_status='REVIEW' where person_id=c;
 assert not exists(select from public.buklod_referral_review_5_v1(r,t));
 update private.buklod_pf_persons set risk_status='CLEAR',recreation_count=1 where person_id=c;
 assert not exists(select from public.buklod_referral_review_5_v1(r,t));
 update private.buklod_pf_persons set recreation_count=0 where person_id=c;
 update private.buklod_pf_referrals set referrer_person_id=c;
 assert not exists(select from public.buklod_referral_review_5_v1(r,t));
 update private.buklod_pf_referrals set referrer_person_id=p;
 assert not exists(select from private.buklod_pf_cash_ledger);
 insert into private.buklod_pf_cash_ledger values(r,'REFERRAL_ONE_TIME_REWARD');
 assert not exists(select from public.buklod_referral_review_5_v1(r,t));
 assert (select count(*) from private.buklod_pf_cash_ledger)=1;
end $$;
set local role service_role;
select count(*) from public.buklod_referral_review_5_v1(gen_random_uuid(),now());
reset role;
rollback;
