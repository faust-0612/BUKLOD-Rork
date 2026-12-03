import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('batch requires both cutovers, reads durable timely receipts, binds same mentored session and bounds retries',()=>{
 const sql=read('scripts/db-reconcile/mentoring_finalization_worker_candidate.sql');
 assert.match(sql,/values\(true,false\)/);
 assert.match(sql,/buklod_mentoring_assessment_cutover_v1/);
 assert.match(sql,/b.mode='mentored' and b.session_id=r.session_id/);
 assert.match(sql,/b.response_digest=r.source_digest/);
 assert.match(sql,/pg_try_advisory_xact_lock/);
 assert.match(sql,/least\(coalesce\(p_limit,25\),25\)/);
 assert.match(sql,/attempt_no>=24/);
 assert.match(sql,/buklod_finalize_timed_mentee_v1\(r.session_id,r.user_id\)/);
 assert.match(sql,/grant execute on function public\.buklod_finalize_mentoring_batch_v1\(integer\) to service_role/);
 assert.doesNotMatch(sql,/insert into public\.buklod_points_ledger|insert into public\.community_posts/i);
});
test('direct finalizer requires both enabled cutovers and an exact bound mentoring response',()=>{
 const sql=read('scripts/db-reconcile/mentoring_assessment_verification_candidate.sql');
 assert.match(sql,/private\.buklod_timed_receipt_binding_ok_v1\(s.id,p_mentee_id\)/);
 assert.match(sql,/buklod_mentoring_assessment_cutover_v1/);
 assert.match(sql,/buklod_mentoring_worker_cutover_v1/);
 assert.match(sql,/if not coalesce\(private.buklod_timed_receipt_binding_ok_v1/);
});
