-- DEV candidate: install only in an isolated database before coordinated rollout.
-- No cash creation, settlement or client-facing permissions. Existing v2 writer remains available.
CREATE TABLE IF NOT EXISTS private.buklod_admob_daily_report_batches_v1 (
 period_key text NOT NULL CHECK(period_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
 observed_at timestamptz NOT NULL,
 through_date date NOT NULL,
 source_reference text NOT NULL,
 days jsonb NOT NULL CHECK(jsonb_typeof(days)='array'),
 total_micros bigint NOT NULL CHECK(total_micros>=0),
 PRIMARY KEY(period_key,observed_at)
);
ALTER TABLE private.buklod_admob_daily_report_batches_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.buklod_admob_daily_report_batches_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION private.buklod_admob_batch_immutable_v1() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $guard$
BEGIN RAISE EXCEPTION 'AdMob batch history is immutable'; END
$guard$;
REVOKE ALL ON FUNCTION private.buklod_admob_batch_immutable_v1() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS buklod_admob_batch_immutable ON private.buklod_admob_daily_report_batches_v1;
CREATE TRIGGER buklod_admob_batch_immutable BEFORE UPDATE OR DELETE ON private.buklod_admob_daily_report_batches_v1
 FOR EACH ROW EXECUTE FUNCTION private.buklod_admob_batch_immutable_v1();

-- Pure input validator: missing rows are null, never inferred zero.
CREATE OR REPLACE FUNCTION private.buklod_validate_admob_batch_v1(p_start date,p_end date,p_days jsonb)
RETURNS TABLE(report_date date, earnings_micros bigint)
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path='' AS $validator$
BEGIN
 IF p_start IS NULL OR p_end IS NULL OR p_end<p_start OR p_end-p_start>30
  OR date_trunc('month',p_start::timestamp)::date<>p_start
  OR date_trunc('month',p_end::timestamp)::date<>p_start
  OR p_days IS NULL OR jsonb_typeof(p_days)<>'array' THEN
   RAISE EXCEPTION 'Invalid report range or payload';
 END IF;
 IF jsonb_array_length(p_days)<>p_end-p_start+1 THEN RAISE EXCEPTION 'Incomplete date coverage'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_days) x
  WHERE jsonb_typeof(x)<>'object' OR NOT (x ? 'reportDate' AND x ? 'earningsMicros')
    OR coalesce(x->>'reportDate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    OR (jsonb_typeof(x->'earningsMicros')<>'null' AND
        (jsonb_typeof(x->'earningsMicros')<>'string' OR coalesce(x->>'earningsMicros','') !~ '^[0-9]{1,16}$'))) THEN
  RAISE EXCEPTION 'Invalid report row';
 END IF;
 IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_days) x
   WHERE (x->>'reportDate')::date NOT BETWEEN p_start AND p_end)
  OR (SELECT count(DISTINCT (x->>'reportDate')::date) FROM jsonb_array_elements(p_days) x)<>p_end-p_start+1
  OR (SELECT coalesce(sum((x->>'earningsMicros')::numeric),0) FROM jsonb_array_elements(p_days) x)>1000000000000000::numeric THEN
  RAISE EXCEPTION 'Duplicate, out-of-range or excessive report';
 END IF;
 RETURN QUERY SELECT (x->>'reportDate')::date,(x->>'earningsMicros')::bigint
  FROM jsonb_array_elements(p_days) x ORDER BY 1;
END
$validator$;
REVOKE ALL ON FUNCTION private.buklod_validate_admob_batch_v1(date,date,jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.buklod_write_admob_report_batch_v1(
 p_period_key text,p_through_date date,p_days jsonb,p_source_reference text,
 p_reporting_time_zone text,p_observed_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $writer$
DECLARE v_start date; v_today date := (now() at time zone 'Asia/Manila')::date;
 v_month date := date_trunc('month',v_today::timestamp)::date;
 v_last private.buklod_admob_daily_report_batches_v1%rowtype;
 v_total bigint; v_missing bigint; v_snapshot_at timestamptz;
BEGIN
 IF coalesce((select auth.role()),'')<>'service_role' THEN RAISE EXCEPTION 'Trusted AdMob scheduler required'; END IF;
 IF coalesce(p_period_key,'') !~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
  OR p_reporting_time_zone IS DISTINCT FROM 'Asia/Manila'
  OR p_observed_at IS NULL OR p_observed_at>now()+interval '1 minute'
  OR p_observed_at<now()-interval '1 day'
  OR length(trim(coalesce(p_source_reference,''))) NOT BETWEEN 3 AND 240
  OR p_through_date IS NULL THEN RAISE EXCEPTION 'Invalid report identity'; END IF;
 v_start:=(p_period_key||'-01')::date;
 IF NOT ((v_start=v_month AND p_through_date=v_today)
   OR (v_start=(v_month-interval '1 month')::date AND p_through_date=v_month-1))
 THEN RAISE EXCEPTION 'Only current or immediately preceding complete month may refresh'; END IF;
 SELECT coalesce(sum(r.earnings_micros),0)::bigint,count(*) FILTER(WHERE r.earnings_micros IS NULL)
 INTO v_total,v_missing FROM private.buklod_validate_admob_batch_v1(v_start,p_through_date,p_days) r;
 -- Match canonical settlement lock ordering; never revise a finalized QMP period.
 PERFORM 1 FROM private.buklod_community_settlement_periods p WHERE p.period_key=p_period_key AND p.status='OPEN' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Open QMP period required'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(6149,pg_catalog.hashtext(p_period_key));
 SELECT * INTO v_last FROM private.buklod_admob_daily_report_batches_v1 b
 WHERE b.period_key=p_period_key ORDER BY b.observed_at DESC LIMIT 1;
 IF FOUND THEN
   IF v_last.observed_at>p_observed_at THEN RETURN jsonb_build_object('status','OLDER_REPORT_IGNORED','cash_credited',false); END IF;
   IF v_last.observed_at=p_observed_at THEN
     IF v_last.days IS DISTINCT FROM p_days OR v_last.source_reference IS DISTINCT FROM p_source_reference OR v_last.through_date IS DISTINCT FROM p_through_date
     THEN RAISE EXCEPTION 'Conflicting report replay'; END IF;
     RETURN jsonb_build_object('status','PRELIMINARY_ONLY','missing_days',v_missing,'cash_credited',false,'idempotent_replay',true);
   END IF;
 END IF;
 SELECT observed_at INTO v_snapshot_at FROM private.buklod_community_admob_estimate_snapshots WHERE period_key=p_period_key FOR UPDATE;
 IF v_snapshot_at>p_observed_at THEN RETURN jsonb_build_object('status','OLDER_REPORT_IGNORED','cash_credited',false); END IF;
 INSERT INTO private.buklod_admob_daily_report_batches_v1(period_key,observed_at,through_date,source_reference,days,total_micros)
 VALUES(p_period_key,p_observed_at,p_through_date,p_source_reference,p_days,v_total);
 -- A partial batch remains audit evidence; it cannot replace a complete monthly estimate with a fabricated zero.
 IF v_missing=0 THEN
   PERFORM public.admin_set_buklod_community_admob_estimate_v1(p_period_key,v_total::numeric/1000000,p_source_reference,'OFFICIAL_ADMOB_API',p_observed_at);
 END IF;
 INSERT INTO private.buklod_admob_daily_preview_v1(report_date,period_key,amount_minor,source_reference,reporting_time_zone,observed_at)
 SELECT r.report_date,p_period_key,round(r.earnings_micros::numeric/10000)::bigint,p_source_reference,'Asia/Manila',p_observed_at
 FROM private.buklod_validate_admob_batch_v1(v_start,p_through_date,p_days) r WHERE r.earnings_micros IS NOT NULL
 ON CONFLICT(report_date) DO UPDATE SET amount_minor=excluded.amount_minor,source_reference=excluded.source_reference,
 reporting_time_zone=excluded.reporting_time_zone,observed_at=excluded.observed_at
 WHERE private.buklod_admob_daily_preview_v1.observed_at<excluded.observed_at;
 RETURN jsonb_build_object('status','PRELIMINARY_ONLY','missing_days',v_missing,'cash_credited',false,'withdrawable',false);
END
$writer$;
REVOKE ALL ON FUNCTION public.buklod_write_admob_report_batch_v1(text,date,jsonb,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.buklod_write_admob_report_batch_v1(text,date,jsonb,text,text,timestamptz) TO service_role;

-- New calculator consumes only the latest complete report attempt, including explicit missing dates.
-- Never silently use the older per-day cache to fill missing data.
CREATE OR REPLACE FUNCTION private.buklod_latest_admob_report_days_v1(p_period_key text)
RETURNS TABLE(report_date date,earnings_micros bigint,observed_at timestamptz)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $reader$
 SELECT r.report_date,r.earnings_micros,b.observed_at
 FROM (SELECT * FROM private.buklod_admob_daily_report_batches_v1 x
   WHERE x.period_key=p_period_key ORDER BY x.observed_at DESC LIMIT 1) b
 CROSS JOIN LATERAL private.buklod_validate_admob_batch_v1((b.period_key||'-01')::date,b.through_date,b.days) r
$reader$;
REVOKE ALL ON FUNCTION private.buklod_latest_admob_report_days_v1(text) FROM PUBLIC,anon,authenticated,service_role;
