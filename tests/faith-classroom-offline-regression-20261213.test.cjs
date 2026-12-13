const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=process.env.BUKLOD_TEST_ROOT||path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
test('faith keeps account fence and only approved server receipt clears lesson draft',()=>{
 const r=read('src/app/reflection/[id].tsx');
 assert.match(r,/key=\{\(user\?\.id/);
 const l=read('src/components/LearningQuestionResponse.tsx');
 assert.match(l,/if\(approved\)\{await clearLessonLocalDraft/);
 assert.match(l,/verified.user\?\.id!==owner/);
 const q=read('src/lib/wordReflectionOutbox.ts');
 assert.ok(q.indexOf('SecureStore.setItemAsync')<q.indexOf('return enqueueOfflineAction'));
});
test('classroom receipt matches exact original request and retains server authorization',()=>{
 const q=read('scripts/db-reconcile/classwork-offline-submit-candidate.sql');
 assert.match(q,/security invoker/);
 assert.match(q,/u is distinct from p_expected_user/);
 assert.match(q,/where id=p_request_id/);
 assert.match(q,/a.closes_at<now\(\)/);
 const c=read('src/app/profile/buklod-classroom-work.tsx');
 assert.match(c,/row.id===d.requestId&&row.student_user_id===owner/);
 assert.match(c,/getOfflineQueueSnapshot\(\)\)\.items\.some/);
});
