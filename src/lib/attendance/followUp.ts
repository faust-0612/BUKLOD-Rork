import type { NormalizedAttendanceRecord } from './types';

type FollowUpReason = 'confirmed_absences' | 'needs_verification' | 'conflicting_records';

export function summarizeAttendanceFollowUp(records: readonly NormalizedAttendanceRecord[]) {
  const sessions = new Map<string, Set<string>>();
  for (const row of records) {
    if (row.source !== 'event' || !row.event_id || !row.user_id) continue;
    const key = JSON.stringify([row.scope_id, row.event_id, row.user_id]);
    const statuses = sessions.get(key) ?? new Set<string>();
    if (row.verified) statuses.add(row.status);
    sessions.set(key, statuses);
  }

  const totals: Record<FollowUpReason, number> = {
    confirmed_absences: 0,
    needs_verification: 0,
    conflicting_records: 0,
  };

  for (const statuses of sessions.values()) {
    const attended = statuses.has('present') || statuses.has('late');
    const absent = statuses.has('absent');
    const excused = statuses.has('excused');
    if ((attended && (absent || excused)) || (absent && excused)) {
      totals.conflicting_records += 1;
    } else if (absent) {
      totals.confirmed_absences += 1;
    } else if (statuses.size === 0) {
      totals.needs_verification += 1;
    }
  }
  return { ...totals, recorded_member_sessions: sessions.size };
}
