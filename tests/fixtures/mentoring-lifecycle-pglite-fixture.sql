-- Synthetic fixture ONLY. Nothing here is a migration, production record or production authorization function.
create schema auth;
create schema private;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
grant usage on schema auth to authenticated,anon;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table public.buklod_scopes(id uuid primary key,scope_type text,status text);
create table public.learning_tracks(id uuid primary key,stage_code int,status text);
create table public.learning_lessons(id uuid primary key,track_id uuid,lesson_number int,is_required bool,content_ready bool);
create table public.mentoring_lesson_releases(id uuid primary key,stage_code int,status text,release_date date);
create table public.mentoring_release_recipients(release_id uuid,user_id uuid);
create table public.learning_lesson_responses(id uuid primary key default gen_random_uuid(),user_id uuid not null,lesson_id uuid not null,enrollment_id uuid not null,question_answers jsonb,reflection_text text,submitted_at timestamptz,updated_at timestamptz,unique(user_id,lesson_id));
create table public.lesson_progress(id uuid primary key default gen_random_uuid(),user_id uuid,lesson_id uuid,enrollment_id uuid,submitted_for_validation_at timestamptz,completed_at timestamptz);
create table public.member_lesson_attempts(id uuid primary key default gen_random_uuid(),user_id uuid,lesson_id uuid,enrollment_id uuid,review_status text,reset_at timestamptz,is_active_attempt bool);
create table public.mentoring_release_submissions(id uuid primary key default gen_random_uuid(),user_id uuid,release_id uuid,question_answers jsonb,reflection_text text,response_text text,submitted_at timestamptz,status text,unique(release_id,user_id));
-- Minimal, explicit dependency doubles, NOT production implementations.
create table private.fixture_members(user_id uuid,scope_id uuid,exempt bool,primary key(user_id,scope_id));
create function public.buklod_user_is_active_scope_member(s uuid,u uuid) returns boolean language sql stable security definer set search_path='' as $membership$select exists(select 1 from private.fixture_members m where m.user_id=u and m.scope_id=s)$membership$;
create function public.buklod_get_formation_entry_scope_v1(k text) returns uuid language sql stable as $$select nullif(current_setting('fixture.scope',true),'')::uuid$$;
create function public.buklod_formation_evaluate_stage_access(u uuid,stage integer) returns jsonb language sql stable as $$select jsonb_build_object('access_allowed',true)$$;
-- Same canonical conflict key and persisted ID behavior as live RPC. Fixture is actor-bound.
create function public.fixture_submit(p_lesson uuid,p_enrollment uuid,p_answers jsonb,p_reflection text)
returns uuid language plpgsql security definer set search_path='' as $submit$
declare result_id uuid;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 insert into public.learning_lesson_responses(user_id,lesson_id,enrollment_id,question_answers,reflection_text,submitted_at,updated_at)
 values(auth.uid(),p_lesson,p_enrollment,p_answers,p_reflection,now(),now())
 on conflict(user_id,lesson_id) do update set enrollment_id=excluded.enrollment_id,question_answers=excluded.question_answers,reflection_text=excluded.reflection_text,submitted_at=now(),updated_at=now()
 returning id into result_id;
 return result_id;
end; $submit$;
revoke all on function public.fixture_submit(uuid,uuid,jsonb,text) from public,anon;
grant execute on function public.fixture_submit(uuid,uuid,jsonb,text) to authenticated;

-- Extra dependency doubles for the lifecycle. No candidate-owned table or function is mocked.
create schema storage;
create table storage.objects(bucket_id text not null,name text not null,primary key(bucket_id,name));
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated;
grant insert on storage.objects to authenticated;
create function storage.foldername(p text) returns text[] language sql immutable as $$select (string_to_array(p,'/'))[1:cardinality(string_to_array(p,'/'))-1]$$;
create function storage.extension(p text) returns text language sql immutable as $$select regexp_replace(p,'^.*[.]','')$$;
create table public.profiles(id uuid primary key,is_active bool,full_name text);
create table public.mentor_assignments(mentor_id uuid,disciple_id uuid,is_active bool);
create table public.buklod_scope_role_assignments(scope_id uuid,user_id uuid,status text,role_key text);
create table public.buklod_foundation_protected_principals(user_id uuid,protected bool);
create table private.buklod_r2_mentor_session_evidence(session_id uuid,photo_path text,submitted_at timestamptz);
alter table public.learning_tracks add column title text;
alter table public.learning_lessons add column title text,add column content text,add column reflection_question text,add column assignment_prompt text,add column scripture_reference text,add column generated_questions_fil jsonb,add column generated_questions_en jsonb,add column content_hash text,add column questions_locked bool;
alter table public.mentoring_lesson_releases add column title_fil text,add column content_fil text,add column content_en text,add column reflection_question_fil text,add column reflection_question_en text,add column assignment_prompt_fil text,add column assignment_prompt_en text,add column scripture_reference text,add column generated_questions_fil jsonb,add column generated_questions_en jsonb,add column questions_locked bool;
alter table public.mentoring_release_submissions add column reviewed_at timestamptz;
alter table public.member_lesson_attempts add column admin_reviewed_at timestamptz;
create table public.buklod_ai_validation_attempts(user_id uuid,question_id text,answer_hash text,status text,fail_open bool,model text,created_at timestamptz);
create function public._buklod_ai_answer_hash_v1(t text) returns text language sql immutable as $$select encode(sha256(convert_to(t,'UTF8')),'hex')$$;
create function public.has_capability(u uuid,c text) returns bool language sql stable security definer set search_path='' as $$select c='mentor' and exists(select 1 from public.buklod_scope_role_assignments r where r.user_id=u and r.status='ACTIVE' and r.role_key='CLUSTER_ADMIN')$$;
create function public.buklod_is_system_admin() returns bool language sql stable as $$select false$$;
-- Stub exemption policy only. Actual commitment table is installed before these functions are used.
create function private.buklod_exemption_member_v1(u uuid,s uuid) returns boolean language plpgsql stable set search_path='' as $$begin return exists(select 1 from private.fixture_members m join private.buklod_mentoring_commitment_v1 c on c.user_id=m.user_id and c.scope_id=m.scope_id where m.user_id=u and m.scope_id=s);end;$$;
create function private.buklod_has_mentoring_exemption_v1(u uuid,s uuid) returns boolean language sql stable as $$select false$$;
insert into auth.users values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002'),('00000000-0000-4000-8000-000000000003'),('00000000-0000-4000-8000-000000000004');
insert into public.profiles select id,true,'Synthetic member' from auth.users;
insert into public.buklod_scopes values('00000000-0000-4000-8000-000000000010','CLUSTER','ACTIVE');
insert into private.fixture_members select id,'00000000-0000-4000-8000-000000000010',false from auth.users where id<>'00000000-0000-4000-8000-000000000004';
insert into public.buklod_scope_role_assignments values('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000001','ACTIVE','CLUSTER_ADMIN');
insert into public.mentor_assignments values('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002',true),('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003',true);
insert into public.learning_tracks(id,stage_code,status,title) values('00000000-0000-4000-8000-000000000020',101,'published','Synthetic track');
insert into public.learning_lessons(id,track_id,lesson_number,is_required,content_ready,title,content) values('00000000-0000-4000-8000-000000000030','00000000-0000-4000-8000-000000000020',1,true,true,'Synthetic lesson','Synthetic official content');
insert into public.member_lesson_attempts(user_id,lesson_id,enrollment_id,review_status,is_active_attempt,admin_reviewed_at) values('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000030','00000000-0000-4000-8000-000000000050','approved',true,now());

-- Synthetic enrollment and queue; no service or actual push delivery.
create table public.track_enrollments(id uuid primary key,track_id uuid,user_id uuid);
create table private.fixture_mentoring_notice(recipient uuid,kind text,payload jsonb,dedupe text primary key);
create function public.buklod_queue_notification_once_v1(u uuid,t text,b text,k text,d jsonb,s text)
returns uuid language plpgsql as $$
begin
 insert into private.fixture_mentoring_notice values(u,k,d,s) on conflict do nothing;
 return gen_random_uuid();
end $$;
