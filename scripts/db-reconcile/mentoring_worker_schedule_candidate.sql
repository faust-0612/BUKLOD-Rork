-- Explicit RC-only registration after candidate installation. All switches stay disabled.
begin;
do $schedule$
begin
 if not exists(select 1 from pg_extension where extname='pg_cron') then raise exception 'pg_cron required'; end if;
 if not exists(select 1 from private.buklod_mentoring_dispatch_cutover_v1 where singleton and not enabled)
 or not exists(select 1 from private.buklod_mentoring_worker_cutover_v1 where singleton and not enabled)
 or not exists(select 1 from private.buklod_mentor_accountability_cutover_v1 where singleton and not enabled)
 then raise exception 'Disabled mentoring workers required before registration'; end if;
 perform cron.schedule('buklod-mentor-accountability-v1','*/15 * * * *','select public.buklod_reconcile_mentor_accountability_batch_v1(100)');
 perform cron.schedule('buklod-mentor-finalization-v1','2-59/5 * * * *','select public.buklod_finalize_mentoring_batch_v1(25)');
 perform cron.schedule('buklod-mentor-reward-dispatch-v1','4-59/5 * * * *','select public.buklod_dispatch_mentoring_rewards_v1(25)');
end; $schedule$;
commit;
-- Enable only after full isolated SQL, finance reversal, trusted evidence, runtime and RC verification.
