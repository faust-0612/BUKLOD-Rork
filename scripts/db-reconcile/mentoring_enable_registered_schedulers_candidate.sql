-- Review candidate for the four existing MAIN cron jobs.
-- Run only after the corresponding worker cutovers and provider canaries are verified.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, public;

DO $enable$
DECLARE
  expected record;
  job cron.job%ROWTYPE;
  worker_enabled boolean;
  worker_oid oid;
  cutover_table regclass;
BEGIN
  FOR expected IN
    SELECT * FROM (VALUES
      ('buklod-mentee-reminders-v1', '*/15 0-11 * * *',
       'select public.buklod_dispatch_mentee_reminders_v1(25)',
       'public.buklod_dispatch_mentee_reminders_v1(integer)', '8735f3ac59ed673f2d861aab8b52225d',
       'private.buklod_mentee_reminder_cutover_v1'),
      ('buklod-mentor-accountability-v1', '*/15 * * * *',
       'select public.buklod_reconcile_mentor_accountability_batch_v1(100)',
       'public.buklod_reconcile_mentor_accountability_batch_v1(integer)', '837a669e631e52bd9b1d034ee020f6e8',
       'private.buklod_mentor_accountability_cutover_v1'),
      ('buklod-mentor-finalization-v1', '2-59/5 * * * *',
       'select public.buklod_finalize_mentoring_batch_v1(25)',
       'public.buklod_finalize_mentoring_batch_v1(integer)', 'bb224fde9df286b5ee1338ebff501fae',
       'private.buklod_mentoring_worker_cutover_v1'),
      ('buklod-mentor-reward-dispatch-v1', '4-59/5 * * * *',
       'select public.buklod_dispatch_mentoring_rewards_v1(25)',
       'public.buklod_dispatch_mentoring_rewards_v1(integer)', '80aa24025384a5f934328de81e12ee37',
       'private.buklod_mentoring_dispatch_cutover_v1')
    ) AS v(jobname, schedule, command, worker, fingerprint, cutover)
  LOOP
    cutover_table := to_regclass(expected.cutover);
    IF cutover_table IS NULL THEN
      RAISE EXCEPTION 'Mentoring scheduler is missing its worker cutover: %', expected.jobname;
    END IF;
    EXECUTE format('SELECT enabled FROM %s WHERE singleton FOR UPDATE', cutover_table)
      INTO worker_enabled;
    IF worker_enabled IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Mentoring scheduler requires its verified worker cutover: %', expected.jobname;
    END IF;

    SELECT * INTO STRICT job FROM cron.job WHERE jobname = expected.jobname FOR UPDATE;
    IF job.active IS DISTINCT FROM false
       OR job.database IS DISTINCT FROM current_database()
       OR job.schedule IS DISTINCT FROM expected.schedule
       OR job.command IS DISTINCT FROM expected.command THEN
      RAISE EXCEPTION 'Mentoring scheduler differs from the reviewed standby registration: %', expected.jobname;
    END IF;

    worker_oid := to_regprocedure(expected.worker);
    IF md5(pg_get_functiondef(worker_oid)) IS DISTINCT FROM expected.fingerprint THEN
      RAISE EXCEPTION 'Mentoring scheduler requires the reviewed worker definition: %', expected.jobname;
    END IF;
    IF NOT has_function_privilege(job.username, worker_oid, 'EXECUTE')
       OR NOT has_function_privilege('service_role', worker_oid, 'EXECUTE')
       OR has_function_privilege('anon', worker_oid, 'EXECUTE')
       OR has_function_privilege('authenticated', worker_oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'Mentoring scheduler requires the reviewed worker permissions: %', expected.jobname;
    END IF;

    PERFORM cron.alter_job(job.jobid, active => true);
  END LOOP;
END
$enable$;

COMMIT;
