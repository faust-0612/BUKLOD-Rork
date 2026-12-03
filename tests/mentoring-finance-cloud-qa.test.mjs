import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('finance cloud job tests exact consumer files and canonical helper definitions, no publication',()=>{
 const r=read('scripts/db-reconcile/run-mentoring-finance-pglite-qa.mjs'),y=read('.eas/workflows/genesis-206-mentoring-finance-qa.yml'),f=read('tests/fixtures/mentoring-finance-pglite-fixture.sql');
 for(const n of ['session_reward_consumer','accountability','activity_share','extended_reward_consumer'])assert.ok(r.includes("'"+n+"'"));
 assert.match(f,/FUNCTION public\.buklod_award_verification_points_v1/i);
 assert.match(f,/FUNCTION private\.buklod_community_qmp_period_write_guard_v1/i);
 assert.match(y,/github.event.pull_request.number == 1204/);
 assert.doesNotMatch(y,/type: update|eas update|supabase db push/);
});
test('financial assertions check actual retry, atomic rollback, inactivity, canonical shares, initial achievement and immutable period',()=>{
 const s=read('tests/fixtures/mentoring-finance-pglite-assertions.sql');
 for(const marker of ['PARTIAL_BP_COMMIT','ACCOUNTABILITY_BYPASS','EARLY_ACHIEVEMENT','DAILY_SHARE_RETRY_FAILURE','WORD_SHARE_FAILURE','ABAKA_SHARE_FAILURE','INVALIDATION_REVIEW_MISSING','FINALIZED_PERIOD_BYPASS','FINANCE_ACL_BYPASS'])assert.ok(s.includes(marker));
 assert.match(s,/before_bp<>374 or before_qmp<>50/);
});
