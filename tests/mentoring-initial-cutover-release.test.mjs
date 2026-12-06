import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = name => readFileSync(new URL('../scripts/db-reconcile/' + name, import.meta.url), 'utf8');
const cutovers = read('mentoring_initial_worker_cutovers_candidate.sql');
const schedules = read('mentoring_enable_registered_schedulers_candidate.sql');

test('initial Mentoring cutover requires paused jobs and does not dispatch workers', () => {
  assert.match(cutovers, /registered_jobs <> 4 OR active_jobs <> 0/);
  assert.match(cutovers, /NOT enabled AND activated_at IS NULL/);
  assert.doesNotMatch(cutovers, /cron\.(?:schedule|alter_job)\(/);
  assert.doesNotMatch(cutovers, /(?:perform|select)\s+public\.buklod_(?:dispatch|finalize|reconcile)/i);
});

test('only the separate scheduler step activates verified registered jobs', () => {
  assert.match(schedules, /worker_enabled IS DISTINCT FROM true/);
  assert.match(schedules, /md5\(pg_get_functiondef\(worker_oid\)\) IS DISTINCT FROM expected\.fingerprint/);
  assert.match(schedules, /cron\.alter_job\(job\.jobid, active => true\)/);
  assert.doesNotMatch(schedules, /cron\.schedule\(/);
});
