create or replace function private.buklod_living_dispatch_batch_v1(
 p_iterations integer default 6, p_recipients_per_iteration integer default 100
) returns integer language plpgsql security definer set search_path='' as $function$
declare
 v_i integer;
 v_total integer := 0;
begin
 for v_i in 1..least(greatest(coalesce(p_iterations,1),1),6) loop
   -- Indexed, read-only fast path; keep the original delivery cadence and batch capacity.
   -- Completed/expired events are still processed by the existing worker when pending.
   exit when not exists (
     select 1 from private.buklod_living_greeting_events_v1 where completed_at is null
   );
   v_total := v_total + private.buklod_living_dispatch_greetings_v1(
     least(greatest(coalesce(p_recipients_per_iteration,100),1),100)
   );
 end loop;
 return v_total;
end;
$function$;
