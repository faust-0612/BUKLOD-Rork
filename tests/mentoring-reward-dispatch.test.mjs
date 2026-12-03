import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const sql=read('scripts/db-reconcile/mentoring_reward_dispatch_candidate.sql'), schedule=read('scripts/db-reconcile/mentoring_worker_schedule_candidate.sql'), gate=read('scripts/sql/genesis-206-backend-catalog-gate.sql');
test('reward worker disabled, requires coordinated cutovers, calls source-only consumers and bounded lanes',()=>{
 assert.match(sql,/values\(true,false\)/);
 for(const name of ['mentoring_assessment','mentoring_worker','mentor_accountability','timed_reward','mentoring_share','mentoring_extended_reward'])assert.ok(sql.includes('buklod_'+name+'_cutover_v1 where singleton and enabled'));
 assert.match(sql,/pg_try_advisory_xact_lock/);
 assert.match(sql,/partition by c.lane/);
 assert.match(sql,/rn<=l/);
 assert.match(sql,/buklod_credit_verified_mentoring_reward_v1\(r.k\)/);
 assert.match(sql,/buklod_credit_mentoring_activity_share_v1\(r.activity,r.mentee_id,r.item\)/);
 assert.match(sql,/buklod_credit_faithful_mentor_initial_v1\(r.mentor_id\)/);
 assert.match(sql,/attempt_no>=24/);
 assert.doesNotMatch(sql,/insert into public\.buklod_points_ledger|insert into private\.buklod_community_qmp_events/);
});
test('service-only worker, audit requeue, explicit scheduler and catalog registration',()=>{
 assert.match(sql,/grant execute on function public\.buklod_dispatch_mentoring_rewards_v1\(integer\) to service_role/);
 assert.match(sql,/buklod_is_system_admin/);
 assert.match(sql,/insert into private\.buklod_mentoring_dispatch_review_audit_v1/);
 for(const name of ['buklod-mentor-accountability-v1','buklod-mentor-finalization-v1','buklod-mentor-reward-dispatch-v1']){
  assert.ok(schedule.includes(name));assert.ok(gate.includes(name));
 }
 assert.doesNotMatch(schedule,/set enabled=true/i);
 assert.match(gate,/public.buklod_dispatch_mentoring_rewards_v1\(integer\)/);
});

test('monthly recognition credit totals read matched existing receipts and never award or modify balances',()=>{
 const report=read('scripts/db-reconcile/mentoring_admin_faith_monthly_candidate.sql');
 assert.match(report,/b.id=q.bp_ledger_id/);
 assert.match(report,/e.id=q.qmp_event_id/);
 assert.match(report,/q.state='credited'/);
 assert.match(report,/private.buklod_mentoring_report_principal_ok_v1/);
 assert.doesNotMatch(report,/insert into|delete from|update public\./i);
});
