-- Run in isolated database after batch candidate. Pure validator fixture and actual ACL assertions.
DO $test$
DECLARE v_values bigint[]; rejected boolean;
BEGIN
 SELECT array_agg(earnings_micros ORDER BY report_date) INTO v_values
 FROM private.buklod_validate_admob_batch_v1('2026-12-01','2026-12-03',
 '[{"reportDate":"2026-12-01","earningsMicros":"12345"},{"reportDate":"2026-12-02","earningsMicros":null},{"reportDate":"2026-12-03","earningsMicros":"0"}]');
 IF v_values IS DISTINCT FROM ARRAY[12345,NULL,0]::bigint[] THEN RAISE EXCEPTION 'Missing/zero or micros precision lost'; END IF;
 FOR rejected IN SELECT false LOOP
   BEGIN PERFORM private.buklod_validate_admob_batch_v1('2026-12-01','2026-12-02','[{"reportDate":"2026-12-01","earningsMicros":"0"},{"reportDate":"2026-12-01","earningsMicros":"1"}]');
   EXCEPTION WHEN raise_exception THEN rejected:=true; END;
   IF NOT rejected THEN RAISE EXCEPTION 'Duplicate date accepted'; END IF;
 END LOOP;
 rejected:=false;
 BEGIN PERFORM private.buklod_validate_admob_batch_v1('2026-12-01','2026-12-01','[{"reportDate":"2026-12-01","earningsMicros":"-1"}]');
 EXCEPTION WHEN raise_exception THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'Negative revenue accepted'; END IF;
 IF has_function_privilege('anon','public.buklod_write_admob_report_batch_v1(text,date,jsonb,text,text,timestamptz)','EXECUTE')
 OR has_function_privilege('authenticated','public.buklod_write_admob_report_batch_v1(text,date,jsonb,text,text,timestamptz)','EXECUTE')
 OR NOT has_function_privilege('service_role','public.buklod_write_admob_report_batch_v1(text,date,jsonb,text,text,timestamptz)','EXECUTE')
 OR has_table_privilege('authenticated','private.buklod_admob_daily_report_batches_v1','SELECT')
 THEN RAISE EXCEPTION 'Unexpected batch ACL'; END IF;
END $test$;

-- The coordinated isolated fixture additionally exercises actual writer replay and transaction rollback.
