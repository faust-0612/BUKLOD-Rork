-- DEV candidate only; not an applied migration. No cash or settlement writes.
-- Gross AdMob estimates are provisional, not final eligible revenue.
-- Daily shares are independent of later dates, but corrections remain possible.
CREATE OR REPLACE FUNCTION private.buklod_pf_daily_qmp_preview_v1(p_period_key text)
RETURNS TABLE(activity_date date, person_id uuid, personal_qmp bigint,total_qmp bigint,
 reported_revenue_centavos bigint,pool_centavos numeric,estimated_share_centavos numeric,
 observed_at timestamptz,status text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $function$
with period as (
  select id, starts_at, ends_at, period_key from private.buklod_community_settlement_periods
  where period_key=p_period_key and status='OPEN'
), days as (
  select p.id, p.period_key, d::date as activity_date
  from period p cross join lateral generate_series(
    (p.starts_at at time zone 'Asia/Manila')::date::timestamp,
    least((p.ends_at at time zone 'Asia/Manila')::date-1,
      (now() at time zone 'Asia/Manila')::date)::timestamp, interval '1 day') d
), source_events as (
  select e.user_id, (e.created_at at time zone 'Asia/Manila')::date as activity_date,
    sum(e.total_qmp)::bigint as qmp
  from private.buklod_community_qmp_events e join period p on p.id=e.settlement_period_id
  where e.state='QUALIFIED' and e.qualification_state='QUALIFIED' and e.total_qmp>0
    and e.created_at>=p.starts_at and e.created_at<p.ends_at
    and not private.buklod_is_platform_official_v1(e.user_id)
  group by 1,2
), source_eligible as (
  select e.* from source_events e join public.profiles pr on pr.id=e.user_id
  where pr.is_active=true and pr.user_deactivated_at is null
), mapped as (
  select e.activity_date,l.person_id,sum(e.qmp)::bigint as qmp
  from source_eligible e join private.buklod_pf_user_links l on l.user_id=e.user_id
  join private.buklod_pf_persons p on p.person_id=l.person_id and p.risk_status='CLEAR'
  join public.profiles pr on pr.id=p.current_user_id and pr.is_active=true and pr.user_deactivated_at is null
  where not private.buklod_is_platform_official_v1(p.current_user_id)
  group by 1,2
), eligible_totals as (
  select activity_date,sum(qmp)::bigint qmp from source_eligible group by 1
), mapped_totals as (
  select activity_date,sum(qmp)::bigint qmp from mapped group by 1
), monthly_event as (
  select user_id,sum(qmp)::bigint qmp from source_events group by 1
), monthly_account as (
  select a.user_id,a.qualified_qmp qmp from private.buklod_community_qmp_accounts a
  join period p on p.id=a.settlement_period_id
  where a.qualified_qmp>0 and not private.buklod_is_platform_official_v1(a.user_id)
), reconciliation as (
  select count(*) filter(where coalesce(e.qmp,0)<>coalesce(a.qmp,0)) as mismatches
  from monthly_event e full join monthly_account a using(user_id)
), evidence_holds as (
 select private.buklod_faith_qmp_evidence_holds_v1(p_period_key) as n,
 private.buklod_faith_qmp_dispatch_holds_v1(p_period_key) as pending
), day_data as (
  select d.activity_date, coalesce(t.qmp,0)::bigint as total_qmp,
    case when r.earnings_micros>=0 then round(r.earnings_micros::numeric/10000)::bigint end as reported_revenue_centavos,
    case when r.earnings_micros>=0 then r.earnings_micros::numeric * cfg.user_pool_bps / 100000000 end as pool_centavos,
    r.observed_at,
    case when h.n<>0 then 'SOURCE_EVIDENCE_REVIEW_REQUIRED'
      when h.pending<>0 then 'SOURCE_DISPATCH_REVIEW_REQUIRED'
      when rec.mismatches<>0 then 'QMP_LEDGER_MISMATCH'
      when coalesce(s.qmp,0)<>coalesce(t.qmp,0) then 'IDENTITY_REVIEW_REQUIRED'
      when r.report_date is null or r.earnings_micros is null or r.earnings_micros<0 then 'MISSING_OR_INVALID_REPORT'
      when coalesce(t.qmp,0)=0 then 'NO_QUALIFIED_QMP'
      when d.activity_date=(now() at time zone 'Asia/Manila')::date then 'PRELIMINARY_TODAY'
      else 'PRELIMINARY_CLOSED_DAY' end as status
  from days d
  cross join reconciliation rec
  cross join evidence_holds h
  join private.buklod_pf_config cfg on cfg.singleton=true
  left join private.buklod_latest_admob_report_days_v1(p_period_key) r on r.report_date=d.activity_date
  left join eligible_totals s on s.activity_date=d.activity_date
  left join mapped_totals t on t.activity_date=d.activity_date
)
select d.activity_date, m.person_id, coalesce(m.qmp,0)::bigint as personal_qmp, d.total_qmp,
  d.reported_revenue_centavos,d.pool_centavos,
  case when d.status in ('PRELIMINARY_TODAY','PRELIMINARY_CLOSED_DAY')
    then d.pool_centavos*m.qmp/nullif(d.total_qmp,0) end as estimated_share_centavos,
  d.observed_at,d.status
from day_data d left join mapped m on m.activity_date=d.activity_date
$function$;
REVOKE ALL ON FUNCTION private.buklod_pf_daily_qmp_preview_v1(text) FROM PUBLIC, anon, authenticated;
