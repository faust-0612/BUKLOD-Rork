import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const sql=readFileSync('supabase/migrations/20261129100000_buklod_comment_budget_internal_rpc_hardening.sql','utf8');
test('shared credit budget covers pending and claimed legacy and current comment sources',()=>{
  assert.match(sql,/activity_type in \('r36_engager_comment','community_comment'\)/);
  assert.match(sql,/l\.direction='credit'/);
  assert.doesNotMatch(sql,/l\.claim_state/);
  assert.match(sql,/v_total \+ p_points <= 20 and v_pair \+ p_points <= 6/);
  assert.match(sql,/Asia\/Manila/);
  assert.match(sql,/pg_advisory_xact_lock/);
  assert.match(sql,/l\.source_key=p_source_key/);
});
test('known public mint and reconciliation permissions are revoked, preserving owner/service access',()=>{
  assert.match(sql,/revoke execute on function public\.credit_community_social_points_v2\(uuid,text,text,uuid\) from public, anon, authenticated/);
  assert.match(sql,/revoke execute on function public\.reconcile_weekly_consistency_v2\(uuid,date\) from public, anon, authenticated/);
  assert.match(sql,/revoke execute on function public\.reconcile_ministry_service_points_v2\(uuid\) from public, anon, authenticated/);
  assert.match(sql,/grant execute on function public\.reconcile_stage_completion_points\(uuid\) to authenticated/);
  assert.match(sql,/has_function_privilege\('anon'/);
});
test('forward-only, no historical ledger changes or replacing active policy config',()=>{
  assert.doesNotMatch(sql,/\b(update|delete from|truncate)\s+public\.buklod_points_ledger/i);
  assert.doesNotMatch(sql,/\b(update|delete from)\s+private\.buklod_r36_economy_policy_versions/i);
  assert.match(sql,/source drift; reconcile before applying/);
  assert.match(sql,/extract\(isodow from p_week_start\) <> 1/);
});
