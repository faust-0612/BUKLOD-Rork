import test from 'node:test';
import assert from 'node:assert/strict';
import {previewGradeRows,combineComponents,detectTerm,isMajorExamLabel,resolveGradeColumn} from '../src/lib/education/smartGradeImport.mjs';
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
