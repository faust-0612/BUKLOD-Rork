-- Install DEV SQL in isolated PostgreSQL before running. No cash writes.
DO $test$ DECLARE got bigint[]; BEGIN
 SELECT array_agg(r.final_centavos ORDER BY r.person_id NULLS LAST) INTO got
 FROM private.buklod_pf_reconcile_daily_weights_v1('[{"person_id":"00000000-0000-4000-8000-000000000001","estimated_centavos":50000},{"person_id":"00000000-0000-4000-8000-000000000002","estimated_centavos":30000},{"person_id":"00000000-0000-4000-8000-000000000003","estimated_centavos":20000},{"person_id":"00000000-0000-4000-8000-000000000004","estimated_centavos":10000}]'::jsonb,0,100000) r;
 IF got IS DISTINCT FROM ARRAY[45454,27273,18182,9091,0]::bigint[] THEN RAISE EXCEPTION 'Failed: downward'; END IF;
 SELECT array_agg(r.final_centavos ORDER BY r.person_id NULLS LAST) INTO got
 FROM private.buklod_pf_reconcile_daily_weights_v1('[{"person_id":"00000000-0000-4000-8000-000000000001","estimated_centavos":50000},{"person_id":"00000000-0000-4000-8000-000000000002","estimated_centavos":30000},{"person_id":"00000000-0000-4000-8000-000000000003","estimated_centavos":20000},{"person_id":"00000000-0000-4000-8000-000000000004","estimated_centavos":10000}]'::jsonb,0,121000) r;
 IF got IS DISTINCT FROM ARRAY[55000,33000,22000,11000,0]::bigint[] THEN RAISE EXCEPTION 'Failed: upward'; END IF;
 SELECT array_agg(r.final_centavos ORDER BY r.person_id NULLS LAST) INTO got
 FROM private.buklod_pf_reconcile_daily_weights_v1('[{"person_id":"00000000-0000-4000-8000-000000000001","estimated_centavos":50000},{"person_id":"00000000-0000-4000-8000-000000000002","estimated_centavos":30000}]'::jsonb,0,0) r;
 IF got IS DISTINCT FROM ARRAY[0,0,0]::bigint[] THEN RAISE EXCEPTION 'Failed: zero funded'; END IF;
 SELECT array_agg(r.final_centavos ORDER BY r.person_id NULLS LAST) INTO got
 FROM private.buklod_pf_reconcile_daily_weights_v1('[{"person_id":"00000000-0000-4000-8000-000000000001","estimated_centavos":0},{"person_id":"00000000-0000-4000-8000-000000000002","estimated_centavos":0}]'::jsonb,0,100000) r;
 IF got IS DISTINCT FROM ARRAY[0,0,100000]::bigint[] THEN RAISE EXCEPTION 'Failed: no estimates'; END IF;
 SELECT array_agg(r.final_centavos ORDER BY r.person_id NULLS LAST) INTO got
 FROM private.buklod_pf_reconcile_daily_weights_v1('[{"person_id":"00000000-0000-4000-8000-000000000001","estimated_centavos":100},{"person_id":"00000000-0000-4000-8000-000000000002","estimated_centavos":300}]'::jsonb,100,1000) r;
 IF got IS DISTINCT FROM ARRAY[200,600,200]::bigint[] THEN RAISE EXCEPTION 'Failed: no QMP reserve'; END IF;
 SELECT array_agg(r.final_centavos ORDER BY r.person_id NULLS LAST) INTO got
 FROM private.buklod_pf_reconcile_daily_weights_v1('[{"person_id":"00000000-0000-4000-8000-000000000001","estimated_centavos":0.25},{"person_id":"00000000-0000-4000-8000-000000000002","estimated_centavos":0.25},{"person_id":"00000000-0000-4000-8000-000000000003","estimated_centavos":0.25}]'::jsonb,0.25,3) r;
 IF got IS DISTINCT FROM ARRAY[1,1,1,0]::bigint[] THEN RAISE EXCEPTION 'Failed: fractional and tie'; END IF;
 SELECT array_agg(r.final_centavos ORDER BY r.person_id NULLS LAST) INTO got
 FROM private.buklod_pf_reconcile_daily_weights_v1('[{"person_id":"00000000-0000-4000-8000-000000000001","estimated_centavos":1},{"person_id":"00000000-0000-4000-8000-000000000002","estimated_centavos":1},{"person_id":"00000000-0000-4000-8000-000000000003","estimated_centavos":1}]'::jsonb,0,1) r;
 IF got IS DISTINCT FROM ARRAY[1,0,0,0]::bigint[] THEN RAISE EXCEPTION 'Failed: tiny pool'; END IF;
 IF has_function_privilege('authenticated','private.buklod_pf_reconcile_daily_weights_v1(jsonb,numeric,bigint)','EXECUTE')
 OR has_function_privilege('anon','private.buklod_pf_reconcile_daily_weights_v1(jsonb,numeric,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'Financial reconciliation exposed'; END IF;
 BEGIN
 PERFORM private.buklod_pf_reconcile_daily_weights_v1('[{"person_id":"00000000-0000-4000-8000-000000000001","estimated_centavos":1},{"person_id":"00000000-0000-4000-8000-000000000001","estimated_centavos":2}]',0,100);
 RAISE EXCEPTION USING ERRCODE='ZX001', MESSAGE='Duplicate weight accepted';
 EXCEPTION WHEN raise_exception THEN NULL; END;
END $test$;

-- Validate daily preview contract in a disposable database with the DEV candidate installed.
-- Run after installing the DEV candidate in an isolated DB with fixtures.
-- This query is also safe for read-only aggregate validation against an open month.
DO $test$
DECLARE k text:=to_char(now() at time zone 'Asia/Manila','YYYY-MM');
BEGIN
 IF EXISTS (select 1 from private.buklod_pf_daily_qmp_preview_v1(k)
   where estimated_share_centavos<0 or personal_qmp>total_qmp
   or (status not in ('PRELIMINARY_TODAY','PRELIMINARY_CLOSED_DAY') and estimated_share_centavos is not null))
 THEN RAISE EXCEPTION 'Unsafe daily preview'; END IF;
 IF EXISTS (select activity_date from private.buklod_pf_daily_qmp_preview_v1(k)
   where status in ('PRELIMINARY_TODAY','PRELIMINARY_CLOSED_DAY')
   group by activity_date having abs(sum(estimated_share_centavos)-max(pool_centavos))>0.000001)
 THEN RAISE EXCEPTION 'Daily pool does not reconcile'; END IF;
 IF has_function_privilege('authenticated','private.buklod_pf_daily_qmp_preview_v1(text)','EXECUTE')
 OR has_function_privilege('anon','private.buklod_pf_daily_qmp_preview_v1(text)','EXECUTE')
 THEN RAISE EXCEPTION 'Private per-person data exposed'; END IF;
END $test$;

-- Reject invalid negative, missing and malformed weight inputs, using distinct SQLSTATE for test failure.
DO $invalid$ DECLARE rejected boolean; BEGIN
 rejected:=false;
 BEGIN PERFORM private.buklod_pf_reconcile_daily_weights_v1('[]'::jsonb,-1,10); EXCEPTION WHEN raise_exception THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'Negative reserve accepted'; END IF;
 rejected:=false;
 BEGIN PERFORM private.buklod_pf_reconcile_daily_weights_v1('[]'::jsonb,0,-10); EXCEPTION WHEN raise_exception THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'Negative pool accepted'; END IF;
 rejected:=false;
 BEGIN PERFORM private.buklod_pf_reconcile_daily_weights_v1('{}'::jsonb,0,10); EXCEPTION WHEN raise_exception THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'Non-array weights accepted'; END IF;
 IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='private' AND p.proname IN ('buklod_pf_reconcile_daily_weights_v1','buklod_pf_daily_qmp_preview_v1','buklod_pf_closed_month_daily_reconciliation_preview_v1','buklod_pf_lock_daily_weight_month_v1') AND (pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE') OR pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE'))) THEN RAISE EXCEPTION 'Internal finance function exposed'; END IF;
END $invalid$;
