-- Isolated DB only: validate member RPC signature and grants after candidate install.
DO $test$
BEGIN
 IF has_function_privilege('anon','public.get_my_buklod_daily_earnings_v1(text)','EXECUTE')
 OR has_function_privilege('service_role','public.get_my_buklod_daily_earnings_v1(text)','EXECUTE')
 OR NOT has_function_privilege('authenticated','public.get_my_buklod_daily_earnings_v1(text)','EXECUTE')
 THEN RAISE EXCEPTION 'Invalid daily earnings ACL'; END IF;
 IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.proname='get_my_buklod_daily_earnings_v1')<>1
 THEN RAISE EXCEPTION 'Unexpected overload'; END IF;
END $test$;
