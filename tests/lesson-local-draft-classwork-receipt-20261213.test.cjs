const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const root=process.env.BUKLOD_TEST_ROOT||path.resolve(__dirname,'..');const read=p=>fs.readFileSync(path.join(root,p),'utf8');
test('faith lesson saves encrypted draft without bypassing AI checking',()=>{
 const s=read('src/components/LearningQuestionResponse.tsx');
 assert.ok(s.indexOf('if(!online){\n        await saveLessonLocalDraft')<s.indexOf('const validated = await validateAllFields'));
 assert.match(s,/if\(approved\)\{await clearLessonLocalDraft/);
 assert.match(read('src/lib/lessonLocalDraft.ts'),/SecureStore.setItemAsync/);
});
test('classwork holds form until exact server receipt and queue completion',()=>{
 const s=read('src/app/profile/buklod-classroom-work.tsx');
 assert.match(s,/row.id===d.requestId&&row.student_user_id===owner/);
 assert.match(s,/pendingRef.current=\{\.\.\.pendingRef.current,\.\.\.next\}/);
});
