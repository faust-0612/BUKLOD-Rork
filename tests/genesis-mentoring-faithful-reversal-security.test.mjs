import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {files} from '../scripts/db-reconcile/mentoring-finance-fixtures.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('dependent achievement uses final exact case, existing audit and ledger evidence, no direct grant',()=>{
 const sql=read('scripts/db-reconcile/mentoring_faithful_reversal_candidate.sql');
 assert.match(sql,/c.session_id=any\(f.qualifying_sessions\)/);
 assert.match(sql,/c.appeal_result='upheld'/);
 assert.match(sql,/d.appeal_result='upheld'/);
 assert.match(sql,/e.source_id=f.qualifying_sessions\[3\]/);
 assert.match(sql,/buklod_mentoring_reward_reversal_evidence_v1\(p_source_key\)/);
 assert.match(sql,/revoke all on function private.buklod_apply_faithful_mentoring_reversal_v1\(text,uuid\) from public,anon,authenticated,service_role/);
 assert.match(sql,/return private.buklod_apply_timed_mentoring_reversal_v1/);
 assert.doesNotMatch(sql,/update private\.buklod_mentoring_finance_operator_cutover_v1/);
});
test('isolated finance runner includes exact existing fixture and new reversal checks',()=>{
 assert.ok(files.indexOf('scripts/db-reconcile/mentoring_faithful_reversal_candidate.sql')>files.indexOf('scripts/db-reconcile/mentoring_reward_finance_operator_candidate.sql'));
 assert.equal(files[files.indexOf('scripts/db-reconcile/mentoring_faithful_reversal_candidate.sql')+1],'tests/fixtures/mentoring-faithful-reversal-pglite-assertions.sql');
 const fixture=read('tests/fixtures/mentoring-faithful-reversal-pglite-assertions.sql');
 for(const x of ['CLOSED_PERIOD_BYPASS','SPENT_BP_BYPASS','PARTIAL_REVERSAL','PENDING_VOID_MUTATED_BALANCE','ACCOUNTING_MISMATCH','WRONG_CASE_BYPASS'])assert.ok(fixture.includes(x));
});
