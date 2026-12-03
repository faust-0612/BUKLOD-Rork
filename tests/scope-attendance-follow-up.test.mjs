import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeAttendanceFollowUp } from '../src/lib/attendance/followUp.ts';

function record(user_id, status, fields = {}) {
  return { scope_id: 'org-a', event_id: 'session-1', source: 'event', user_id, status, verified: true, ...fields };
}

test('counts verified absences, incomplete verification and conflicts separately by session', () => {
  const records = [
    record('a', 'absent'),
    record('a', 'absent'),
    record('a', 'absent', { event_id: 'session-2' }),
    record('b', 'absent', { verified: false }),
    record('c', 'absent'),
    record('c', 'present'),
    record('d', 'excused'),
    record('e', 'present'),
    record('e', 'late'),
    record('f', 'absent', { source: 'education' }),
    record('g', 'absent', { event_id: null }),
  ];
  assert.deepEqual(summarizeAttendanceFollowUp(records), {
    confirmed_absences: 2, needs_verification: 1, conflicting_records: 1,
  });
});

test('a verified check-in resolves an unverified absence without masking another scope', () => {
  assert.deepEqual(summarizeAttendanceFollowUp([
    record('a', 'absent', { verified: false }),
    record('a', 'present'),
    record('a', 'absent', { scope_id: 'org-b' }),
  ]), { confirmed_absences: 1, needs_verification: 0, conflicting_records: 0 });
});
