-- Verify the private fast path, unchanged schedule, and idle behavior.
begin;
do $test$
declare f oid := 'private.buklod_living_dispatch_batch_v1(integer,integer)'::regprocedure;
begin
 if has_function_privilege('anon',f,'EXECUTE') or has_function_privilege('authenticated',f,'EXECUTE') then
   raise exception 'Idle worker must remain private';
 end if;
 if not exists(select 1 from pg_proc where oid=f and prosecdef and proconfig @> array['search_path=""']::text[]) then
   raise exception 'Existing hardened execution context changed';
 end if;
 if position('exit when not exists' in lower(pg_get_functiondef(f)))=0 then
   raise exception 'Idle queue fast path not installed';
 end if;
 if not exists(select 1 from cron.job where jobname='buklod-living-greetings-dispatch-v1' and active and schedule='* * * * *') then
   raise exception 'Greeting dispatch cadence changed';
 end if;
 if not exists(select 1 from private.buklod_living_greeting_events_v1 where completed_at is null) then
   if private.buklod_living_dispatch_batch_v1(6,100) <> 0 then
     raise exception 'Empty queue must return zero';
   end if;
 end if;
end $test$;
rollback;
