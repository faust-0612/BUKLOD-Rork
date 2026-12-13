type Row = Record<string, unknown>;
const sheets = [
 ['summary','Summary'],
 ['enrollments','Enrollments'], ['attendance_sessions','Attendance Sessions'],
 ['attendance_logs','Attendance Logs'], ['grade_items','Grade Items'],
 ['grades','Grade Records'], ['categories','Grade Settings'], ['final_grades','Final Grades'],
 ['roster_members','Roster Members'],
 ['grade_adjustments','Grade Adjustments'],
 ['registrar_submissions','Registrar Submissions'],
 ['grading_schemes','Grading Schemes'],
 ['assessments','Assessments'],
 ['assessment_attempts','Assessment Attempts'],
 ['classroom_assignments','Assignments'],
 ['classroom_submissions','Submissions'],
 ['classroom_performance','Performance'],
 ['group_activities','Group Activities'],
 ['group_activity_scores','Group Activity Scores'],
 ['competency_records','Competency Records'],
 ['competencies','Competencies'],
 ['rle_hours','Rle Hours'],
 ['module_progress','Module Progress'],
 ['journals','Journals'],
 ['grade_audit','Grade Audit'],
 ['final_grade_audit','Final Grade Audit'],
 ['attendance_mappings','Attendance Mappings'],
 ['attendance_defaults','Attendance Defaults'],
 ['quiz_mappings','Quiz Mappings'],
 ['quiz_results','Released Quiz Results'],
 ['cluster_attendance','Cluster Attendance'],
] as const;
const isRow = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);


export function academicSheets(payload: Row, id: string, classroomId: string) {
 const records = payload?.records;
 if (payload?.snapshot_id !== id || !isRow(records) || !isRow(records.classroom) ||
 records.classroom.id !== classroomId || records.coverage !== 'academic_snapshot_candidate_not_retirement_certificate')
 throw new Error('Snapshot identity or coverage mismatch.');
 const result: {name:string; rows:(string|number|boolean)[][]}[] = [];
 const append = (name: string, rows: Row[]) => {
   const keys = [...new Set(rows.flatMap(row => Object.keys(row)))].sort();
   const headers = keys.length ? keys : ['No records'];
   const cells = rows.map(row => keys.map(key => {
     const v = row[key];
     const cell = v == null ? '' : typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? v : JSON.stringify(v);
     if (typeof cell === 'string' && cell.length > 32767) throw new Error('Snapshot field exceeds Excel cell capacity.');
     return cell;
   }));
   if (rows.length > 1048575 || headers.length > 16384) throw new Error('Snapshot exceeds Excel worksheet capacity.');
   result.push({name,rows:[headers,...cells]});
 };
 append('Class Info',[{...records.classroom,snapshot_id:id,snapshot_created_at:payload.created_at,coverage:records.coverage}]);
 for (const [key,name] of sheets) {
   const rows = records[key];
   if (!Array.isArray(rows) || !rows.every(isRow)) throw new Error('Incomplete snapshot: '+key);
   append(name,rows);
 }
 if (records.cluster_link !== null && !isRow(records.cluster_link)) throw new Error('Invalid cluster link.');
 append('Cluster Link',isRow(records.cluster_link) ? [records.cluster_link] : []);
 return result;
}
