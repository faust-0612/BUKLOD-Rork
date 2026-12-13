import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';
const source=fs.readFileSync('src/lib/education/exportAcademicSnapshot.ts','utf8');
const run=async ({wrongId=false,missing=false,shareError=false}={})=>{
 const records={coverage:'academic_snapshot_candidate_not_retirement_certificate',classroom:{id:'class1'},enrollments:[{student_user_id:'student',status:'INACTIVE'}],attendance_sessions:[],attendance_logs:[],grade_items:[],grades:[],categories:[],final_grades:[],cluster_link:null};
 if(missing) delete records.grades;
 const sheets=[];const shares=[];
 const context={supabase:{rpc:async(name)=>({data:name.includes('prepare')?{snapshot_id:'snapshot1'}:{snapshot_id:wrongId?'other':'snapshot1',records}})},loadXlsxModule:async()=>({utils:{book_new:()=>({}),aoa_to_sheet:rows=>rows,book_append_sheet:(w,rows,name)=>sheets.push({name,rows})}}),shareWorkbook:async(name)=>{if(shareError)throw Error('share failed');shares.push(name)}};
 const js=stripTypeScriptTypes(source.replace(/^import .*;$/gm,'').replace('export async function','async function'));
 vm.runInNewContext(js+'\nthis.execute=exportAcademicSnapshot;',context);
 return {execute:()=>context.execute('class1','Test'),sheets,shares};
};
test('one workbook preserves inactive roster and never authorizes retirement',async()=>{
 const x=await run();const result=await x.execute();assert.equal(result.retirementAllowed,false);assert.equal(x.shares.length,1);assert.equal(x.sheets.length,9);assert.ok(x.sheets.find(s=>s.name==='Enrollments').rows[1].includes('INACTIVE'));
});
test('identity mismatch or missing records blocks sharing',async()=>{
 for(const opts of [{wrongId:true},{missing:true}]){const x=await run(opts);await assert.rejects(x.execute());assert.equal(x.shares.length,0);}
});
test('failed share cannot yield a success receipt',async()=>{const x=await run({shareError:true});await assert.rejects(x.execute(),/share failed/);assert.equal(x.shares.length,0);});
