import { supabase } from '@/lib/supabase';
import { loadXlsxModule, shareWorkbook } from '@/lib/reports/export';

type Row = Record<string, unknown>;
const PAGE = 500;

async function allRows(table: string, columns: string, filter: string, value: string, sort: string, secondary?: string): Promise<Row[]> {
  const result: Row[] = [];
  for (let offset = 0; ; offset += PAGE) {
    let query = supabase.from(table).select(columns).eq(filter, value).order(sort);
    if (secondary) query = query.order(secondary);
    const { data, error } = await query.range(offset, offset + PAGE - 1);
    if (error) throw error;
    const rows = (data ?? []) as unknown as Row[];
    result.push(...rows);
    if (rows.length < PAGE) return result;
  }
}

function checked(res: {data: unknown; error: unknown}): Row[] {
  if (res.error) throw res.error;
  if (!Array.isArray(res.data)) throw new Error('Academic record response is incomplete.');
  return res.data as Row[];
}

/** Existing Classroom records only. Cluster/Quiz source reconciliation is a separate prerequisite for retirement. */
export async function exportEducationClassWorkbook(classroomId: string, classroomName: string) {
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) throw new Error('Sign in as the classroom owner.');
  const { data: classroom, error: classError } = await supabase.from('buklod_education_classrooms')
    .select('id,name,subject_code,section_name,school_year,term,status,grading_terms,passing_percent')
    .eq('id', classroomId).eq('faculty_user_id', auth.user.id).single();
  if (classError || !classroom) throw new Error('Classroom not found or not authorized.');
  const [rosterRes, finalRes, enrollments, sessions, items, grades, categories] = await Promise.all([
    supabase.rpc('buklod_education_roster_v1', { p_classroom_id: classroomId }),
    supabase.rpc('buklod_education_faculty_final_grade_summary_v1', { p_classroom_id: classroomId }),
    allRows('buklod_education_enrollments','id,student_user_id,status','classroom_id',classroomId,'id'),
    allRows('buklod_education_attendance_sessions','id,opened_at,closed_at,late_after_minutes,term_key','classroom_id',classroomId,'id'),
    allRows('buklod_education_grade_items','id,title,category,points_possible,category_id,term_key,item_type,source_system,source_ref','classroom_id',classroomId,'id'),
    allRows('buklod_education_grades','grade_item_id,student_user_id,score,status,updated_at','classroom_id',classroomId,'grade_item_id','student_user_id'),
    allRows('buklod_education_grade_categories','id,term_key,name,weight_percent','classroom_id',classroomId,'id'),
  ]);
  const roster = checked(rosterRes);
  const finals = checked(finalRes);
  const logs: Row[] = [];
  for (let i = 0; i < sessions.length; i += 8) {
    const batch = await Promise.all(sessions.slice(i,i+8).map(s =>
      allRows('buklod_education_attendance_log','id,session_id,student_user_id,time_in,time_out,status','session_id',String(s.id),'id')));
    for (const rows of batch) logs.push(...rows);
  }
  const names = new Map(roster.map(r => [r.student_user_id, r.display_name ?? r.username ?? '']));
  const finalById = new Map(finals.map(r => [r.student_user_id,r]));
  const sessionById = new Map(sessions.map(r => [r.id,r]));
  const itemById = new Map(items.map(r => [r.id,r]));
  const summary = enrollments.map(e => {
    const f = finalById.get(e.student_user_id);
    return { Student_ID:e.student_user_id, Student:names.get(e.student_user_id) ?? f?.display_name ?? '', Enrollment:e.status,
      Current_grade:f?.current_percent ?? null, Final_grade:f?.final_grade ?? null, Final_status:f?.final_status ?? null };
  });
  const attendance = logs.map(l => {
    const s = sessionById.get(l.session_id);
    return { Session_ID:l.session_id, Student_ID:l.student_user_id, Student:names.get(l.student_user_id) ?? '', Term:s?.term_key,
      Opened_at:s?.opened_at, Closed_at:s?.closed_at, Grace_minutes:s?.late_after_minutes, Time_in:l.time_in, Time_out:l.time_out, Status:l.status };
  });
  const gradeRows = grades.map(g => {
    const item = itemById.get(g.grade_item_id);
    return { Student_ID:g.student_user_id, Student:names.get(g.student_user_id) ?? '', Item_ID:g.grade_item_id,
      Title:item?.title, Term:item?.term_key, Category:item?.category, Type:item?.item_type, Source:item?.source_system, Source_ref:item?.source_ref,
      Score:g.score, Maximum:item?.points_possible, Status:g.status, Updated_at:g.updated_at };
  });
  const XLSX = await loadXlsxModule();
  const workbook = XLSX.utils.book_new();
  const append = (name: string, rows: Row[], headers: string[]) => {
    // Explicit strings remain text cells; never evaluate student-provided formulas.
    const values = rows.map(row => headers.map(key => {
      const value = row[key];
      return value == null ? '' : typeof value === 'number' || typeof value === 'boolean' ? value :
        typeof value === 'string' ? value : JSON.stringify(value);
    }));
    XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([headers,...values]),name);
  };
  const official = summary.filter(r => ['RELEASED','LOCKED'].includes(String(r.Final_status)) && r.Final_grade != null);
  append('Official Final Grades', official, ['Student_ID','Student','Enrollment','Final_grade','Final_status']);
  XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([
    ['Field',...official.map(r=>String(r.Student_ID))],
    ['Student',...official.map(r=>String(r.Student))],
    ['Final grade',...official.map(r=>Number(r.Final_grade))],
    ['Release status',...official.map(r=>String(r.Final_status))]
  ]),'Final Grades Transposed');
  append('Grade Conversion', [{Formula:'50 + (Raw / Highest Possible * 50)',Application:'Existing category equivalent formula; category and term weights follow Grade Settings and Class Info.',Official_only:'Official Final Grades excludes unapproved or incomplete final grades.'}],['Formula','Application','Official_only']);
  append('Summary', summary, ['Student_ID','Student','Enrollment','Current_grade','Final_grade','Final_status']);
  append('Attendance', attendance, ['Session_ID','Student_ID','Student','Term','Opened_at','Closed_at','Grace_minutes','Time_in','Time_out','Status']);
  append('Attendance Sessions', sessions, ['id','term_key','opened_at','closed_at','late_after_minutes']);
  append('Grade Items', items, ['id','title','term_key','category','category_id','item_type','source_system','source_ref','points_possible']);
  append('Grade Records', gradeRows, ['Student_ID','Student','Item_ID','Title','Term','Category','Type','Source','Source_ref','Score','Maximum','Status','Updated_at']);
  append('Grade Settings', categories, ['id','term_key','name','weight_percent']);
  append('Class Info', [{...classroom, Exported_at:new Date().toISOString(), Coverage:'Existing Classroom data only; not a retirement certification.'}],
    ['id','name','subject_code','section_name','school_year','term','status','grading_terms','passing_percent','Exported_at','Coverage']);
  const safe = classroomName.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0,50) || 'class';
  await shareWorkbook('BUKLOD_' + safe + '_class_record.xlsx', workbook);
}

// Retain the legacy symbol for callers until they migrate.
export const exportEducationClassCsv = exportEducationClassWorkbook;
