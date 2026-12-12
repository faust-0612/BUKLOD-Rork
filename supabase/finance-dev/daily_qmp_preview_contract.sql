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
