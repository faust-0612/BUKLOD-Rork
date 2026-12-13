import { supabase } from '@/lib/supabase';
import { loadXlsxModule, shareWorkbook } from '@/lib/reports/export';

type Row = Record<string, unknown>;
const sheets = [
 ['enrollments','Enrollments'], ['attendance_sessions','Attendance Sessions'],
 ['attendance_logs','Attendance Logs'], ['grade_items','Grade Items'],
 ['grades','Grade Records'], ['categories','Grade Settings'], ['final_grades','Final Grades'],
] as const;
const isRow = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);

/** Candidate export only; a share dialog or download initiation is not proof of delivery. */
export async function exportAcademicSnapshot(classroomId: string, classroomName: string) {
 const prepared = await supabase.rpc('buklod_classroom_prepare_academic_snapshot_v1', {p_classroom_id: classroomId});
 if (prepared.error) throw prepared.error;
 const id = prepared.data?.snapshot_id;
 if (typeof id !== 'string' || !id) throw new Error('Snapshot was not created.');
 const loaded = await supabase.rpc('buklod_classroom_read_academic_snapshot_v1', {p_snapshot_id:id});
 if (loaded.error) throw loaded.error;
 const payload = loaded.data;
 const records = payload?.records;
 if (payload?.snapshot_id !== id || !isRow(records) || !isRow(records.classroom) ||
 records.classroom.id !== classroomId || records.coverage !== 'academic_snapshot_candidate_not_retirement_certificate')
 throw new Error('Snapshot identity or coverage mismatch.');
 const XLSX = await loadXlsxModule();
 const workbook = XLSX.utils.book_new();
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
   XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([headers,...cells]),name);
 };
 append('Class Info',[{...records.classroom,snapshot_id:id,snapshot_created_at:payload.created_at,coverage:records.coverage}]);
 for (const [key,name] of sheets) {
   const rows = records[key];
   if (!Array.isArray(rows) || !rows.every(isRow)) throw new Error('Incomplete snapshot: '+key);
   append(name,rows);
 }
 if (records.cluster_link !== null && !isRow(records.cluster_link)) throw new Error('Invalid cluster link.');
 append('Cluster Link',isRow(records.cluster_link) ? [records.cluster_link] : []);
 const safe = classroomName.replace(/[^a-zA-Z0-9_-]+/g,'_').slice(0,50) || 'class';
 await shareWorkbook('BUKLOD_'+safe+'_snapshot_'+id.slice(0,8)+'.xlsx',workbook);
 return {snapshotId:id,retirementAllowed:false as const};
}
