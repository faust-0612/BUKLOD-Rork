-- Test double for pg_cron registration. It records changes without dispatching jobs.
CREATE SCHEMA cron;
CREATE TABLE cron.job (
  jobid bigint PRIMARY KEY,
  jobname text NOT NULL UNIQUE,
  schedule text NOT NULL,
  command text NOT NULL,
  database text NOT NULL DEFAULT current_database(),
  username text NOT NULL DEFAULT current_user,
  active boolean NOT NULL DEFAULT false
);
CREATE FUNCTION cron.alter_job(job_id bigint, active boolean)
RETURNS void LANGUAGE sql SET search_path = '' AS $alter$
  UPDATE cron.job SET active = $2 WHERE jobid = $1;
$alter$;
INSERT INTO cron.job (jobid, jobname, schedule, command)
VALUES
  (1, 'buklod-mentee-reminders-v1', '*/15 0-11 * * *', 'select public.buklod_dispatch_mentee_reminders_v1(25)'),
  (2, 'buklod-mentor-accountability-v1', '*/15 * * * *', 'select public.buklod_reconcile_mentor_accountability_batch_v1(100)'),
  (3, 'buklod-mentor-finalization-v1', '2-59/5 * * * *', 'select public.buklod_finalize_mentoring_batch_v1(25)'),
  (4, 'buklod-mentor-reward-dispatch-v1', '4-59/5 * * * *', 'select public.buklod_dispatch_mentoring_rewards_v1(25)');
