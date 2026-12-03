-- Explicit RC deployment step only: register the bounded job, leaving delivery DISABLED.
-- Never automatically activate or execute on production before the approved release gates.
begin;
do $scheduler$
begin
 if not exists(select 1 from pg_extension where extname='pg_cron') then raise exception 'pg_cron required'; end if;
 if to_regprocedure('public.buklod_dispatch_mentee_reminders_v1(integer)') is null then raise exception 'Reminder candidate must be installed first'; end if;
 if not exists(select 1 from private.buklod_mentee_reminder_cutover_v1 where singleton and not enabled) then raise exception 'Disabled reminder cutover required before scheduler registration'; end if;
 perform cron.schedule('buklod-mentee-reminders-v1','*/15 0-11 * * *','select public.buklod_dispatch_mentee_reminders_v1(25)');
end; $scheduler$;
commit;
-- After exact RC verification and separately authorized backend activation:
-- update private.buklod_mentee_reminder_cutover_v1 set enabled=true where singleton;
-- Rollback: set enabled=false first; cron.unschedule('buklod-mentee-reminders-v1') if needed.
