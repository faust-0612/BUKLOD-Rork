import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const source = readFileSync(new URL('../src/lib/actionLessonEvidence.ts', import.meta.url), 'utf8');
const { personalLessonEvidenceLabel: label } = await import('data:text/javascript,' + encodeURIComponent(stripTypeScriptTypes(source)));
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
