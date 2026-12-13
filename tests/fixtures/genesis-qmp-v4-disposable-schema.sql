-- Minimal schema for a fresh disposable PostgreSQL database only.
create schema auth;
create schema private;
create role anon;
create role authenticated;
create role service_role;
create function auth.uid() returns uuid language sql as $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;
create function private.buklod_is_platform_official_v1(uuid) returns boolean language sql as $$ select false $$;
create table public.profiles(id uuid primary key,is_active boolean);
create table public.buklod_points_ledger(id uuid primary key,user_id uuid,direction text,points integer,created_at timestamptz);
create table private.buklod_community_settlement_periods(id uuid primary key,starts_at timestamptz,ends_at timestamptz,status text,period_key text);
create table private.buklod_community_qmp_accounts(user_id uuid,settlement_period_id uuid,qualified_qmp bigint);
create table private.buklod_community_qmp_active_days(user_id uuid,settlement_period_id uuid);
