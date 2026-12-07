-- DEV candidate. Private calculation only. Never credits a cash ledger.
-- Inputs must be a frozen, reconciled monthly snapshot and verified funded user pool.
-- All weights expressed in unrounded numeric centavos; null person = no-QMP reserve.
CREATE OR REPLACE FUNCTION private.buklod_pf_reconcile_daily_weights_v1(
 p_weights jsonb,p_reserve_weight numeric,p_final_pool_centavos bigint
) RETURNS TABLE(person_id uuid,estimated_centavos numeric,final_centavos bigint)
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $function$
BEGIN
 IF p_weights IS NULL OR jsonb_typeof(p_weights)<>'array'
    OR p_reserve_weight IS NULL OR p_reserve_weight<0
    OR p_reserve_weight::text IN ('NaN','Infinity','-Infinity')
    OR p_final_pool_centavos IS NULL OR p_final_pool_centavos<0 THEN
   RAISE EXCEPTION 'Invalid reconciliation inputs';
 END IF;
 IF EXISTS (SELECT 1 FROM jsonb_to_recordset(p_weights) AS w(person_id uuid,estimated_centavos numeric)
   WHERE w.person_id IS NULL OR w.estimated_centavos IS NULL OR w.estimated_centavos<0
     OR w.estimated_centavos::text IN ('NaN','Infinity','-Infinity'))
 OR EXISTS (SELECT 1 FROM jsonb_to_recordset(p_weights) AS w(person_id uuid,estimated_centavos numeric)
   GROUP BY w.person_id HAVING count(*)>1) THEN
   RAISE EXCEPTION 'Invalid or duplicate financial identity weight';
 END IF;
 RETURN QUERY
 WITH input_weights AS (
   SELECT w.person_id,w.estimated_centavos FROM jsonb_to_recordset(p_weights)
      AS w(person_id uuid,estimated_centavos numeric)
 ), args AS (SELECT p_reserve_weight AS reserve_weight,p_final_pool_centavos AS final_pool)
  , buckets as (
 select w.person_id,w.estimated_centavos from input_weights w
 union all select null::uuid, reserve_weight from args
), totals as (
 select sum(b.estimated_centavos) as total from buckets b
), portions as (
 select b.person_id,b.estimated_centavos,t.total,a.final_pool,
   case when t.total>0 then div(final_pool::numeric*b.estimated_centavos,t.total)::bigint
     when b.person_id is null then final_pool else 0 end as base,
   case when t.total>0 then mod(final_pool::numeric*b.estimated_centavos,t.total) else 0 end as remainder
 from buckets b cross join totals t cross join args a
), ranked as (
 select *,sum(base) over() as base_total,
   row_number() over(order by p.remainder desc,p.person_id asc nulls last) as rn
 from portions p
)
select ranked.person_id,ranked.estimated_centavos,
 base+case when rn<=final_pool-base_total then 1 else 0 end as final_centavos
from ranked;
END
$function$;
REVOKE ALL ON FUNCTION private.buklod_pf_reconcile_daily_weights_v1(jsonb,numeric,bigint) FROM PUBLIC,anon,authenticated;

-- Calculate a closed-month candidate from the existing daily preview.
-- Deliberately rejects incomplete evidence; not a substitute for persisted snapshot.
CREATE OR REPLACE FUNCTION private.buklod_pf_closed_month_daily_reconciliation_preview_v1(
 p_period_key text,p_final_pool_centavos bigint
) RETURNS TABLE(person_id uuid,estimated_centavos numeric,final_centavos bigint)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $function$
DECLARE v_start date; v_end date; v_weights jsonb; v_reserve numeric;
 v_count bigint; v_bad bigint; v_held bigint;
BEGIN
 IF p_period_key IS NULL OR p_period_key !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN
   RAISE EXCEPTION 'Invalid month';
 END IF;
 v_start:= (p_period_key||'-01')::date;
 v_end:=(v_start+interval '1 month')::date;
 IF (now() at time zone 'Asia/Manila')::date<v_end THEN RAISE EXCEPTION 'Month is not closed'; END IF;
 SELECT count(*) INTO v_held FROM private.buklod_community_qmp_events e
 JOIN private.buklod_community_settlement_periods p ON p.id=e.settlement_period_id
 WHERE p.period_key=p_period_key AND e.state IN ('HELD','PENDING');
 IF v_held>0 THEN RAISE EXCEPTION 'Pending QMP evidence'; END IF;
 WITH daily AS MATERIALIZED (SELECT * FROM private.buklod_pf_daily_qmp_preview_v1(p_period_key)),
 coverage AS (
   SELECT count(DISTINCT d.activity_date) AS n,
     count(*) FILTER (WHERE d.status NOT IN ('PRELIMINARY_CLOSED_DAY','NO_QUALIFIED_QMP')
       OR d.pool_centavos IS NULL OR d.pool_centavos<0
       OR (d.status='PRELIMINARY_CLOSED_DAY' AND d.estimated_share_centavos IS NULL)) AS bad,
     coalesce(sum(d.pool_centavos) FILTER (WHERE d.status='NO_QUALIFIED_QMP' AND d.person_id IS NULL),0) AS reserve
   FROM daily d
 ), weights AS (
   SELECT d.person_id,sum(d.estimated_share_centavos) AS estimated_centavos
   FROM daily d WHERE d.person_id IS NOT NULL GROUP BY d.person_id
 )
 SELECT c.n,c.bad,c.reserve,coalesce((SELECT jsonb_agg(to_jsonb(w) ORDER BY w.person_id) FROM weights w),'[]'::jsonb)
 INTO v_count,v_bad,v_reserve,v_weights FROM coverage c;
 IF v_count<>v_end-v_start OR v_bad<>0 THEN RAISE EXCEPTION 'Incomplete or unreconciled daily evidence'; END IF;
 RETURN QUERY SELECT r.person_id,r.estimated_centavos,r.final_centavos
 FROM private.buklod_pf_reconcile_daily_weights_v1(v_weights,v_reserve,p_final_pool_centavos) r;
END
$function$;
REVOKE ALL ON FUNCTION private.buklod_pf_closed_month_daily_reconciliation_preview_v1(text,bigint) FROM PUBLIC,anon,authenticated;
