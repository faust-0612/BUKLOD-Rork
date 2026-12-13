import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';
const builder=fs.readFileSync('supabase/functions/_shared/academicWorkbook.ts','utf8');
const source=fs.readFileSync('src/lib/education/exportAcademicSnapshot.ts','utf8');
const run=async ({wrongId=false,missing=false,shareError=false}={})=>{
 const records={coverage:'academic_snapshot_candidate_not_retirement_certificate',classroom:{id:'class1'},summary:[],enrollments:[{student_user_id:'student',status:'INACTIVE'}],attendance_sessions:[],attendance_logs:[],grade_items:[],grades:[],categories:[],final_grades:[{status:'LOCKED',computed_grade:89}],cluster_link:null,roster_members:[],grade_adjustments:[],registrar_submissions:[],grading_schemes:[],assessments:[],assessment_attempts:[],classroom_assignments:[],classroom_submissions:[],classroom_performance:[],group_activities:[],group_activity_scores:[],competency_records:[],competencies:[],rle_hours:[],module_progress:[],journals:[],grade_audit:[{reason:'=1+1'}],final_grade_audit:[{reason:'=1+1'}],attendance_mappings:[],attendance_defaults:[],quiz_mappings:[],quiz_results:[],cluster_attendance:[]};
 if(missing) delete records.grades;
 const sheets=[];const shares=[];
 const context={supabase:{rpc:async(name)=>({data:name.includes('prepare')?{snapshot_id:'snapshot1'}:{snapshot_id:wrongId?'other':'snapshot1',records}})},loadXlsxModule:async()=>({utils:{book_new:()=>({}),aoa_to_sheet:rows=>rows,book_append_sheet:(w,rows,name)=>sheets.push({name,rows})}}),shareWorkbook:async(name)=>{if(shareError)throw Error('share failed');shares.push(name)}};
 const js=stripTypeScriptTypes((builder+'\n'+source).replace(/^import .*;$/gm,'').replaceAll('export ',''));
 vm.runInNewContext(js+'\nthis.execute=exportAcademicSnapshot;',context);
 return {execute:()=>context.execute('class1','Test'),sheets,shares};
};
test('one workbook preserves inactive roster and never authorizes retirement',async()=>{
 const x=await run();const result=await x.execute();assert.equal(result.retirementAllowed,false);assert.equal(x.shares.length,1);assert.equal(x.sheets.length,33);assert.ok(x.sheets.find(s=>s.name==='Enrollments').rows[1].includes('INACTIVE'));
});
test('identity mismatch or missing records blocks sharing',async()=>{
 for(const opts of [{wrongId:true},{missing:true}]){const x=await run(opts);await assert.rejects(x.execute());assert.equal(x.shares.length,0);}
});
test('failed share cannot yield a success receipt',async()=>{const x=await run({shareError:true});await assert.rejects(x.execute(),/share failed/);assert.equal(x.shares.length,0);});

test('snapshot includes audit history and locked finals alongside both source logs',async()=>{
 const x=await run();
 await x.execute();
 const rows=name=>x.sheets.find(s=>s.name===name).rows;
 assert.deepEqual([...rows('Final Grades')[1]],[89,'LOCKED']);
 assert.equal(rows('Grade Audit')[1][0],'=1+1');
 for (const name of ['Released Quiz Results','Cluster Attendance','Roster Members','Final Grade Audit']) assert.ok(rows(name));
});

test('retirement worker refuses unauthenticated requests and invalid workbook readback',async()=>{
 const worker=fs.readFileSync('supabase/functions/buklod-classroom-retire/index.ts','utf8');
 let handler;
 const calls=[];
 const context={Request,Response,Deno:{env:{get:()=>''},serve:f=>handler=f},
   academicSheets:()=>[{name:'Grades',rows:[[88]]}],
   XLSX:{utils:{book_new:()=>({}),book_append_sheet:()=>{},aoa_to_sheet:()=>[],sheet_to_json:()=>[[0]]},write:()=>'bytes',read:()=>({Sheets:{Grades:{}}})},
   fetch:async url=>{calls.push(url);return Response.json({id:'owner'})}};
 vm.runInNewContext(stripTypeScriptTypes(worker.replace(/^import .*;$/gm,'')),context);
 const request=headers=>new Request('https://example.org',{method:'POST',headers,body:JSON.stringify({snapshotId:'snap',classroomId:'class'})});
 assert.equal((await handler(request({}))).status,401);
 assert.equal(calls.length,0);
 assert.equal((await handler(request({authorization:'Bearer test'}))).status,422);
 assert.equal(calls.length,2);
 assert.ok(!calls.some(url=>url.includes('commit_archive')));
});
