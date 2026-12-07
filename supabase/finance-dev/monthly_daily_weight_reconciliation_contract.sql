-- Install DEV SQL in isolated PostgreSQL before running. No cash writes.
DO $test$ DECLARE got bigint[]; BEGIN
 SELECT array_agg(r.final_centavos ORDER BY r.person_id NULLS LAST) INTO got
 FROM private.buklod_pf_reconcile_daily_weights_v1('[{"person_id":"00000000-0000-4000-8000-000000000001","estimated_centavos":50000},{"person_id":"00000000-0000-4000-8000-000000000002","estimated_centavos":30000},{"person_id":"00000000-0000-4000-8000-000000000003","estimated_centavos":20000},{"person_id":"00000000-0000-4000-8000-000000000004","estimated_centavos":10000}]'::jsonb,0,100000) r;
 IF got IS DISTINCT FROM ARRAY[45455,27273,18182,9090,0]::bigint[] THEN RAISE EXCEPTION 'Failed: downward'; END IF;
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
