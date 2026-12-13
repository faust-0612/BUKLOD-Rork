-- Isolated database only: install the DEV daily preview, reconciliation and
-- disabled settlement candidate before running this transactional contract.
-- Never execute against production or enable the finance cutover.
BEGIN;
DO $test$
DECLARE v_role text; v_table text; v_signature text;
BEGIN
 FOR v_role IN SELECT unnest(ARRAY['anon','authenticated']) LOOP
  FOREACH v_table IN ARRAY ARRAY['private.buklod_pf_daily_weight_cutover_v1','private.buklod_pf_daily_weight_month_locks_v1'] LOOP
   IF has_table_privilege(v_role,v_table,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
    RAISE EXCEPTION 'Untrusted role % can access %',v_role,v_table;
   END IF;
  END LOOP;
  FOREACH v_signature IN ARRAY ARRAY['private.buklod_pf_daily_qmp_preview_v1(text)','private.buklod_pf_reconcile_daily_weights_v1(jsonb,numeric,bigint)','private.buklod_pf_lock_daily_weight_month_v1(text,uuid,bigint)'] LOOP
   IF has_function_privilege(v_role,v_signature,'EXECUTE') THEN
    RAISE EXCEPTION 'Untrusted role % can execute %',v_role,v_signature;
   END IF;
  END LOOP;
 END LOOP;
 IF EXISTS(SELECT 1 FROM private.buklod_pf_daily_weight_cutover_v1 WHERE enabled) THEN
  RAISE EXCEPTION 'DEV cutover must remain disabled';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='private.buklod_pf_daily_weight_month_locks_v1'::regclass AND tgname='buklod_daily_weight_lock_immutable' AND tgenabled IN ('O','A')) THEN
  RAISE EXCEPTION 'Month snapshot immutability guard missing';
 END IF;
END $test$;
ROLLBACK;
