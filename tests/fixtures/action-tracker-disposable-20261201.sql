-- Fictional scope and identity data. Load before the Action Tracker migration.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create table public.buklod_scopes (
  id uuid primary key, name text, scope_type text, status text,
  parent_scope_id uuid, organization_id uuid
);
create table public.profiles (id uuid primary key, full_name text);
create table public.buklod_scope_memberships (scope_id uuid, user_id uuid, membership_status text);
create function public.buklod_is_exact_scope_admin_v1(uuid, uuid)
returns boolean language sql stable as $$ select false $$;
create function public.buklod_user_has_scope_roles(uuid, uuid, text[])
returns boolean language sql stable as $$
  select $1 = '00000000-0000-0000-0000-000000000001'::uuid
     and $2 = '00000000-0000-0000-0000-000000000011'::uuid
     and 'ORG_ADMIN' = any($3)
$$;
insert into public.buklod_scopes values
  ('00000000-0000-0000-0000-000000000001', 'Organization', 'ORGANIZATION', 'ACTIVE', null, null),
  ('00000000-0000-0000-0000-000000000002', 'Sub-organization', 'ORGANIZATION', 'ACTIVE', '00000000-0000-0000-0000-000000000001', null),
  ('00000000-0000-0000-0000-000000000003', 'Cluster', 'CLUSTER', 'ACTIVE', '00000000-0000-0000-0000-000000000002', null),
  ('00000000-0000-0000-0000-000000000004', 'Other organization', 'ORGANIZATION', 'ACTIVE', null, null);
insert into public.profiles values
  ('00000000-0000-0000-0000-000000000011', 'Admin'),
  ('00000000-0000-0000-0000-000000000012', 'Assigned member'),
  ('00000000-0000-0000-0000-000000000013', 'Other member');
insert into public.buklod_scope_memberships values
  ('00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000012', 'ACTIVE'),
  ('00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000013', 'ACTIVE'),
  ('00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000013', 'ACTIVE');

-- Disposable notification adapter; mirrors the deployed UUID receipt signature.
-- Do not grant it to app roles. Simulates queue failure and null receipts.
create table public.action_tracker_fixture_notifications (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null,
 dedupe_key text not null,
 unique(user_id,dedupe_key)
);
create function public.buklod_queue_notification_once_v1(p_user_id uuid,p_title text,p_body text,p_kind text,p_data jsonb,p_dedupe_key text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare receipt uuid; mode text:=current_setting('buklod.fixture_queue_mode',true);
begin
 if p_user_id='00000000-0000-0000-0000-000000000012'::uuid then
  if mode='null' then return null; end if;
  if mode='error' then raise exception 'Synthetic queue failure'; end if;
 end if;
 insert into public.action_tracker_fixture_notifications(user_id,dedupe_key)
 values(p_user_id,p_dedupe_key) on conflict(user_id,dedupe_key) do nothing returning id into receipt;
 if receipt is null then
  select id into receipt from public.action_tracker_fixture_notifications where user_id=p_user_id and dedupe_key=p_dedupe_key;
 end if;
 return receipt;
end $$;
revoke all on function public.buklod_queue_notification_once_v1(uuid,text,text,text,jsonb,text) from public,anon,authenticated;

-- Minimal canonical evidence tables; fictional data only. Column shapes match
-- the production schema read-only inventory, not production rows.
alter table public.profiles add column is_active boolean not null default true;
alter table public.buklod_scopes add column metadata jsonb not null default '{}'::jsonb;
create table public.buklod_user_preferences(user_id uuid primary key,show_faith_content boolean not null);
insert into public.buklod_user_preferences values('00000000-0000-0000-0000-000000000012',true),('00000000-0000-0000-0000-000000000013',true);
create function public.buklod_should_show_faith_content(uuid) returns boolean language sql stable as $$
 select $1='00000000-0000-0000-0000-000000000003'::uuid
$$;
create function public.buklod_scope_can_access_v1(p_scope_id uuid,p_user_id uuid default auth.uid()) returns boolean language sql stable as $$
 select p_user_id='00000000-0000-0000-0000-000000000011'::uuid or exists(select 1 from public.buklod_scope_memberships m where m.scope_id=p_scope_id and m.user_id=p_user_id and m.membership_status='ACTIVE')
$$;
create function public.buklod_report_scope_entitled_v1(uuid) returns boolean language sql stable as $$ select $1='00000000-0000-0000-0000-000000000003'::uuid $$;
create table public.daily_bible_assignments(id uuid primary key,reading_date date,is_published boolean,created_at timestamptz default now());
create table public.daily_bible_submissions(id uuid primary key default gen_random_uuid(),user_id uuid,assignment_id uuid,cluster_id uuid,status text,submitted_at timestamptz default now());
create table public.buklod_scope_formation_approvals_v2(id uuid primary key default gen_random_uuid(),scope_id uuid,learner_id uuid,item_id uuid,item_kind text,status text,created_at timestamptz default now());
create table public.devotional_series(id uuid primary key,title text,is_published boolean);
create table public.devotionals(id uuid primary key,series_id uuid,publish_date date,is_published boolean,created_at timestamptz default now());
create table public.devotional_reward_submissions(id uuid primary key default gen_random_uuid(),user_id uuid,devotional_id uuid,status text,submitted_at timestamptz default now());
create table public.devotional_completions(id uuid primary key default gen_random_uuid(),user_id uuid,devotional_id uuid);
create table public.attendance_events(id uuid primary key,scope_id uuid);
create table public.attendance_records(id uuid primary key default gen_random_uuid(),event_id uuid,user_id uuid,status text,method text);
create table public.buklod_report_assignments(id uuid primary key,scope_id uuid,assignee_user_id uuid);
create table public.buklod_report_submissions(id uuid primary key default gen_random_uuid(),assignment_id uuid,scope_id uuid,submitter_user_id uuid,submission_status text,current_version_no int,updated_at timestamptz default now());
insert into public.daily_bible_assignments values('00000000-0000-0000-0000-000000000021',(now() at time zone 'Asia/Manila')::date,true,now());
insert into public.attendance_events values('00000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000003');
insert into public.buklod_report_assignments values('00000000-0000-0000-0000-000000000023','00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000012');
