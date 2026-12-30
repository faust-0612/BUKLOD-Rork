set local lock_timeout='3s';
create table private.buklod_ad_operational_daily_v1(
 bucket_date date not null, placement_id text not null, provider text not null,
 platform text not null,event_type text not null,error_category text not null,
 event_count bigint not null check(event_count>=0),source_rows bigint not null check(source_rows>0),
 primary key(bucket_date,placement_id,provider,platform,event_type,error_category)
);
alter table private.buklod_ad_operational_daily_v1 enable row level security;
revoke all on private.buklod_ad_operational_daily_v1 from public,anon,authenticated;
create function private.buklod_ad_operational_rollup_v1() returns bigint
language plpgsql security invoker set search_path='' as $rollup$
declare v_removed bigint; v_groups bigint;
begin
 perform pg_advisory_xact_lock(129381,28814);
 with removed as (
  delete from private.buklod_ad_operational_events
  where received_at<now()-interval '14 days' and occurred_at<date_trunc('day',now()-interval '14 days','UTC')
  returning occurred_at,placement_id,provider,platform,event_type,error_category,event_count
 ), grouped as (
  select (occurred_at at time zone 'UTC')::date bucket_date,placement_id,provider,platform,event_type,
   coalesce(error_category,'') error_category,sum(event_count)::bigint event_count,count(*)::bigint source_rows
  from removed group by 1,2,3,4,5,6
 ), written as (
  insert into private.buklod_ad_operational_daily_v1 as existing
  select * from grouped
  on conflict(bucket_date,placement_id,provider,platform,event_type,error_category)
  do update set event_count=existing.event_count+excluded.event_count,source_rows=existing.source_rows+excluded.source_rows
  returning 1
 )
 select (select count(*) from removed),(select count(*) from written) into v_removed,v_groups;
 return v_removed;
end $rollup$;
revoke all on function private.buklod_ad_operational_rollup_v1() from public,anon,authenticated;
create function private.buklod_ad_operational_recent_guard_v1() returns trigger
language plpgsql security invoker set search_path='' as $guard$
begin
 if new.occurred_at < date_trunc('day',now()-interval '14 days','UTC') then return null; end if;
 return new;
end $guard$;
revoke all on function private.buklod_ad_operational_recent_guard_v1() from public,anon,authenticated;
create trigger buklod_ad_operational_recent_guard_v1 before insert on private.buklod_ad_operational_events
for each row execute function private.buklod_ad_operational_recent_guard_v1();
CREATE OR REPLACE FUNCTION public.admin_get_buklod_ad_health_v1(p_since timestamp with time zone DEFAULT (now() - '24:00:00'::interval))
 RETURNS TABLE(placement_id text, provider text, platform text, requests bigint, loaded bigint, rendered bigint, impressions bigint, failures bigint, show_rate_pct numeric, request_to_impression_pct numeric, legacy_traffic boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not public.buklod_is_system_admin() then
    raise exception 'System Admin access required';
  end if;

  return query
  select
    e.placement_id,
    e.provider,
    e.platform,
    coalesce(sum(e.event_count) filter(where e.event_type='ad_request'),0)::bigint,
    coalesce(sum(e.event_count) filter(where e.event_type='ad_loaded'),0)::bigint,
    coalesce(sum(e.event_count) filter(where e.event_type='ad_rendered'),0)::bigint,
    coalesce(sum(e.event_count) filter(where e.event_type='ad_impression'),0)::bigint,
    coalesce(sum(e.event_count) filter(where e.event_type='ad_failed'),0)::bigint,
    round(
      case
        when coalesce(sum(e.event_count) filter(where e.event_type='ad_loaded'),0)=0
          then 0
        else 100.0*
          coalesce(sum(e.event_count) filter(where e.event_type='ad_impression'),0)/
          sum(e.event_count) filter(where e.event_type='ad_loaded')
      end,
      2
    ),
    round(
      case
        when coalesce(sum(e.event_count) filter(where e.event_type='ad_request'),0)=0
          then 0
        else 100.0*
          coalesce(sum(e.event_count) filter(where e.event_type='ad_impression'),0)/
          sum(e.event_count) filter(where e.event_type='ad_request')
      end,
      2
    ),
    e.placement_id='legacy_home_banner'
  from (
    select d.placement_id,d.provider,d.platform,d.event_type,d.event_count::bigint
    from private.buklod_ad_operational_events d
    where d.occurred_at>=coalesce(p_since,now()-interval '24 hours')
    union all
    select d.placement_id,d.provider,d.platform,d.event_type,d.event_count
    from private.buklod_ad_operational_daily_v1 d
    where d.bucket_date >= (coalesce(p_since,now()-interval '24 hours') at time zone 'UTC')::date
  ) e
  group by e.placement_id,e.provider,e.platform
  order by e.placement_id,e.provider,e.platform;
end
$function$;
do $schedule$
declare j record;
begin
 select jobid,command into strict j from cron.job where jobname='buklod-disposable-retention-daily-v1' and active;
 if position('private.buklod_ad_operational_rollup_v1()' in j.command)=0 then
  perform cron.alter_job(j.jobid,command:=j.command||E'\nselect private.buklod_ad_operational_rollup_v1();\n');
 end if;
end $schedule$;
