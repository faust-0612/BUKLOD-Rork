-- Disposable PostgreSQL only. No real user records.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth to anon,authenticated;
grant execute on function auth.uid() to anon,authenticated;
create table public.daily_bible_submissions(id uuid primary key default gen_random_uuid(), user_id uuid not null,answer_text text,question_answers jsonb,submitted_at timestamptz,created_at timestamptz default now());
create table public.reflections(id uuid primary key default gen_random_uuid(), user_id uuid not null,reflection_text text,application_text text,created_at timestamptz default now());
create table public.bible_reading_sessions(id uuid primary key default gen_random_uuid(),user_id uuid not null,book_no smallint,chapter_no smallint,translation_code text,completed_at timestamptz);
create table public.mentor_teaching_sessions(id uuid primary key default gen_random_uuid(),mentor_id uuid not null,mentor_notes text,status text,session_date date,created_at timestamptz default now());
create table public.attendance_records(id uuid primary key default gen_random_uuid(),user_id uuid not null,status text,checked_in_at timestamptz,created_at timestamptz default now());
do $fixture$
declare t text; owner_col text;
begin
 foreach t in array array['daily_bible_submissions','reflections','bible_reading_sessions','mentor_teaching_sessions','attendance_records'] loop
 owner_col:=case when t='mentor_teaching_sessions' then 'mentor_id' else 'user_id' end;
 execute format('alter table public.%I enable row level security',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy source_owner on public.%I for select to authenticated using (%I=(select auth.uid()))',t,owner_col);
 end loop;
end
$fixture$;
