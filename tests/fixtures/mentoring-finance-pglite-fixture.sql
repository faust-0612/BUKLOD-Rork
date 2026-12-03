-- Synthetic finance fixture; production column types and key/check constraints copied from catalog.
-- No production member records, live balances, rule configuration or credentials.
alter table public.profiles add column user_deactivated_at timestamptz,add column role text not null default 'member';
alter table public.mentor_assignments add column assigned_at timestamptz not null default now()-interval '1 day';
create table public.user_roles(user_id uuid,role text,is_active boolean);
create table public.buklod_scope_memberships(scope_id uuid,user_id uuid,membership_status text);
insert into public.buklod_scope_memberships select scope_id,user_id,'ACTIVE' from private.fixture_members;
create function private.buklod_is_platform_official_v1(p_user uuid) returns boolean language sql stable as $official$select false$official$;
create table public.buklod_points_ledger(id uuid primary key default gen_random_uuid(),user_id uuid not null,direction text not null check(direction in ('credit','debit')),points int not null check(points>0),activity_type text not null,source_key text not null,source_id uuid,description text,awarded_by uuid,created_at timestamptz not null default now(),claim_state text check(claim_state in ('legacy','pending','claimed')),formation_stage_code integer check(formation_stage_code between 101 and 107),unique(user_id,source_key));
create table private.buklod_community_qmp_rule_versions(rule_version text primary key,status text not null check(status in ('STAGED','ACTIVE','RETIRED')),effective_from timestamptz not null,effective_to timestamptz,config jsonb not null,created_by uuid,approved_by uuid,reason text,created_at timestamptz default now());
create table private.buklod_community_settlement_periods(id uuid primary key default gen_random_uuid(),period_key text unique,starts_at timestamptz not null,ends_at timestamptz not null,status text not null check(status in ('OPEN','QUALIFYING','RECONCILING','REVIEW','FINALIZED','PAYABLE','PAID','LOCKED')),rule_version text references private.buklod_community_qmp_rule_versions(rule_version),finalized_at timestamptz,created_at timestamptz default now(),updated_at timestamptz default now(),check(ends_at>starts_at));
create table private.buklod_community_qmp_events(id uuid primary key default gen_random_uuid(),user_id uuid not null,content_id uuid,source_event_key text unique,contribution_type text,base_qmp bigint check(base_qmp>=0),bonus_qmp bigint check(bonus_qmp>=0),total_qmp bigint check(total_qmp>=0),settlement_period_id uuid references private.buklod_community_settlement_periods(id),rule_version text references private.buklod_community_qmp_rule_versions(rule_version),state text check(state in ('PENDING','QUALIFIED','HELD','DISQUALIFIED','REVERSED','FINALIZED')),qualification_state text check(qualification_state in ('PENDING','QUALIFIED','PARTIALLY_QUALIFIED','DISQUALIFIED','UNDER_REVIEW')),reason_code text,metadata jsonb,created_at timestamptz default now(),finalized_at timestamptz);
create table private.buklod_community_qmp_accounts(user_id uuid,settlement_period_id uuid references private.buklod_community_settlement_periods(id),qualified_qmp bigint check(qualified_qmp>=0),held_qmp bigint check(held_qmp>=0),reversed_qmp bigint check(reversed_qmp>=0),updated_at timestamptz default now(),primary key(user_id,settlement_period_id));
create table public.daily_bible_submissions(id uuid primary key default gen_random_uuid(),user_id uuid,assignment_id uuid,status text,reviewed_at timestamptz);
create table public.devotional_reward_submissions(id uuid primary key default gen_random_uuid(),user_id uuid,devotional_id uuid,status text,reviewed_at timestamptz);
create table public.buklod_abc_growth_progress(user_id uuid,lesson_id text,completed_at timestamptz,point_ledger_id uuid references public.buklod_points_ledger(id));
-- Read-only catalog definitions of the canonical finance helpers (no private data).
CREATE OR REPLACE FUNCTION private.buklod_community_qmp_active_rule_v1()
 RETURNS private.buklod_community_qmp_rule_versions
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select r from private.buklod_community_qmp_rule_versions r
  where r.status='ACTIVE' and r.effective_from<=now()
    and (r.effective_to is null or r.effective_to>now())
  order by r.effective_from desc limit 1;
$function$;
CREATE OR REPLACE FUNCTION public.buklod_award_verification_points_v1(p_user_id uuid, p_points integer, p_activity_type text, p_source_key text, p_source_id uuid DEFAULT NULL::uuid, p_description text DEFAULT NULL::text, p_awarded_by uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF p_user_id IS NULL OR p_points IS NULL OR p_points <= 0 THEN
    RETURN;
  END IF;

  IF trim(coalesce(p_source_key, '')) = '' THEN
    RETURN;
  END IF;

  INSERT INTO public.buklod_points_ledger (
    user_id,
    direction,
    points,
    activity_type,
    source_key,
    source_id,
    description,
    awarded_by
  )
  VALUES (
    p_user_id,
    'credit',
    p_points,
    p_activity_type,
    trim(p_source_key),
    p_source_id,
    nullif(trim(coalesce(p_description, '')), ''),
    p_awarded_by
  )
  ON CONFLICT (user_id, source_key) DO NOTHING;
END;
$function$;
CREATE OR REPLACE FUNCTION private.buklod_community_qmp_ensure_period_v1()
 RETURNS private.buklod_community_settlement_periods
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rule private.buklod_community_qmp_rule_versions;
  v_month timestamp;
  v_start timestamptz;
  v_end timestamptz;
  v_key text;
  v_period private.buklod_community_settlement_periods;
begin
  select * into v_rule from private.buklod_community_qmp_active_rule_v1();
  if v_rule.rule_version is null then raise exception 'No active Community QMP rule version'; end if;
  v_month:=date_trunc('month',timezone('Asia/Manila',now()));
  v_start:=v_month at time zone 'Asia/Manila';
  v_end:=(v_month+interval '1 month') at time zone 'Asia/Manila';
  v_key:=to_char(v_month,'YYYY-MM');
  insert into private.buklod_community_settlement_periods(period_key,starts_at,ends_at,status,rule_version)
  values(v_key,v_start,v_end,'OPEN',v_rule.rule_version) on conflict(period_key) do nothing;
  select * into v_period from private.buklod_community_settlement_periods where period_key=v_key;
  return v_period;
end;
$function$;
CREATE OR REPLACE FUNCTION private.buklod_community_qmp_period_write_guard_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_period uuid;
  v_status text;
begin
  v_period:=case when tg_op='DELETE' then old.settlement_period_id
    else new.settlement_period_id end;
  select status into v_status
  from private.buklod_community_settlement_periods
  where id=v_period for share;
  if v_status in ('FINALIZED','PAYABLE','PAID','LOCKED') then
    raise exception 'QMP period is finalized: historical earning weights are immutable';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$function$;
create trigger fixture_period_guard_events before insert or update or delete on private.buklod_community_qmp_events for each row execute function private.buklod_community_qmp_period_write_guard_v1();
create trigger fixture_period_guard_accounts before insert or update or delete on private.buklod_community_qmp_accounts for each row execute function private.buklod_community_qmp_period_write_guard_v1();
insert into private.buklod_community_qmp_rule_versions(rule_version,status,effective_from,config,reason) values('synthetic-v1','ACTIVE',now()-interval '2 months','{"activation":{"event_recording_enabled":true}}','Synthetic test only');
