-- Install in standby. Does not issue certificates or enable public QR verification.
create schema if not exists private;
create table if not exists private.buklod_academy_qr_budget_v1 (
  singleton boolean primary key check (singleton),
  minute_at timestamptz not null,
  checks integer not null check (checks between 1 and 120)
);
alter table private.buklod_academy_qr_budget_v1 enable row level security;
revoke all on private.buklod_academy_qr_budget_v1 from public, anon, authenticated, service_role;

create or replace function public.buklod_academy_qr_status_lookup_v1(p_award_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  current_minute timestamptz := date_trunc('minute', statement_timestamp(), 'UTC');
  accepted integer;
  answer jsonb;
begin
  if p_award_id is null then
    return null;
  end if;
  -- One row, atomic across workers. Do not trust caller IP or create per-token records.
  insert into private.buklod_academy_qr_budget_v1 as budget (singleton, minute_at, checks)
  values (true, current_minute, 1)
  on conflict (singleton) do update set minute_at = excluded.minute_at,
    checks = case when budget.minute_at = excluded.minute_at then budget.checks + 1 else 1 end
  where budget.minute_at < excluded.minute_at
     or (budget.minute_at = excluded.minute_at and budget.checks < 120)
  returning checks into accepted;
  if accepted is null then
    return '{"limited":true}'::jsonb;
  end if;
  select jsonb_build_object('status', a.status, 'paper_status', a.paper_status)
    into answer from public.buklod_university_awards a where a.id = p_award_id;
  return answer;
end;
$$;
revoke all on function public.buklod_academy_qr_status_lookup_v1(uuid) from public, anon, authenticated;
grant execute on function public.buklod_academy_qr_status_lookup_v1(uuid) to service_role;
