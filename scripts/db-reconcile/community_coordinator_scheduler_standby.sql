-- STANDBY ONLY: install separately after schema, finance and runtime review.
-- Named job, bounded private worker, no payment execution. Existing jobs untouched.
begin;
do $$
begin
 if not exists(select 1 from pg_catalog.pg_extension where extname='pg_cron') then raise exception 'pg_cron required'; end if;
 if to_regprocedure('buklod_ccs_private.process_signup_candidates(integer)') is null then raise exception 'CCS worker missing'; end if;
 if exists(select 1 from cron.job where jobname='buklod-ccs-enrollment-v1') then raise exception 'Existing CCS job: reconcile before install'; end if;
 if exists(select 1 from buklod_ccs_private.cash_activation where referral_enabled or territorial_enabled) then raise exception 'Install scheduler while activation flags disabled'; end if;
 perform cron.schedule('buklod-ccs-enrollment-v1','*/5 * * * *','select buklod_ccs_private.process_signup_candidates(100);');
end $$;
commit;
-- Worker is a no-op unless territorial_enabled is explicitly set.
-- Rollback: disable activation flags separately; unschedule only this named job.
