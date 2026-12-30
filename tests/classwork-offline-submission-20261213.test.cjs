const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const root=process.env.BUKLOD_TEST_ROOT||path.resolve(__dirname,'..');const read=p=>fs.readFileSync(path.join(root,p),'utf8');
test('student cache and encrypted offline submission reference',()=>{
 const s=read('src/app/profile/buklod-classroom-work.tsx');assert.ok(s.indexOf('getOfflineCache<')<s.indexOf('if(!online)'));assert.match(s,/queueClassworkText\(owner,classroomId,assignment.id/);
 const q=read('src/lib/classworkTextOutbox.ts');assert.ok(q.indexOf('SecureStore.setItemAsync')<q.indexOf('return enqueueOfflineAction'));assert.match(q,/payload:\{classroomId,assignmentId,requestId:draft.requestId\}/);
});
test('classwork candidate retains RLS and uses original receipt and server clock',()=>{
 const q=read('scripts/db-reconcile/classwork-offline-submit-candidate.sql');assert.match(q,/security invoker/);assert.match(q,/u is distinct from p_expected_user/);assert.match(q,/is_student/);assert.match(q,/where id=p_request_id/);assert.match(q,/a.closes_at<now\(\)/);assert.match(q,/'SUBMITTED',now\(\)/);
});
