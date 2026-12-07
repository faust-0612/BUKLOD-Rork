-- STANDBY candidate only. Do not apply to the shared production database
-- before isolated QA and explicit backend release gate. Existing v1 unchanged.
begin;
create table if not exists private.buklod_ad_coverage_v2 (
  event_key text primary key check (length(event_key) between 12 and 100),
  received_at timestamptz not null default now(),
  placement_id text not null check (placement_id in ('new_home_first_view','profile_first_view','connect_personal_first_view','connect_community_first_view','public_wall_entry','organization_scope_home_first_view','organization_scope_home_mid_view','cluster_scope_home_first_view','cluster_scope_home_mid_view','cluster_command_first_view','cluster_command_mid_view','cluster_directory_first_view','org_wall_entry','cluster_wall_entry','scope_wall_entry','home_bottom_banner','home_generic','profile_generic','cluster_generic','bible_generic','devotion_generic','devotional_reflection_before_submit','learning_directory_banner','abaka_directory_banner','kl_chapter_directory_banner','special_events_directory_banner','academy_pathways_banner','community_post_detail_native','home_native_sponsored','profile_native_sponsored','connect_native_sponsored','connect_inbox_banner')),
  outcome text not null check (outcome in ('slot_seen','eligible','policy_blocked','sdk_pending','consent_blocked','offline','unit_missing','viewport_pending','cooldown')),
  runtime_version text not null check (length(runtime_version) between 1 and 80)
);
create index if not exists buklod_ad_coverage_v2_received_idx on private.buklod_ad_coverage_v2(received_at);
alter table private.buklod_ad_coverage_v2 enable row level security;
revoke all on private.buklod_ad_coverage_v2 from public, anon, authenticated, service_role;
-- Internal account-based abuse limiter only; telemetry table has no account ID.
create table if not exists private.buklod_ad_coverage_rate_v2 (
  account_id uuid primary key,
  bucket timestamptz not null,
  used integer not null check (used between 0 and 240)
);
alter table private.buklod_ad_coverage_rate_v2 enable row level security;
revoke all on private.buklod_ad_coverage_rate_v2 from public, anon, authenticated, service_role;
create index if not exists buklod_ad_coverage_rate_v2_bucket_idx on private.buklod_ad_coverage_rate_v2(bucket);
create or replace function public.record_buklod_ad_coverage_v2(p_events jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_hour timestamptz := date_trunc('hour', now());
  v_n integer;
  v_used integer;
  v_inserted integer;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if jsonb_typeof(p_events) is distinct from 'array' then raise exception 'Invalid event batch'; end if;
  v_n := jsonb_array_length(p_events);
  if v_n < 1 or v_n > 20 or octet_length(p_events::text) > 16000 then raise exception 'Invalid event batch size'; end if;
  if exists (select 1 from jsonb_array_elements(p_events) as e where
    jsonb_typeof(e) is distinct from 'object' or
    case when jsonb_typeof(e)='object' then e - array['event_key','placement_id','outcome','runtime_version'] <> '{}'::jsonb else true end or
    jsonb_typeof(e->'event_key') is distinct from 'string' or
    jsonb_typeof(e->'placement_id') is distinct from 'string' or
    jsonb_typeof(e->'outcome') is distinct from 'string' or
    jsonb_typeof(e->'runtime_version') is distinct from 'string' or
    coalesce(e->>'event_key','') !~ '^cov2-[a-z0-9]+-[a-z0-9]+-[a-z0-9]+$' or
    length(coalesce(e->>'event_key','')) > 100 or
    coalesce(e->>'placement_id','') not in ('new_home_first_view','profile_first_view','connect_personal_first_view','connect_community_first_view','public_wall_entry','organization_scope_home_first_view','organization_scope_home_mid_view','cluster_scope_home_first_view','cluster_scope_home_mid_view','cluster_command_first_view','cluster_command_mid_view','cluster_directory_first_view','org_wall_entry','cluster_wall_entry','scope_wall_entry','home_bottom_banner','home_generic','profile_generic','cluster_generic','bible_generic','devotion_generic','devotional_reflection_before_submit','learning_directory_banner','abaka_directory_banner','kl_chapter_directory_banner','special_events_directory_banner','academy_pathways_banner','community_post_detail_native','home_native_sponsored','profile_native_sponsored','connect_native_sponsored','connect_inbox_banner') or
    coalesce(e->>'outcome','') not in ('slot_seen','eligible','policy_blocked','sdk_pending','consent_blocked','offline','unit_missing','viewport_pending','cooldown') or
    coalesce(e->>'runtime_version','') !~ '^[A-Za-z0-9._+-]{1,80}$'
  ) then raise exception 'Invalid coverage event'; end if;
  insert into private.buklod_ad_coverage_rate_v2 as r(account_id,bucket,used)
    values(v_uid,v_hour,v_n)
    on conflict(account_id) do update set bucket=excluded.bucket,
      used=case when r.bucket=excluded.bucket then r.used+excluded.used else excluded.used end
    where r.bucket<>excluded.bucket or r.used+excluded.used<=240
    returning used into v_used;
  if v_used is null then return 0; end if;
  insert into private.buklod_ad_coverage_v2(event_key,placement_id,outcome,runtime_version)
    select e->>'event_key',e->>'placement_id',e->>'outcome',e->>'runtime_version'
      from jsonb_array_elements(p_events) as e
    on conflict(event_key) do nothing;
  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;
revoke all on function public.record_buklod_ad_coverage_v2(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.record_buklod_ad_coverage_v2(jsonb) to authenticated;
-- Maintenance is explicit and bounded. No cron is created or activated here.
create function private.buklod_prune_ad_coverage_v2(p_limit integer default 5000)
returns jsonb language plpgsql security invoker set search_path='' as $prune$
declare lim int:=greatest(1,least(coalesce(p_limit,5000),5000)); events int; limits int;
begin
 with expired as (
  select event_key from private.buklod_ad_coverage_v2 where received_at<now()-interval '30 days'
  order by received_at,event_key limit lim for update skip locked
 ) delete from private.buklod_ad_coverage_v2 e using expired x where e.event_key=x.event_key;
 get diagnostics events=row_count;
 with expired as (
  select account_id from private.buklod_ad_coverage_rate_v2 where bucket<now()-interval '48 hours'
  order by bucket,account_id limit lim for update skip locked
 ) delete from private.buklod_ad_coverage_rate_v2 r using expired x where r.account_id=x.account_id;
 get diagnostics limits=row_count;
 return jsonb_build_object('events',events,'limiter_rows',limits);
end $prune$;
revoke all on function private.buklod_prune_ad_coverage_v2(integer) from public,anon,authenticated,service_role;
commit;
-- Schedule this private bounded cleanup only under the approved operator role,
-- after isolated QA and explicit backend release gate. No v1 changes.
