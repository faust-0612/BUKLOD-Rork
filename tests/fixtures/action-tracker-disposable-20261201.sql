-- Fictional scope and identity data. Load before the Action Tracker migration.
create role anon nologin;
create role authenticated nologin;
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
