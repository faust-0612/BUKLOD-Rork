import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('mentoring notices focus the exact session, never a payload-controlled target',()=>{
 const source=read('src/lib/buklodNotificationNavigation.ts');
 const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
 const exports={};
 vm.runInNewContext(compiled,{exports,require:()=>({})});
 const scope='00000000-0000-4000-8000-000000000010',session='00000000-0000-4000-8000-000000000011';
 for(const kind of ['mentoring_session_invited','mentoring_lesson_ready','mentoring_session_verified']){
  assert.equal(exports.resolveBuklodNotificationTarget(kind,{data:{scopeId:scope,sessionId:session}}).path,'/scope/buklod-lesson?scopeId='+scope+'&mentoringSessionId='+session);
  assert.equal(exports.resolveBuklodNotificationTarget(kind,{scope_id:scope,session_id:'/untrusted'}).path,'/notifications');
 }
});
test('canonical and release assessments confirm only after their official submission',()=>{
 for(const path of ['src/app/learn/lesson.tsx','src/app/mentoring/index.tsx']) assert.match(read(path),/await confirmSavedMentoringResponse\(mentoringSessionId\)/);
 const helper=read('src/lib/buklodMentoringSubmission.ts');
 assert.match(helper,/confirmation_received/);
 assert.doesNotMatch(helper,/reward|points|verified successfully/i);
});
