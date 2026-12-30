const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const root=process.env.BUKLOD_TEST_ROOT||path.resolve(__dirname,'..');const read=p=>fs.readFileSync(path.join(root,p),'utf8');
test('private Word answers are encrypted and queue carries reference only',()=>{
 const s=read('src/lib/wordReflectionOutbox.ts');
 assert.match(s,/SecureStore\.setItemAsync\(key\(owner,id\),JSON\.stringify\(answers\)\)/);
 assert.ok(s.indexOf('SecureStore.setItemAsync')<s.indexOf('return enqueueOfflineAction'));
 assert.match(s,/payload:\{devotionalId:id\}/);
 const screen=read('src/app/reflection/[id].tsx');
 assert.match(screen,/cached\?\.data\?\.id===id/);
 assert.match(screen,/if\(!offlineReady\|\|existing\)/);
 assert.match(screen,/saveWordOutbox\(user\.id,id/);
});
test('server replays bind original account and cannot overwrite existing different answers',()=>{
 const s=read('supabase/migrations/20261213211500_word_offline_submission_v1.sql');
 assert.match(s,/v_user is distinct from p_expected_user/);
 assert.match(s,/for update/);
 assert.match(s,/already_completed/);
 assert.match(s,/'conflict',true/);
 assert.match(s,/return public\.complete_my_devotional_v2/);
 const c=read('src/components/BuklodSyncCoordinator.tsx');
 assert.match(c,/p_expected_user:user\.id/);
 assert.match(c,/data\?\.ok!==true\|\|!data\.submission_id/);
});