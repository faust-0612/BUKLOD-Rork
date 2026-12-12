import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('verified session analytics count one group, separate learner completions, exact month and protected account exclusion',()=>{
 const sql=read('scripts/db-reconcile/mentoring_admin_faith_monthly_candidate.sql');
 assert.match(sql,/min\(v.verified_at\) verified_at/);
 assert.match(sql,/group by s.id,s.mentor_id,s.scope_id,s.ended_at/);
 assert.match(sql,/v.verified_at>=month_start and v.verified_at<month_end/);
 assert.match(sql,/private.buklod_mentoring_report_principal_ok_v1/);
 assert.match(sql,/dense_rank\(\) over\(order by sessions desc,completions desc\)/);
 assert.match(sql,/'unique_mentees'/);
 assert.match(sql,/'awaiting_verification'/);
 assert.match(sql,/where kind not in \('legacy_mentor_report','dual_verified_session'\)/);
 assert.doesNotMatch(sql,/insert into|delete from|update public\./i);
});
test('reports matched actual credit receipts rather than planned points and makes unavailable features explicit',()=>{
 const sql=read('scripts/db-reconcile/mentoring_admin_faith_monthly_candidate.sql'),ui=read('src/components/BuklodAdminFaithMonthlyReport.tsx');
 assert.match(sql,/b.id=q.bp_ledger_id/);
 assert.match(sql,/e.id=q.qmp_event_id/);
 assert.match(sql,/q.state='credited'/);
 assert.match(sql,/r.credited_at>=month_start and r.credited_at<month_end/);
 assert.match(sql,/'timed_mentoring',timed/);
 assert.match(sql,/'Notebook','SALIKSIK','finalized payout settlement and reversal reconciliation'/);
 assert.match(ui,/Matched credited receipts this month/);
 assert.match(ui,/Cluster rankings · top 100/);
 assert.match(ui,/Verified session report · latest 100/);
 assert.match(ui,/not payout or cash settlement amounts/);
});
