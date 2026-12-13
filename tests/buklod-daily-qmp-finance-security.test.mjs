import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(p,'utf8');
const settlement=read('supabase/finance-dev/monthly_daily_weight_settlement_candidate.sql');
const preview=read('supabase/finance-dev/daily_qmp_preview_v1.sql');
test('DEV finance candidate fails closed: no default cutover, private tables and locks',()=>{
 assert.match(settlement,/enabled boolean NOT NULL DEFAULT false/i);
 assert.match(settlement,/CHECK\(NOT enabled OR first_period_key IS NOT NULL\)/i);
 for(const table of ['buklod_pf_daily_weight_cutover_v1','buklod_pf_daily_weight_month_locks_v1']){
  assert.ok(settlement.includes('ALTER TABLE private.'+table+' ENABLE ROW LEVEL SECURITY'));
  assert.ok(settlement.includes('REVOKE ALL ON TABLE private.'+table+' FROM PUBLIC,anon,authenticated'));
 }
 assert.match(settlement,/BEFORE UPDATE OR DELETE\s+ON private\.buklod_pf_daily_weight_month_locks_v1/i);
 assert.match(settlement,/REVOKE ALL ON FUNCTION private\.buklod_pf_lock_daily_weight_month_v1\(text,uuid,bigint\) FROM PUBLIC,anon,authenticated/i);
 assert.match(settlement,/IF v_count<>v_end-v_start OR v_bad<>0 THEN RAISE EXCEPTION/i);
 assert.match(settlement,/v_actor is null or not public\.buklod_is_system_admin\(\)/i);
 assert.match(settlement,/not v_cfg\.economics_enabled or not v_cfg\.settlement_enabled/i);
 assert.match(settlement,/pg_advisory_xact_lock/);
 assert.match(settlement,/Conflicting frozen month/);
 assert.match(preview,/REVOKE ALL ON FUNCTION private\.buklod_pf_daily_qmp_preview_v1\(text\) FROM PUBLIC, anon, authenticated/i);
 assert.doesNotMatch(preview,/\b(?:INSERT|UPDATE|DELETE)\s+(?:INTO\s+|FROM\s+)?private\./i);
});
test('Coverage audit is read-only and does not expose source identifiers or infer awards',()=>{
 const audit=read('supabase/finance-dev/bp_qmp_coverage_audit.sql');
 assert.match(audit,/q\.user_id=bp\.user_id and q\.source_event_key=bp\.source_key/);
 assert.match(audit,/requires_adapter_reconciliation/);
 assert.doesNotMatch(audit,/\b(?:INSERT|UPDATE|DELETE|GRANT|CREATE)\s+(?:INTO\s+|FROM\s+)?(?:private|public)\./i);
 assert.match(audit,/select bp\.activity_type,count\(\*\) as positive_bp_rows/i);
});
