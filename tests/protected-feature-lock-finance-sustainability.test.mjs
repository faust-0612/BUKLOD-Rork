import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BUKLOD_MIN_COST_COVERAGE, BUKLOD_RESOURCE_BUDGETS, assessResourceBudget, assessOperatingCostCoverage, assessRecordedSettlementCoverage } from '../src/lib/buklodFinanceSustainability.ts';
test('exact 2x coverage is required; a shortfall of one cent fails', () => {
  assert.equal(BUKLOD_MIN_COST_COVERAGE, 2);
  assert.equal(assessOperatingCostCoverage(200, 100, true).status, 'covered');
  assert.equal(assessOperatingCostCoverage(199.99, 100, true).status, 'below-target');
  assert.equal(assessOperatingCostCoverage(200, 101, true).status, 'below-target');
});
test('unconfirmed, invalid and zero recorded costs cannot indicate full coverage', () => {
  for (const x of [null, undefined, NaN, Infinity, -1, '100']) assert.equal(assessOperatingCostCoverage(200, x, true).status, 'unavailable');
  assert.equal(assessOperatingCostCoverage(200, 100, false).ratio, null);
  assert.deepEqual(assessOperatingCostCoverage(50, 0, true), {status:'zero-recorded-cost',ratio:null,surplusPhp:50});
});
test('settlement coverage uses retained less tax and never provisional or mismatched amounts', () => {
  const s = {status:'FINALIZED',finalized_at:'2026-11-30T00:00:00Z',buklod_retained_php:210,tax_reserve_php:10,operating_cost_php:100};
  assert.equal(assessRecordedSettlementCoverage(s).ratio, 2);
  assert.equal(assessRecordedSettlementCoverage({...s,status:'OPEN'}).ratio, null);
  assert.equal(assessRecordedSettlementCoverage({...s,finalized_at:null}).ratio, null);
  assert.equal(assessRecordedSettlementCoverage({...s,tax_reserve_php:211}).ratio, null);
});
test('decimal operational budgets have distinct warning and target boundaries, not quotas', () => {
  for (const [key, limits] of Object.entries(BUKLOD_RESOURCE_BUDGETS)) {
    assert.equal(assessResourceBudget(key, limits.target), 'within-target');
    assert.equal(assessResourceBudget(key, limits.target+1), 'above-target');
    assert.equal(assessResourceBudget(key, limits.warning), 'warning');
    assert.equal(assessResourceBudget(key, null), 'unknown');
  }
  assert.equal(BUKLOD_RESOURCE_BUDGETS.database.target,300_000_000);
});
test('owner governance requires verified cost coverage and retains production and integrity gates', () => {
  const doc = readFileSync(new URL('../AGENTS.md', import.meta.url), 'utf8');
  assert.match(doc,/at least 2x total actual operating cost/);
  assert.match(doc,/No automatic paid upgrade/);
  assert.match(doc,/Preserve existing essential scope, security, financial, academic, RC and production delivery gates/);
  const capacity = readFileSync(new URL('../src/app/admin/backend-capacity.tsx', import.meta.url),'utf8');
  const reports = readFileSync(new URL('../src/app/admin/reports-center.tsx', import.meta.url),'utf8');
  assert.match(capacity,/assessResourceBudget\('database', report.database.bytes\)/);
  assert.match(reports,/assessRecordedSettlementCoverage\(settlement\)/);
  assert.match(reports,/not proof of total business cost coverage/);
});
