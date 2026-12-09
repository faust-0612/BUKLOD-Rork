type LessonTask = {
  assignee_id: string;
  source_kind: string;
  lesson_evidence?: { status: string; evidence_ref: string | null };
};

export function personalLessonEvidenceLabel(owner: string | undefined, task: LessonTask) {
  const evidence = task.lesson_evidence;
  if (!owner || owner !== task.assignee_id || task.source_kind !== 'faith' || !evidence) return null;
  const labels: Record<string, string> = {
    approved: 'Approved', pending: 'Pending', rejected: 'Rejected', revoked: 'Revoked',
    absent: 'No scoped evidence', ambiguous: 'Ambiguous', unavailable: 'Unavailable',
  };
  const label = Object.prototype.hasOwnProperty.call(labels, evidence.status) ? labels[evidence.status] : labels.unavailable;
  const ref = evidence.evidence_ref;
  const showRef = ['approved', 'pending', 'rejected', 'revoked'].includes(evidence.status)
    && ref && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(ref);
  return 'Lesson evidence · ' + label + (showRef ? ' · ' + ref : '');
}

const lessonUuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export function actionLessonSourceRef(lessonId: unknown) {
  return typeof lessonId === 'string' && lessonUuid.test(lessonId)
    ? 'faith-lesson:' + lessonId.toLowerCase() : null;
}

export function normalizeActionSourceRef(kind: string, value: string) {
  const source = value.trim();
  if (!source) return null;
  if (!/^faith-lesson\b/i.test(source)) return source;
  if (kind !== 'faith' || !/^faith-lesson:/i.test(source)) return null;
  return actionLessonSourceRef(source.slice('faith-lesson:'.length));
}
