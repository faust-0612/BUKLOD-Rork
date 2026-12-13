import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('one private ministry proof, active cluster commitment and immutable review revision',()=>{
 const sql=read('scripts/db-reconcile/mentoring_exemption_candidate.sql');
 assert.match(sql,/p_consent is distinct from true/);
 assert.match(sql,/private\.buklod_exemption_member_v1/);
 assert.match(sql,/false,5242880/);
 assert.match(sql,/a\.status='draft' and a\.proof_path=p_path/);
 assert.match(sql,/a\.revision is distinct from p_revision/);
 assert.match(sql,/user_feedback\(user_id,category,title,message,diagnostics\)/);
 assert.match(sql,/No authenticated SELECT or UPDATE policy/);
 assert.match(sql,/grant execute on function public\.buklod_finish_mentoring_exemption_ai_v1\(uuid,uuid,text,text\) to service_role/);
 assert.match(sql,/a\.status='approved'/);
 assert.doesNotMatch(sql,/insert into public\.buklod_points_ledger/i);
});
test('AI worker authenticates caller and uses trusted claimed private object, no client decisions',()=>{
 const edge=read('supabase/functions/buklod-mentoring-exemption-review/index.ts');
 assert.match(edge,/admin\.auth\.getUser\(token\)/);
 assert.match(edge,/p_user_id:user\.id/);
 assert.match(edge,/download\(claim\.proof_path\)/);
 assert.match(edge,/validMagic\(bytes,claim\.mime\)/);
 assert.match(edge,/BUKLOD_EXEMPTION_AI_ENABLED/);
 assert.match(edge,/verdict\.readable&&verdict\.name_matches&&verdict\.qualification_supported&&!verdict\.uncertain/);
 assert.match(edge,/decision="staff_review"/);
 assert.match(edge,/AbortSignal\.timeout\(24000\)/);
 assert.doesNotMatch(edge,/console\.log|console\.error/);
});

test('exemption application directly in lesson dashboard, private one-document flow and consent',()=>{
 const ui=read('src/components/BuklodMentoringExemptionCard.tsx');
 assert.match(ui,/DocumentPicker\.getDocumentAsync/);
 assert.match(ui,/multiple:false/);
 assert.match(ui,/buklod_prepare_mentoring_exemption_v1/);
 assert.match(ui,/buklod_submit_mentoring_exemption_v1/);
 assert.match(ui,/No separate signed recommendation/);
 assert.match(ui,/consent to private processing/);
 assert.match(ui,/current\?\.id!==user\.id/);
 assert.match(read('src/app/scope/buklod-lesson/index.tsx'),/<BuklodMentoringExemptionCard scopeId=\{scopeId\}/);
});

test('staff proof access requires delegated and assigned BSOC reviewer or System Admin; decisions revision-bound',()=>{
 const sql=read('scripts/db-reconcile/mentoring_exemption_candidate.sql');const edge=read('supabase/functions/buklod-mentoring-exemption-review/index.ts');
 assert.match(sql,/a\.user_id<>auth.uid\(\)/);
 assert.match(sql,/c\.assigned_to=auth.uid\(\) and public\.buklod_bsoc_can\('bsoc.support.manage'\)/);
 assert.match(sql,/r\.revoked_at is null/);
 assert.match(sql,/Only System Admin can revoke an approved exemption/);
 assert.match(sql,/'proof_access',auth.uid\(\)/);
 assert.match(edge,/reviewer\.rpc\("buklod_open_mentoring_exemption_proof_v1"/);
 assert.match(edge,/createSignedUrl\(path,60\)/);
});

test('existing BSOC and admin screens expose restricted review UI, never direct private storage access',()=>{
 const ui=read('src/components/BuklodMentoringExemptionReviewCard.tsx');
 assert.match(ui,/action:'staff_document'/);
 assert.match(ui,/buklod_review_mentoring_exemption_v1/);
 assert.match(ui,/buklod_admin_set_exemption_reviewer_v1/);
 assert.doesNotMatch(ui,/storage\.from\(/);
 assert.match(read('src/app/admin/bsoc-support.tsx'),/canManage&&<BuklodMentoringExemptionReviewCard/);
 assert.match(read('src/app/admin/index.tsx'),/<BuklodMentoringExemptionReviewCard systemAdmin/);
});
