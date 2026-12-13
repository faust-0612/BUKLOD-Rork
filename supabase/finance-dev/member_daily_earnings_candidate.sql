-- DEV only. Install after the daily preview and settlement cutover config.
-- No caller-selected identity; no QMP values, other member shares, raw revenue or pool weights.
CREATE OR REPLACE FUNCTION public.get_my_buklod_daily_earnings_v1(p_period_key text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $member$
DECLARE v_actor uuid:=auth.uid(); v_person uuid; v_month text:=to_char(now() at time zone 'Asia/Manila','YYYY-MM');
 v_previous text:=to_char((now() at time zone 'Asia/Manila')-interval '1 month','YYYY-MM');
 v_key text:=coalesce(p_period_key,v_month); v_days jsonb; v_start date; v_end date;
 v_sum numeric; v_missing bigint; v_count bigint;
BEGIN
 IF v_actor IS NULL OR coalesce(auth.role(),'')<>'authenticated' THEN RAISE EXCEPTION 'Authentication required'; END IF;
 IF v_key NOT IN (v_month,v_previous) THEN RAISE EXCEPTION 'Period not supported'; END IF;
 IF NOT EXISTS(SELECT 1 FROM private.buklod_pf_daily_weight_cutover_v1 c WHERE c.singleton AND c.enabled AND v_key>=c.first_period_key)
 THEN RETURN jsonb_build_object('status','NOT_ACTIVE','period_key',v_key,'withdrawable',false); END IF;
 SELECT p.person_id INTO v_person FROM private.buklod_pf_persons p
 JOIN public.profiles pr ON pr.id=p.current_user_id
 WHERE p.current_user_id=v_actor AND p.risk_status='CLEAR' AND pr.is_active=true AND pr.user_deactivated_at IS NULL
 AND NOT private.buklod_is_platform_official_v1(v_actor)
 AND EXISTS(SELECT 1 FROM private.buklod_pf_user_links l WHERE l.user_id=v_actor AND l.person_id=p.person_id);
 IF v_person IS NULL THEN RETURN jsonb_build_object('status','UNAVAILABLE','period_key',v_key,'withdrawable',false); END IF;
 IF NOT EXISTS(SELECT 1 FROM private.buklod_community_settlement_periods p WHERE p.period_key=v_key AND p.status='OPEN')
 THEN RETURN jsonb_build_object('status','UNAVAILABLE','period_key',v_key,'withdrawable',false); END IF;
 v_start:=(v_key||'-01')::date;
 v_end:=least((v_start+interval '1 month')::date-1,(now() at time zone 'Asia/Manila')::date);
 WITH daily AS MATERIALIZED (SELECT * FROM private.buklod_pf_daily_qmp_preview_v1(v_key)),
 day_values AS (
   SELECT d.activity_date,
    CASE WHEN bool_and(d.status IN ('PRELIMINARY_TODAY','PRELIMINARY_CLOSED_DAY','NO_QUALIFIED_QMP'))
       THEN coalesce(sum(d.estimated_share_centavos) FILTER(WHERE d.person_id=v_person),0) END AS estimate,
    CASE WHEN bool_and(d.status IN ('PRELIMINARY_TODAY','PRELIMINARY_CLOSED_DAY','NO_QUALIFIED_QMP'))
       THEN 'PRELIMINARY' ELSE 'UNAVAILABLE' END AS status
   FROM daily d GROUP BY d.activity_date
 ), complete AS (
   SELECT g.day::date activity_date,d.estimate,coalesce(d.status,'UNAVAILABLE') status
   FROM generate_series(v_start::timestamp,v_end::timestamp,interval '1 day') g(day)
   LEFT JOIN day_values d ON d.activity_date=g.day::date
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object('date',activity_date,'estimated_minor',
    CASE WHEN estimate IS NOT NULL THEN round(estimate)::bigint END,'status',status) ORDER BY activity_date),'[]'::jsonb),
    sum(estimate),count(*) FILTER(WHERE estimate IS NULL),count(*)
 INTO v_days,v_sum,v_missing,v_count FROM complete;
 RETURN jsonb_build_object('status',CASE WHEN v_missing=0 AND v_count>0 THEN 'PRELIMINARY' ELSE 'PARTIAL' END,
   'period_key',v_key,'days',v_days,'estimated_total_minor',CASE WHEN v_missing=0 AND v_count>0 THEN round(v_sum)::bigint END,
   'withdrawable',false);
END $member$;
REVOKE ALL ON FUNCTION public.get_my_buklod_daily_earnings_v1(text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.get_my_buklod_daily_earnings_v1(text) TO authenticated;
