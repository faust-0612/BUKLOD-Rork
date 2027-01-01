import { supabase } from '@/lib/supabase';
import { loadXlsxModule, shareWorkbook } from '@/lib/reports/export';
import { standardGradeName } from '@/lib/education/smartGradeImport.mjs';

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
    .select('id,name,subject_code,section_name,school_year,term,status,grading_terms,grading_policy,passing_percent,rle_weight_percent')
    .eq('id', classroomId).eq('faculty_user_id', auth.user.id).single();
  if (classError || !classroom) throw new Error('Classroom not found or not authorized.');
  const [rosterRes, finalRes, enrollments, sessions, items, grades, categories, finalSnapshots, nameRes] = await Promise.all([
    supabase.rpc('buklod_education_roster_v1', { p_classroom_id: classroomId }),
    supabase.rpc('buklod_education_faculty_final_grade_summary_v1', { p_classroom_id: classroomId }),
    allRows('buklod_education_enrollments','id,student_user_id,roster_member_id,status','classroom_id',classroomId,'id'),
    allRows('buklod_education_attendance_sessions','id,opened_at,closed_at,late_after_minutes,term_key','classroom_id',classroomId,'id'),
    allRows('buklod_education_grade_items','id,title,category,points_possible,category_id,term_key,item_type,source_system,source_ref','classroom_id',classroomId,'id'),
    allRows('buklod_education_grades','grade_item_id,student_user_id,roster_member_id,score,faculty_override_score,faculty_override_reason,faculty_override_at,status,feedback,updated_at','classroom_id',classroomId,'grade_item_id','student_user_id'),
    allRows('buklod_education_grade_categories','id,term_key,name,weight_percent','classroom_id',classroomId,'id'),
    allRows('buklod_education_final_grades','id,student_user_id,computed_grade,covered_weight,breakdown,status,released_at','classroom_id',classroomId,'id'),
    (supabase as any).rpc('buklod_classroom_export_names_v1',{p_classroom_id:classroomId}),
  ]);
  const roster = checked(rosterRes);
  const finals = checked(finalRes);
  const officialNames=checked(nameRes);
  const nameByRoster=new Map(officialNames.map(r=>[r.roster_id,r]));
  const nameByStudent=new Map(officialNames.filter(r=>r.student_user_id!=null).map(r=>[r.student_user_id,r]));
  const structured=(rosterId:unknown,userId:unknown,fallback:unknown)=>standardGradeName(nameByRoster.get(rosterId)??nameByStudent.get(userId)??{official_name:fallback});
  const compare=(a:Row,b:Row)=>String(a.Surname||a.Original_name).localeCompare(String(b.Surname||b.Original_name),undefined,{sensitivity:'base'})||String(a.Given_name).localeCompare(String(b.Given_name),undefined,{sensitivity:'base'})||String(a.Middle_initial).localeCompare(String(b.Middle_initial));
  const identityHeaders=['Surname','Given_name','Middle_initial','Suffix','Name_status','Original_name'];
  const logs: Row[] = [];
  for (let i = 0; i < sessions.length; i += 8) {
    const batch = await Promise.all(sessions.slice(i,i+8).map(s =>
      allRows('buklod_education_attendance_log','id,session_id,student_user_id,time_in,time_out,status','session_id',String(s.id),'id')));
    for (const rows of batch) logs.push(...rows);
  }
  const names = new Map(roster.filter(r=>r.student_user_id!=null).map(r => [r.student_user_id, r.display_name ?? r.username ?? '']));
  const rosterNames=new Map(roster.map(r=>[r.id,r.display_name??r.username??'']));
  const finalById = new Map(finals.map(r => [r.student_user_id,r]));
  const snapshots = new Map(finalSnapshots.filter(r=>r.student_user_id!=null).map(r=>[r.student_user_id,r]));
  const sessionById = new Map(sessions.map(r => [r.id,r]));
  const itemById = new Map(items.map(r => [r.id,r]));
  const summary = enrollments.map(e => {
    const f = finalById.get(e.student_user_id);
    const snap = snapshots.get(e.student_user_id);
    const released = snap && ['RELEASED','LOCKED'].includes(String(snap.status));
    const breakdown = snap&&Array.isArray(snap.breakdown)?snap.breakdown as Row[]:[];
    const termGrade=(term:string)=>{const list=breakdown.filter(b=>b.term_key===term&&b.represented===true);const w=list.reduce((n,b)=>n+Number(b.category_weight_percent??0),0);return w>0?list.reduce((n,b)=>n+Number(b.equivalent_percent??0)*Number(b.category_weight_percent??0),0)/w:null;};
    const clinical=breakdown.find(b=>b.component==='RLE'||b.term_key==='RLE');
    const clinicalWeight=clinical?Number(clinical.weight_percent):0;
    const academicWeight=snap?100-clinicalWeight:null;
    const academicGrade=snap?(clinical?breakdown.filter(b=>b.term_key!=='RLE').reduce((sum,b)=>sum+Number(b.weighted_points??0),0)/(100-clinicalWeight)*100:Number(snap.computed_grade)):null;
    return { ...structured(e.roster_member_id,e.student_user_id,rosterNames.get(e.roster_member_id)??names.get(e.student_user_id)??f?.display_name), Student_ID:e.student_user_id, Roster_ID:e.roster_member_id, Student:rosterNames.get(e.roster_member_id)??names.get(e.student_user_id)??f?.display_name??'', Enrollment:e.status,
      Prelim:termGrade('PRELIM'),Midterm:termGrade('MIDTERM'),Semifinals:termGrade('SEMIFINALS'),Finals:termGrade('FINALS'),
      Current_grade:f?.current_percent ?? null, Academic_grade:academicGrade, Academic_weight:academicWeight, RLE_grade:clinical?.equivalent_percent??null,RLE_weight:snap?clinicalWeight:null, Final_grade:released?snap.computed_grade:(f?.final_grade??null), Final_status:snap?.status??f?.final_status??null, Released_at:released?snap.released_at:null };
  }).sort(compare);
  const attendance = logs.map(l => {
    const s = sessionById.get(l.session_id);
    return { ...structured(null,l.student_user_id,names.get(l.student_user_id)), Session_ID:l.session_id, Student_ID:l.student_user_id, Student:names.get(l.student_user_id) ?? '', Term:s?.term_key,
      Opened_at:s?.opened_at, Closed_at:s?.closed_at, Grace_minutes:s?.late_after_minutes, Time_in:l.time_in, Time_out:l.time_out, Status:l.status };
  });
  const gradeRows = grades.map(g => {
    const item = itemById.get(g.grade_item_id);
    return { ...structured(g.roster_member_id,g.student_user_id,rosterNames.get(g.roster_member_id)??names.get(g.student_user_id)), Student_ID:g.student_user_id,Roster_ID:g.roster_member_id, Student:rosterNames.get(g.roster_member_id)??names.get(g.student_user_id)??'', Item_ID:g.grade_item_id,
      Title:item?.title, Term:item?.term_key, Category:item?.category, Type:item?.item_type, Source:item?.source_system, Source_ref:item?.source_ref,
      Score:g.faculty_override_score??g.score, Original_score:g.score, Faculty_adjustment:g.faculty_override_score, Adjustment_reason:g.faculty_override_reason, Adjustment_at:g.faculty_override_at, Maximum:item?.points_possible, Status:g.status, Source_note:g.feedback, Updated_at:g.updated_at };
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
  const gradeHeaders=[...identityHeaders,'Student_ID','Roster_ID','Enrollment','Prelim','Midterm','Semifinals','Finals','Academic_grade','Academic_weight','RLE_grade','RLE_weight','Current_grade','Final_grade','Final_status','Released_at'];
  append('Official Final Grades',official,gradeHeaders);
  append('Working Final Grades',summary,gradeHeaders);
  append('Names To Review',summary.filter(r=>r.Name_status.startsWith('REVIEW')),[...identityHeaders,'Student_ID','Roster_ID']);
  XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([
    ['Field',...official.map(r=>String(r.Student_ID))],
    ['Surname',...official.map(r=>r.Surname)],
    ['Given name',...official.map(r=>r.Given_name)],
    ['Middle initial',...official.map(r=>r.Middle_initial)],
    ['Suffix',...official.map(r=>r.Suffix)],
    ['Name review status',...official.map(r=>r.Name_status)],
    ['Prelim',...official.map(r=>r.Prelim??'')],
    ['Midterm',...official.map(r=>r.Midterm??'')],
    ['Semifinals',...official.map(r=>r.Semifinals??'')],
    ['Finals',...official.map(r=>r.Finals??'')],
    ['Academic grade',...official.map(r=>r.Academic_grade??'')],
    ['Academic weight %',...official.map(r=>r.Academic_weight??'')],
    ['RLE grade',...official.map(r=>r.RLE_grade==null?'':Number(r.RLE_grade))],
    ['RLE weight %',...official.map(r=>r.RLE_weight??'')],
    ['Final grade',...official.map(r=>Number(r.Final_grade))],
    ['Release status',...official.map(r=>String(r.Final_status))]
  ]),'Final Grades Transposed');
  const releasedBreakdown = finalSnapshots.filter(r=>['RELEASED','LOCKED'].includes(String(r.status))&&Array.isArray(r.breakdown)).flatMap(r=>(r.breakdown as Row[]).map(b=>({...structured(null,r.student_user_id,names.get(r.student_user_id)),Student_ID:r.student_user_id,Student:names.get(r.student_user_id)??'',Term:b.term_key,Category:b.category_name,Raw:b.raw_percent,Equivalent:b.equivalent_percent,Weight:b.weight_percent,Contribution:b.weighted_points,Conversion:b.conversion??'ACADEMIC_50_BASE'})));
  append('Final Grade Computation',releasedBreakdown,[...identityHeaders,'Student_ID','Student','Term','Category','Raw','Equivalent','Weight','Contribution','Conversion']);
  append('Grade Conversion', [{Formula:'50 + (Raw / Highest Possible * 50)',Application:'Academic categories follow configured term and category weights. Approved RLE equivalent is not transmuted again; combine with the saved component weights.',Official_only:'Official Final Grades excludes unapproved or incomplete final grades.'}],['Formula','Application','Official_only']);
  append('Summary', summary, gradeHeaders);
  append('Attendance', attendance, [...identityHeaders,'Session_ID','Student_ID','Student','Term','Opened_at','Closed_at','Grace_minutes','Time_in','Time_out','Status']);
  append('Attendance Sessions', sessions, ['id','term_key','opened_at','closed_at','late_after_minutes']);
  append('Grade Items', items, ['id','title','term_key','category','category_id','item_type','source_system','source_ref','points_possible']);
  append('Grade Records', gradeRows, [...identityHeaders,'Student_ID','Roster_ID','Student','Item_ID','Title','Term','Category','Type','Source','Source_ref','Score','Original_score','Faculty_adjustment','Adjustment_reason','Adjustment_at','Maximum','Status','Source_note','Updated_at']);
  append('Grade Settings', categories, ['id','term_key','name','weight_percent']);
  append('Class Info', [{...classroom, Exported_at:new Date().toISOString(), Coverage:'Existing Classroom data only; not a retirement certification.'}],
    ['id','name','subject_code','section_name','school_year','term','status','grading_terms','grading_policy','passing_percent','rle_weight_percent','Exported_at','Coverage']);
  const safe = classroomName.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0,50) || 'class';
  await shareWorkbook('BUKLOD_' + safe + '_class_record.xlsx', workbook);
}

// Retain the legacy symbol for callers until they migrate.
export const exportEducationClassCsv = exportEducationClassWorkbook;

/** Shareable roster only: allowlisted name columns; no grades, IDs, account/link details or private contact information. */
export async function exportStudentVerificationList(classroomId:string,classroomName:string){
  const {data:auth,error:authError}=await supabase.auth.getUser();
  if(authError||!auth.user)throw new Error('Sign in as the classroom owner.');
  const {data:classroom,error:classError}=await supabase.from('buklod_education_classrooms')
    .select('id,name,subject_code,section_name,school_year,term').eq('id',classroomId)
    .eq('faculty_user_id',auth.user.id).single();
  if(classError||!classroom)throw new Error('Classroom not found or not authorized.');
  const [activeRes,namesRes]=await Promise.all([
    (supabase as any).rpc('buklod_classroom_grade_import_roster_v1',{p_classroom_id:classroomId}),
    (supabase as any).rpc('buklod_classroom_export_names_v1',{p_classroom_id:classroomId}),
  ]);
  const active=checked(activeRes),names=checked(namesRes);
  if(active.length>=1000||names.length>=1000)throw new Error('Roster may be incomplete; contact the classroom administrator before export.');
  const nameByRoster=new Map(names.map(r=>[r.roster_id,r]));
  const rows=active.map(r=>standardGradeName(nameByRoster.get(r.roster_member_id)??{official_name:r.display_name}))
    .sort((a,b)=>String(a.Surname||a.Original_name).localeCompare(String(b.Surname||b.Original_name),undefined,{sensitivity:'base'})||a.Given_name.localeCompare(b.Given_name));
  const XLSX=await loadXlsxModule();
  const workbook=XLSX.utils.book_new();
  const data=[
    ['Student List for Verification'],
    ['Class',classroom.name],['Subject',classroom.subject_code??''],['Section',classroom.section_name??''],
    ['School year',classroom.school_year??''],['Semester',classroom.term??''],
    ['Please check your own name and report corrections or missing names privately to your faculty. Do not add other students’ personal details.'],
    [],
    ['No.','Surname','Given Name','Middle Initial','Suffix','Name as listed (if review needed)','Correction / Missing Name'],
    ...rows.map((r,i)=>[i+1,r.Surname,r.Given_name,r.Middle_initial,r.Suffix,r.Name_status.startsWith('REVIEW')?r.Original_name:'',''])
  ];
  const sheet=XLSX.utils.aoa_to_sheet(data);
  sheet['!cols']=[{wch:7},{wch:24},{wch:28},{wch:15},{wch:10},{wch:36},{wch:35}];
  XLSX.utils.book_append_sheet(workbook,sheet,'Student List');
  const safe=classroomName.replace(/[^a-zA-Z0-9_-]+/g,'_').slice(0,50)||'class';
  const {data:again,error:againError}=await supabase.auth.getUser();
  if(againError||again.user?.id!==auth.user.id)throw new Error('Account changed; reopen the classroom.');
  await shareWorkbook('BUKLOD_'+safe+'_Student_List_Verification.xlsx',workbook);
}
