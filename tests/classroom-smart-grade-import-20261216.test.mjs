import test from 'node:test';
import assert from 'node:assert/strict';
import {wordGradeTables} from '../supabase/functions/_shared/classroomGradeWord.mjs';
import {previewGradeRows,combineComponents,detectTerm,isMajorExamLabel,resolveGradeColumn,standardGradeName,previewEditedGrade,readSemesterGradeTemplate,reconcileSemesterTemplate,academicDate,suggestAcademicCutoffs,semesterDateTerm} from '../src/lib/education/smartGradeImport.mjs';
const roster=[{student_user_id:'a',display_name:'Juan Dela Cruz',status:'ACTIVE'},{student_user_id:'b',display_name:'Ana Santos',status:'ACTIVE'},{student_user_id:'c',display_name:'Ana Santos',status:'ACTIVE'}];
const items=[{id:'q1',title:'Quiz 1',points_possible:20,term_key:'PRELIM'},{id:'q2',title:'Quiz 2',points_possible:10,term_key:'FINALS'}];
const preview=rows=>previewGradeRows([{name:'Grades',rows}],roster,items,'PRELIM');
test('zero differs from missing, reversed names match, duplicates are not guessed',()=>{const r=preview([['Student Name','Quiz 1'],['Dela Cruz, Juan',0],['Ana Santos',8],['Juan Dela Cruz',''],['Juan Dela Cruz',21]]);assert.equal(r.records.length,1);assert.equal(r.records[0].score,0);assert.equal(r.issues.length,2)});
test('conflicting duplicates are excluded',()=>{assert.equal(preview([['Student','Quiz 1'],['Juan Dela Cruz',5],['Juan Dela Cruz',6]]).records.length,0)});
test('contradictory identifier is not guessed',()=>{assert.equal(preview([['Student','Student_ID','Quiz 1'],['Juan Dela Cruz','b',5]]).records.length,0)});
test('required RLE, explicit zero, academic-only and invalid weights',()=>{assert.equal(combineComponents(90,85,60,true),88);assert.equal(combineComponents(90,null,60,true),null);assert.equal(combineComponents(90,0,60,true),54);assert.equal(combineComponents(94,null,100,false),94);assert.throws(()=>combineComponents(90,85,100,true))});

const exams=['PRELIM','MIDTERM','SEMIFINALS','FINALS'].map(t=>({id:'e'+t,title:'Major Exam',points_possible:100,term_key:t,category_type:'EXAM',category_weight:t==='MIDTERM'?50:40}));
test('term aliases include pre-final and reject ambiguous terms',()=>{
  for(const [s,t] of [['Preliminary','PRELIM'],['Mid-term','MIDTERM'],['Semi','SEMIFINALS'],['Semi-Finals','SEMIFINALS'],['Pre-final','SEMIFINALS'],['Finals','FINALS']]) assert.equal(detectTerm(s),t);
  assert.equal(detectTerm('Prelim Midterm'),null);
});
test('mixed sheets map period exams and ordinary quizzes without a fixed exam weight',()=>{
  const q={id:'q',title:'Quiz 1',points_possible:20,term_key:'MIDTERM',category_type:'QUIZ',category_weight:20};
  const r=previewGradeRows([{name:'Semi',rows:[['Name','Major Exam (40%)'],['Dela Cruz, Juan',85]]},{name:'Midterm',rows:[['Name','Quiz 1','Major Exam 50%'],['Juan Dela Cruz',15,90]]},{name:'Exam records',rows:[['Name','Finals'],['Juan Dela Cruz',95]]}],roster,[...exams,q],'AUTO');
  assert.deepEqual(r.records.map(x=>x.item_id),['eSEMIFINALS','q','eMIDTERM','eFINALS']);
  assert.equal(r.issues.length,0);
});
test('weights and conflicting terms require review, never silently remap',()=>{
  assert.match(resolveGradeColumn('Major Exam 40%','Midterm',exams).reason,/differs/);
  assert.match(resolveGradeColumn('Finals','Midterm',exams).reason,/Conflicting/);
  assert.match(resolveGradeColumn('Midterm','Sheet1',[{id:'q',title:'Midterm',term_key:'MIDTERM',category_type:'QUIZ',points_possible:20}]).reason,/Major Exam/);
  assert.equal(isMajorExamLabel('CHN2 Midterm Exam'),true);
  assert.equal(isMajorExamLabel('Midterm practice exam'),false);
  assert.equal(isMajorExamLabel('Midterm Quiz 1'),false);
});

const clinical={id:'rle1',title:'RLE Final Grade',points_possible:100,term_key:'FINALS',category_weight:40,source_ref:'classroom:rle:final:v1'};
test('separate RLE final records map once and retain a validated percent',()=>{
 const r=previewGradeRows([{name:'RLE Final',rows:[['Student Name','Final Grade'],['Juan Dela Cruz','85%']]}],roster,[clinical],'AUTO');
 assert.equal(r.records.length,1);assert.equal(r.records[0].score,85);assert.equal(r.records[0].term_key,'RLE');
 assert.match(resolveGradeColumn('RLE Grade','Mid-term',[clinical]).reason,/non-final/);
 assert.match(resolveGradeColumn('RLE 50%','RLE Final',[clinical]).reason,/differs/);
 assert.match(resolveGradeColumn('RLE Grade','RLE Final',[]).reason,/Configure/);
});
test('verified institutional ID resolves homonyms and pending account retains roster identity',()=>{
 const pending=[{roster_member_id:'r1',student_user_id:null,official_student_no:'2026-001',display_name:'Ana Santos',status:'PENDING_ACCOUNT'},{roster_member_id:'r2',student_user_id:'b',official_student_no:'2026-002',display_name:'Ana Santos',status:'ACTIVE'}];
 const r=previewGradeRows([{name:'Prelim',rows:[['Student Name','Student Number','Quiz 1'],['Ana Santos','2026-001',18],['Ana Santos','2026-002',19],['Other Name','2026-002',20]]}],pending,items,'AUTO');
 assert.equal(r.records.length,2);assert.equal(r.records[0].roster_member_id,'r1');assert.equal(r.records[0].student_id,null);assert.equal(r.records[1].student_id,'b');assert.equal(r.issues.length,1);
});
test('Word tables share the same matching engine without executing content',()=>{
 const xml='<w:document><w:p><w:r><w:t>RLE Final</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:t>Student Name</w:t></w:p></w:tc><w:tc><w:p><w:t>Final Grade</w:t></w:p></w:tc></w:tr><w:tr><w:tc><w:p><w:t>Juan Dela Cruz</w:t></w:p></w:tc><w:tc><w:p><w:t>85</w:t></w:p></w:tc></w:tr></w:tbl></w:document>';
 const matrices=wordGradeTables(xml,'clinical.docx');
 const r=previewGradeRows(matrices,roster,[clinical],'AUTO');assert.equal(r.records.length,1);assert.equal(r.records[0].score,85);
 assert.throws(()=>wordGradeTables(xml.replace('<w:tc>','<w:tc><w:gridSpan w:val="2"/>'),'clinical.docx'));
});
test('duplicate IDs never guess a student',()=>{
 const bad=[{roster_member_id:'r1',student_user_id:null,official_student_no:'X',display_name:'Ana Santos',status:'PENDING_ACCOUNT'},{roster_member_id:'r2',student_user_id:'b',official_student_no:'X',display_name:'Ana Santos',status:'ACTIVE'}];
 const r=previewGradeRows([{name:'Prelim',rows:[['Student Number','Quiz 1'],['X',17]]}],bad,items);
 assert.equal(r.records.length,0);assert.equal(r.issues.length,1);
});

test('official name columns preserve compound surname, given names and middle initial',()=>{
 const x=standardGradeName({surname:'Dela Cruz',first_name:'Juan Miguel',middle_name:'Santos',suffix:'Jr.',official_name:'Dela Cruz, Juan Miguel S.'});
 assert.deepEqual([x.Surname,x.Given_name,x.Middle_initial,x.Suffix],['Dela Cruz','Juan Miguel','S.','Jr.']);
 const y=standardGradeName({official_name:'De los Reyes, Ana Maria R.'});
 assert.deepEqual([y.Surname,y.Given_name,y.Middle_initial],['De los Reyes','Ana Maria','R.']);
 assert.equal(standardGradeName({official_name:'Juan Miguel Dela Cruz'}).Name_status,'REVIEW_NAME');
});
test('editing a score instantly recalculates the academic plus RLE final without mutating original fields',()=>{
 const rows=[{item_id:'a',category_id:'c',points_possible:100,score:80,status:'RELEASED'},{item_id:'r',source_ref:'classroom:rle:final:v1',points_possible:100,score:85,status:'RELEASED'}];
 const terms=[{key:'PRELIM',weight_percent:100}],categories=[{id:'c',term_key:'PRELIM',name:'Exam',weight_percent:100}];
 assert.equal(previewEditedGrade(rows,terms,categories,40).final,88);
 assert.equal(previewEditedGrade(rows,terms,categories,40,{a:'100'}).final,94);
 assert.equal(previewEditedGrade(rows,terms,categories,40,{r:'90'}).final,90);
 assert.equal(previewEditedGrade(rows,terms,categories,40,{a:''}).final,null);
 assert.equal(previewEditedGrade(rows,terms,categories,40,{a:'101'}).final,null);
 assert.equal(rows[0].score,80);
});
test('academic-only preview uses released grades, explicit zero and approved category weights',()=>{
 const rows=[{item_id:'q',category_id:'qcat',points_possible:20,score:20,status:'RELEASED'},{item_id:'e',category_id:'ecat',points_possible:100,score:80,status:'RELEASED'}];
 const terms=[{key:'MIDTERM',weight_percent:100}],categories=[{id:'qcat',term_key:'MIDTERM',name:'Quizzes',weight_percent:60},{id:'ecat',term_key:'MIDTERM',name:'Exam',weight_percent:40}];
 assert.equal(previewEditedGrade(rows,terms,categories,0).final,96);
 assert.equal(previewEditedGrade(rows,terms,categories,0,{q:'0'}).final,66);
 assert.equal(previewEditedGrade([{...rows[0],status:'DRAFT'},rows[1]],terms,categories,0).final,null);
});

test('semester-wide grading pattern applies explicit category weights to all four periods',()=>{
 const x=readSemesterGradeTemplate([{name:'Grading Template',rows:[['Category','Weight %'],['Quizzes','60%'],['Major Exam','40%']]}]);
 assert.equal(x.categories.length,8);assert.equal(x.terms,null);
 assert.equal(x.categories.find(c=>c.term_key==='MIDTERM'&&c.name==='Major Exam').weight_percent,40);
 assert.throws(()=>readSemesterGradeTemplate([{name:'Template',rows:[['Category','Weight'],['Quizzes',30],['Major Exam',40]]}]));
});
test('existing exported Grade Settings and Class Info reproduce the saved semester rules without duplicate categories',()=>{
 const terms=['PRELIM','MIDTERM','SEMIFINALS','FINALS'].map((key,i)=>({key,label:key,weight_percent:[20,25,25,30][i]}));
 const categories=terms.flatMap(t=>[{term_key:t.key,name:'Quizzes',weight_percent:60},{term_key:t.key,name:'Major Exam',weight_percent:40}]).map((x,i)=>({...x,id:'c'+i,client_key:'c'+i}));
 const x=readSemesterGradeTemplate([{name:'Grade Settings',rows:[['id','term_key','name','weight_percent'],...categories.map(c=>[c.id,c.term_key,c.name,c.weight_percent])]},{name:'Class Info',rows:[['grading_terms'],[JSON.stringify(terms)]]}]);
 const preview=reconcileSemesterTemplate(x,terms,categories);
 assert.equal(preview.same,true);assert.equal(preview.categories[0].id,'c0');assert.deepEqual(preview.omittedExisting,[]);
});
test('changed rules preserve category IDs and flag omissions instead of deleting existing data',()=>{
 const periods=['PRELIM','MIDTERM','SEMIFINALS','FINALS'];
 const terms=periods.map(key=>({key,label:key,weight_percent:25}));
 const current=periods.flatMap((key,i)=>[{id:'q'+i,client_key:'q'+i,term_key:key,name:'Quizzes',weight_percent:60},{id:'e'+i,client_key:'e'+i,term_key:key,name:'Major Exam',weight_percent:40}]);
 const x=readSemesterGradeTemplate([{name:'Template',rows:[['Category','Weight'],['Quizzes',50],['Major Exam',50]]}]);
 const preview=reconcileSemesterTemplate(x,terms,current);
 assert.equal(preview.same,false);assert.equal(preview.categories[0].id,'q0');assert.equal(preview.categories[0].weight_percent,50);
 const other=readSemesterGradeTemplate([{name:'Template',rows:[['Category','Weight'],['Major Exam',100]]}]);
 assert.equal(reconcileSemesterTemplate(other,terms,current).omittedExisting.length,4);
});

test('dated academic coverage maps boundary dates and never guesses outside the semester',()=>{
 const start='2027-01-01',end='2027-05-31',cuts=['2027-02-10','2027-03-20','2027-04-30'];
 assert.equal(academicDate('2027-02-29'),null);
 assert.equal(academicDate('2028-02-29'),'2028-02-29');
 assert.equal(semesterDateTerm(start,end,cuts,'2027-02-10'),'PRELIM');
 assert.equal(semesterDateTerm(start,end,cuts,'2027-02-11'),'MIDTERM');
 assert.equal(semesterDateTerm(start,end,cuts,'2027-03-21'),'SEMIFINALS');
 assert.equal(semesterDateTerm(start,end,cuts,'2027-05-01'),'FINALS');
 assert.equal(semesterDateTerm(start,end,cuts,'2026-12-31'),null);
 assert.equal(semesterDateTerm(start,end,cuts,'2027-06-01'),null);
 assert.equal(semesterDateTerm(start,end,[cuts[1],cuts[0],cuts[2]],'2027-01-01'),null);
 const proposed=suggestAcademicCutoffs(start,end);assert.equal(proposed.length,3);
 assert.equal(semesterDateTerm(start,end,proposed,end),'FINALS');
});

// Exercise the Edge route without a cloud account. The transport simulates a
// permission change while the handler is parsing the downloaded class list.
test('roster upload binds the signed-in faculty, rechecks on save and rejects a revoked DOCX preview',async()=>{
 const {readFileSync}=await import('node:fs');
 const {default:ts}=await import('typescript');
 const code=readFileSync(new URL('../supabase/functions/buklod-classroom-roster-import/index.ts',import.meta.url),'utf8');
 const {outputText}=ts.transpileModule(code,{compilerOptions:{
   target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true,
 }});
 let handle,downloads=0,removed=0,allowed=true,canReadGrades=false;
 const calls=[];
 const client={
   auth:{getUser:async()=>({data:{user:{id:'faculty'}}})},
   rpc(name,args){
     if(name==='buklod_classroom_grade_import_roster_v1'){
       return {select:()=>({limit:async()=>canReadGrades?{data:[]}:{data:null,error:{code:'42501'}}})};
     }
     calls.push({name,args});
     return allowed?{data:true}:{error:{code:'42501'}};
   },
   storage:{from:()=>({
     download:async()=>{downloads++;allowed=false;return {data:new Blob(['Student Name\nJuan Dela Cruz\n'])}},
     remove:async()=>{removed++},
   })},
   from:()=>({select:()=>({eq:()=>({range:async()=>({data:[]})})})}),
 };
 const deno={env:{get:k=>k},serve:fn=>{handle=fn}};
 // Model an incompatible ZIP runtime. The unbounded reader must never run.
 let unboundedRead=false;
 const zip={loadAsync:async()=>({files:{},file:()=>({async:()=>{unboundedRead=true}})})};
 const modules=name=>name.startsWith('npm:@supabase/')?{createClient:()=>client}:name.startsWith('npm:jszip@')?zip:{};
 new Function('Deno','exports','require',outputText)(deno,{},modules);
 const send=body=>handle(new Request('https://example.invalid/roster-import',{
   method:'POST',headers:{Authorization:'Bearer test'},body:JSON.stringify({classroom_id:'room',faculty_id:'forged',...body}),
 }));
 const file={name:'names.txt',path:'room/faculty/roster-import/names.txt'};
 assert.equal((await send({...file,path:'room/someone-else/roster-import/names.txt'})).status,400);
 assert.equal((await send({mode:'grade_tables',name:'grade.docx',base64:'AA=='})).status,403);
 canReadGrades=true;
 const unavailable=await send({mode:'grade_tables',name:'grade.docx',base64:'AA=='});
 assert.equal(unavailable.status,400);
 assert.equal((await unavailable.json()).error,'Bounded Word extraction is unavailable.');
 assert.equal(unboundedRead,false);
 assert.equal(downloads,0);
 assert.equal((await send(file)).status,403);
 assert.equal(removed,1);
 assert.equal(calls.length,2);
 assert.ok(calls.every(c=>c.name==='buklod_classroom_roster_import_service_v1'&&
    c.args.p_faculty_id==='faculty'&&c.args.p_classroom_id==='room'));
 assert.equal(calls[0].args.p_rows,null);
 assert.deepEqual(calls[1].args.p_rows.map(r=>r.original_name),['Juan Dela Cruz']);
 assert.equal((await send(file)).status,403);
 assert.equal(downloads,1);
});
