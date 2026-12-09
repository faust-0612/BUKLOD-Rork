import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildReportDataset, filterRecords } from '../src/lib/attendance/aggregate.ts';
import { generateAttendanceNarrative } from '../src/lib/attendance/narrative.ts';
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
    confirmed_absences: 2, needs_verification: 1, conflicting_records: 1, recorded_member_sessions: 6,
  });
});

test('a verified check-in resolves an unverified absence without masking another scope', () => {
  assert.deepEqual(summarizeAttendanceFollowUp([
    record('a', 'absent', { verified: false }),
    record('a', 'present'),
    record('a', 'absent', { scope_id: 'org-b' }),
  ]), { confirmed_absences: 1, needs_verification: 0, conflicting_records: 0, recorded_member_sessions: 2 });
});

test('selected scope, event and date bound the recorded evidence; no records do not create absences', () => {
  const row=record('a','present',{local_date:'2026-12-09',method:'qr',id:'1'});
  const rows=[row,{...row,id:'2',event_id:'next',status:'absent'},
    {...row,id:'3',scope_id:'org-b',status:'absent'},
    {...row,id:'4',local_date:'2026-12-08',status:'absent'}];
  const filters={scopeId:'org-a',scopeType:'ORGANIZATION',eventId:'session-1',dateFrom:'2026-12-09',dateTo:'2026-12-09'};
  assert.equal(summarizeAttendanceFollowUp(filterRecords(rows,filters)).recorded_member_sessions,1);
  const summary=generateAttendanceNarrative(buildReportDataset(rows,filters)).map(s=>s.body).join(' ');
  assert.match(summary,/100% of recorded entries/);
  assert.match(summary,/No record means unknown, not absent/);
  assert.doesNotMatch(summary,/Strong participation|below target|within expected ranges/);
  const empty={...filters,dateFrom:'2026-12-10',dateTo:'2026-12-10'};
  assert.deepEqual(summarizeAttendanceFollowUp(filterRecords(rows,empty)),{
    confirmed_absences:0,needs_verification:0,conflicting_records:0,recorded_member_sessions:0,
  });
  assert.match(generateAttendanceNarrative(buildReportDataset(rows,empty))[0].body,/No attendance records matched/);
  const screen=readFileSync(new URL('../src/app/scope/attendance/report.tsx',import.meta.url),'utf8');
  const charts=readFileSync(new URL('../src/components/attendance/BuklodAttendanceReportCharts.tsx',import.meta.url),'utf8');
  assert.match(screen,/PRESENT OR LATE IN LOGS/);
  assert.match(screen,/No record means unknown, not absent/);
  assert.match(charts,/PRESENT\/LATE IN LOGS/);
});
