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
create table private.buklod_mentor_timed_sessions_v1(id uuid primary key,mentor_id uuid,scope_id uuid,lesson_kind text,lesson_id uuid,lesson_version text,state text,started_at timestamptz,ended_at timestamptz,evidence_path text);
create table private.buklod_mentor_timed_attendees_v1(session_id uuid,user_id uuid,checked_in_at timestamptz,attendance_confirmed_at timestamptz);
create table private.buklod_timed_evidence_validation_v1(session_id uuid,evidence_path text);
-- Minimal, explicit dependency doubles, NOT production implementations.
create table private.fixture_members(user_id uuid,scope_id uuid,exempt bool,primary key(user_id,scope_id));
create function private.buklod_exemption_member_v1(u uuid,s uuid) returns boolean language sql stable as $$select exists(select 1 from private.fixture_members m where m.user_id=u and m.scope_id=s)$$;
create function private.buklod_has_mentoring_exemption_v1(u uuid,s uuid) returns boolean language sql stable as $$select coalesce((select m.exempt from private.fixture_members m where m.user_id=u and m.scope_id=s),false)$$;
create function public.buklod_user_is_active_scope_member(s uuid,u uuid) returns boolean language sql stable security definer set search_path='' as $$select private.buklod_exemption_member_v1(u,s)$$;
create function public.buklod_get_formation_entry_scope_v1(k text) returns uuid language sql stable as $$select nullif(current_setting('fixture.scope',true),'')::uuid$$;
create function public.buklod_formation_evaluate_stage_access(u uuid,stage integer) returns jsonb language sql stable as $$select jsonb_build_object('access_allowed',true)$$;
create function private.buklod_timed_lesson_version_v1(k text,l uuid) returns text language sql stable as $$select 'fixture-version'::text$$;
create function private.buklod_timed_response_digest_v1(i uuid,a jsonb,r text,t timestamptz) returns text language sql stable as $$select encode(sha256(convert_to(jsonb_build_array(i,a,r,t)::text,'UTF8')),'hex')$$;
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
insert into auth.users values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002'),('00000000-0000-4000-8000-000000000003');
insert into public.buklod_scopes values('00000000-0000-4000-8000-000000000010','CLUSTER','ACTIVE');
insert into private.fixture_members values('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000010',false),('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000010',true);
insert into public.learning_tracks values('00000000-0000-4000-8000-000000000020',101,'published');
insert into public.learning_lessons values('00000000-0000-4000-8000-000000000030','00000000-0000-4000-8000-000000000020',1,true,true);
insert into public.mentoring_lesson_releases values('00000000-0000-4000-8000-000000000031',106,'published',current_date-1);
insert into public.mentoring_release_recipients values('00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000002');
insert into private.buklod_mentor_timed_sessions_v1 values('00000000-0000-4000-8000-000000000040','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000010','canonical','00000000-0000-4000-8000-000000000030','fixture-version','ended_pending_evidence',now()-interval '1 hour',now()-interval '30 minutes','synthetic-only.jpg');
insert into private.buklod_mentor_timed_attendees_v1 values('00000000-0000-4000-8000-000000000040','00000000-0000-4000-8000-000000000001',now()-interval '1 hour',now()-interval '31 minutes');
insert into private.buklod_timed_evidence_validation_v1 values('00000000-0000-4000-8000-000000000040','synthetic-only.jpg');
