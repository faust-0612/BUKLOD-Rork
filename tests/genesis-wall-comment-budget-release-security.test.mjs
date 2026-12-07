import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('observed live budget is shared across replies/comments and creators, with private ACL and transaction serialization',()=>{
 const s=read('tests/fixtures/genesis-wall-comment-budget-live-definition.sql');for(const marker of ["'r36_engager_comment','r36_engager_reply','community_comment'","v_total + p_points <= 20 and v_pair + p_points <= 6","Asia/Manila","pg_advisory_xact_lock","p_user_id = p_creator_id","qualification_state='qualified'","char_length","fresh transaction snapshot","revoke all on function"])assert.ok(s.includes(marker),marker);
 const r=read('scripts/db-reconcile/run-genesis-wall-comment-budget-fixture.mjs');assert.match(r,/8331e58c239e5df98692cbb5d0c3ded0/);assert.match(r,/eleventh across all posts denied/);assert.match(r,/fourth across same creator posts denied/);
});
test('exact Android artifact QA retains all approved critical safety suites',()=>{
 const w=read('.github/workflows/genesis-206-coordinated-final-export-qa.yml');
 for(const marker of ['run-genesis-wall-comment-budget-fixture.mjs','run-genesis-mentoring-finance-standby-fixture.mjs','run-genesis-ad-coverage-fixture.mjs','genesis-wall-outbox-composer-navigation.test.mjs','genesis-word-monthly-progress-faith-navigation.test.mjs','academy-qr-browser-security.test.mjs','genesis-android-production-promotion.test.cjs'])assert.ok(w.includes(marker),marker);
 assert.match(w,/GENESIS|Genesis/);
});
