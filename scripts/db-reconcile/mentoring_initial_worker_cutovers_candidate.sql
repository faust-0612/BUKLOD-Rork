-- Review candidate for a first Mentoring activation after provider and finance canaries.
-- Keep the registered schedulers paused until worker cutovers are verified.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, public;

DO $activate$
DECLARE
  cutover record;
  cutover_table regclass;
  updated integer;
  activation_time timestamptz := transaction_timestamp();
  registered_jobs integer;
  active_jobs integer;
BEGIN
  SELECT count(*), count(*) FILTER (WHERE active)
  INTO registered_jobs, active_jobs
  FROM (
    SELECT active FROM cron.job
    WHERE jobname IN (
      'buklod-mentee-reminders-v1', 'buklod-mentor-accountability-v1',
      'buklod-mentor-finalization-v1', 'buklod-mentor-reward-dispatch-v1'
    )
    FOR UPDATE
  ) AS registrations;
  IF registered_jobs <> 4 OR active_jobs <> 0 THEN
    RAISE EXCEPTION 'Mentoring cutover requires four registered, paused jobs';
  END IF;

  FOR cutover IN
    SELECT * FROM (VALUES
      ('private.buklod_mentoring_entry_cutover_v1', false),
      ('private.buklod_mentoring_assessment_cutover_v1', true),
      ('private.buklod_timed_reward_cutover_v1', true),
      ('private.buklod_mentor_accountability_cutover_v1', true),
      ('private.buklod_mentoring_share_cutover_v1', true),
      ('private.buklod_mentoring_extended_reward_cutover_v1', true),
      ('private.buklod_mentoring_worker_cutover_v1', false),
      ('private.buklod_mentee_reminder_cutover_v1', false),
      ('private.buklod_mentoring_dispatch_cutover_v1', false),
      ('private.buklod_mentoring_photo_cutover_v1', false)
    ) AS v(qualified_name, has_activation_time)
  LOOP
    cutover_table := to_regclass(cutover.qualified_name);
    IF cutover_table IS NULL THEN
      RAISE EXCEPTION 'Missing Mentoring cutover: %', cutover.qualified_name;
    END IF;

    IF cutover.has_activation_time THEN
      EXECUTE format(
        'UPDATE %s SET enabled=true, activated_at=$1 WHERE singleton AND NOT enabled AND activated_at IS NULL',
        cutover_table
      ) USING activation_time;
    ELSE
      EXECUTE format('UPDATE %s SET enabled=true WHERE singleton AND NOT enabled', cutover_table);
    END IF;

    GET DIAGNOSTICS updated = ROW_COUNT;
    IF updated <> 1 THEN
      RAISE EXCEPTION 'Mentoring cutover is not in initial standby: %', cutover.qualified_name;
    END IF;
  END LOOP;
END
$activate$;

COMMIT;
