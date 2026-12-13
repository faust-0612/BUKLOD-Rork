import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const card = read('src/components/BuklodMentoringIntegrityCards.tsx');
const sql = read('scripts/db-reconcile/mentoring_reward_finance_operator_candidate.sql');
const fixtures = read('scripts/db-reconcile/mentoring-finance-fixtures.mjs');

test('the System Admin card confirms exactly one eligible linked award', () => {
  const section = card.slice(card.indexOf('function CaseRewardCorrection'), card.indexOf('function AdminIntegrity'));
  assert.ok(section.length > 0);
  assert.match(section, /selected!==a\.award_id\|\|a\.status!=='QUEUED'/);
  assert.match(section, /p_case:caseId,p_award:a\.award_id,p_confirmed:true/);
  assert.match(section, /Confirm single-award correction/);
  assert.match(section, /Cancel correction/);
  assert.match(section, /without a balance adjustment/);
  assert.match(card, /<CaseRewardCorrection key=\{[^}]+\} caseId=\{[^}]+\}/);
});

test('the database action fails closed and delegates only a case-linked original award', () => {
  const apply = sql.split('create function public.buklod_admin_apply_mentoring_case_award_v1')[1];
  assert.ok(apply);
  const steps = ['System Admin required', 'CONFIRMATION_REQUIRED', 'DISABLED',
    'c.id=p_case and c.session_id=a.session_id', 'a.bp_ledger_id=p_award',
    'CASE_NOT_LINKED', 'buklod_apply_timed_mentoring_reversal_v1(canonical_source,p_case)'];
  let at = -1;
  for (const step of steps) {
    const next = apply.indexOf(step, at + 1);
    assert.ok(next > at, 'Guard missing or out of order: ' + step);
    at = next;
  }
  assert.match(sql, /operator_cutover_v1 values\(true,false\)/);
  assert.match(apply, /from public,anon,authenticated,service_role;\s*grant execute[^;]+to authenticated;/s);
  assert.match(fixtures, /mentoring-reward-finance-operator-pglite-assertions\.sql/);
});
