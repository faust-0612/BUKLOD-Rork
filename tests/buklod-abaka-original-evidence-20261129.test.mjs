import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(p,'utf8');
const s=read('supabase/migrations/20261129150000_buklod_abaka_original_evidence_v2.sql'),c=read('src/components/BuklodSyncCoordinator.tsx'),u=read('src/app/faith/abc/[lessonId].tsx'),cut=read('scripts/release/buklod-abaka-original-evidence-cutover.sql');
test('exact 28 original lessons each require five canonical answer blocks',()=>{
 const rows=[...s.matchAll(/\('((?:prelim|lesson)-\d\d)',array\[([^\]]+)\]::text\[\]\)/g)];
 assert.equal(rows.length,28);
 assert.equal(new Set(rows.map(x=>x[1])).size,28);
 for(const row of rows)assert.equal(row[2].split(',').length,5);
 assert.match(s,/jsonb_object_keys\(p_answers\)/);
 assert.match(s,/v_actor is distinct from p_expected_user/);
 assert.match(s,/unique\(user_id,homework_hash\)/);
 assert.match(s,/pg_advisory_xact_lock/);
});
test('online and offline use account-bound evidence, no silent legacy fallback',()=>{
 assert.match(u,/complete_my_abc_growth_lesson_v2/);
 assert.match(c,/complete_my_abc_growth_lesson_v2/);
 assert.match(c,/originalAbakaAnswerKey\(lessonId,item.userId!/);
 assert.match(c,/data\?\.completed!==true/);
 assert.doesNotMatch(c,/'complete_my_abc_growth_lesson_v1'/);
 assert.match(u,/await AsyncStorage.setItem\(accountAnswerKey, JSON.stringify\(answers\)\)/);
});
test('legacy cutover is separate from migration and preserves prior completion',()=>{
 assert.match(s,/return public.complete_my_abc_growth_lesson_v1\(v_lesson\)/);
 assert.doesNotMatch(s,/revoke execute on function public.complete_my_abc_growth_lesson_v1/);
 assert.match(cut,/revoke execute on function public.complete_my_abc_growth_lesson_v1/);
});
