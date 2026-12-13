import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('automatic migrations and runtime do not reference the private standby candidate', () => {
  const result = spawnSync('git', ['grep', '-il', '-E',
    'confirm_attendance_expected_roster|attendance_expected_rosters|attendance_roster_switch|dev-candidates/attendance_expected_roster',
    '--', 'src', 'supabase/migrations', 'supabase/functions', '.github/workflows'],
    { encoding: 'utf8' });
  assert.equal(result.status, 1, result.stdout || result.stderr);
});
