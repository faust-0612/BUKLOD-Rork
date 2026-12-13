import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {files} from '../scripts/db-reconcile/mentoring-finance-fixtures.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('finance cloud job tests exact consumer files and canonical helper definitions, no publication',()=>{
 const r=read('scripts/db-reconcile/run-mentoring-finance-pglite-qa.mjs'),y=read('.eas/workflows/genesis-206-mentoring-finance-qa.yml'),f=read('tests/fixtures/mentoring-finance-pglite-fixture.sql');
 assert.match(r,/import \{files\} from ['"]\.\/mentoring-finance-fixtures\.mjs['"]/);
 assert.match(r,/for\(const path of files\)/);
 for(const n of ['session_reward_consumer','accountability','activity_share','extended_reward_consumer','reward_reversal_evidence','reward_reversal_claimed','reward_finance_queue','reward_finance_operator']){
  const path='scripts/db-reconcile/mentoring_'+n+'_candidate.sql';
  assert.equal(files.filter(file=>file===path).length,1,path);
 }
 const op=files.indexOf('scripts/db-reconcile/mentoring_reward_finance_operator_candidate.sql');
 for(const file of ['mentoring_reward_reversal_evidence_candidate.sql','mentoring_reward_reversal_claimed_candidate.sql','mentoring_reward_finance_queue_candidate.sql']){
  const i=files.indexOf('scripts/db-reconcile/'+file);
  assert.ok(i>=0&&i<op,file);
 }
 assert.ok(files.indexOf('tests/fixtures/mentoring-reward-finance-operator-pglite-assertions.sql')>op);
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

test('actual failing SQL verdict is not converted into a green workflow; exact safe diagnostic is returned to PR',()=>{
 const y=read('.eas/workflows/genesis-206-mentoring-finance-qa.yml');
 assert.match(y,/set-output result "\$status"/);
 assert.match(y,/set-output diagnostic "\$diagnostic"/);
 assert.match(y,/FINANCE_RESULT: \$\{\{ needs.isolated_sql.outputs.result \}\}/);
 assert.match(y,/test "\$FINANCE_RESULT" = success/);
 assert.match(y,/after.verdict.status/);
 assert.match(y,/after.isolated_sql.outputs.diagnostic/);
 assert.match(y,/MENTORING_PGLITE_FINANCE_PASS/);
 assert.match(y,/PIPESTATUS\[0\]/);
});
