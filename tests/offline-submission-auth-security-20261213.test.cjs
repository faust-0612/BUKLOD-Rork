const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const root=process.env.BUKLOD_TEST_ROOT||path.resolve(__dirname,'..');const read=p=>fs.readFileSync(path.join(root,p),'utf8');
test('offline submission candidates enforce original principal and do not grant anonymous execution',()=>{
 const word=read('supabase/migrations/20261213211500_word_offline_submission_v1.sql');
 const cls=read('scripts/db-reconcile/classwork-offline-submit-candidate.sql');
 assert.match(word,/v_user is distinct from p_expected_user/);
 assert.match(word,/buklod_require_active_cluster_membership\(v_user\)/);
 assert.match(word,/revoke all on function public\.complete_my_offline_word_v1[^;]+from public,anon/);
 assert.match(cls,/security invoker/);
 assert.match(cls,/u is distinct from p_expected_user/);
 assert.match(cls,/is_student/);
 assert.match(cls,/revoke all on function public\.buklod_submit_offline_classwork_v1[^;]+from public,anon/);
 const c=read('src/components/BuklodSyncCoordinator.tsx');
 assert.match(c,/item\.userId!==user\.id/);
});
