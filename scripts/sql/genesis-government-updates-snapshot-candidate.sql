-- RELEASE CANDIDATE ONLY. Generate migration with Supabase CLI in staging;
-- never execute against production before authorization and runtime QA.
begin;
create table if not exists public.buklod_government_feed_snapshot (
 id smallint primary key check (id=1),
 payload jsonb not null check (jsonb_typeof(payload)='object' and octet_length(payload::text)<=1000000)
);
alter table public.buklod_government_feed_snapshot enable row level security;
revoke all on table public.buklod_government_feed_snapshot from public, anon, authenticated;
grant select, insert, update on table public.buklod_government_feed_snapshot to service_role;
commit;
