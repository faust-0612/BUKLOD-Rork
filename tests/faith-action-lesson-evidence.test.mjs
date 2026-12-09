import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const source = readFileSync(new URL('../src/lib/actionLessonEvidence.ts', import.meta.url), 'utf8');
const { personalLessonEvidenceLabel: label, actionLessonSourceRef, normalizeActionSourceRef } = await import('data:text/javascript,' + encodeURIComponent(stripTypeScriptTypes(source)));
const ref = '00000000-0000-0000-0000-000000000001';
const task = { assignee_id: 'owner', source_kind: 'faith', lesson_evidence: { status: 'approved', evidence_ref: ref } };
test('only the signed-in assignee sees Faith evidence', () => {
  assert.equal(label('owner', task), 'Lesson evidence · Approved · ' + ref);
  for (const owner of [undefined, 'other']) assert.equal(label(owner, task), null);
  for (const kind of ['attendance', 'journal']) assert.equal(label('owner', { ...task, source_kind: kind }), null);
});
test('unresolved evidence suppresses references and arbitrary server text', () => {
  for (const status of ['absent', 'ambiguous', 'unavailable', 'private notes', 'constructor']) {
    const result = label('owner', { ...task, lesson_evidence: { status, evidence_ref: ref } });
    assert.doesNotMatch(result, /00000000|private notes|constructor/);
  }
  assert.equal(label('owner', { ...task, lesson_evidence: { status: 'pending', evidence_ref: 'private notes' } }), 'Lesson evidence · Pending');
});

test('the canonical Lesson reference flows to review and the existing scoped assignment RPC', () => {
  const id='Aa000000-0000-4000-8000-00000000001F';
  const canonical='faith-lesson:'+id.toLowerCase();
  assert.equal(actionLessonSourceRef(id),canonical);
  assert.equal(actionLessonSourceRef('classroom-journal'),null);
  assert.equal(normalizeActionSourceRef('faith',' FAITH-LESSON:'+id+' '),canonical);
  for(const input of ['faith-lesson', 'faith-lesson:abc', canonical+'?other=1'])
    assert.equal(normalizeActionSourceRef('faith',input),null);
  assert.equal(normalizeActionSourceRef('attendance',canonical),null);
  assert.equal(normalizeActionSourceRef('faith','Meeting minutes page 4'),'Meeting minutes page 4');
  const reader=readFileSync(new URL('../src/app/learn/lesson.tsx',import.meta.url),'utf8');
  assert.match(reader,/isFormation && lessonId === lesson.id && actionLessonSourceRef\(lessonId\)/);
  const tracker=readFileSync(new URL('../src/app/scope/action-tracker.tsx',import.meta.url),'utf8');
  assert.match(tracker,/const assignmentSource=normalizeActionSourceRef\(kind,source\)/);
  assert.match(tracker,/Review assignment.*!assignmentSource/);
  assert.match(tracker,/buklod_action_assign_v1.*p_source_ref:assignmentSource/);
});
