import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const lifecycle=readFileSync(new URL('../scripts/db-reconcile/mentoring_timed_sessions_candidate.sql',import.meta.url),'utf8');
const sql=readFileSync(new URL('../scripts/db-reconcile/mentoring_assessment_verification_candidate.sql',import.meta.url),'utf8');
test('SQL dollar quotes and version snapshot are preserved',()=>{
 assert.doesNotMatch(lifecycle,/ as \$(?:\r?\n)|^\$;$/m);
 assert.equal((lifecycle.match(/\$version\$/g)||[]).length,2);
 assert.match(lifecycle,/private\.buklod_timed_lesson_version_v1\('canonical',l\.id\)/);
 assert.match(lifecycle,/private\.buklod_timed_lesson_version_v1\('release',r\.id\)/);
 assert.match(lifecycle,/sha256\(convert_to\(snapshot::text/);
});
test('evidence attestation and finalization are service-only, no client approval',()=>{
 assert.match(sql,/grant execute on function public\.buklod_attest_timed_evidence_v1\(uuid,text,text,bit,text\) to service_role/);
 assert.match(sql,/grant execute on function public\.buklod_finalize_timed_mentee_v1\(uuid,uuid\) to service_role/);
 assert.match(sql,/bit_count\(e\.perceptual_hash # p_phash\)<=6/);
 assert.match(sql,/pg_advisory_xact_lock/);
 assert.match(sql,/receipt\.confirmed_at>s\.ended_at\+interval '48 hours'/);
 assert.match(sql,/s\.mentor_id=actor/);
});
test('official canonical approval, exact assessment digest, 106/107 non-fail-open validation and global duplicate protection',()=>{
 assert.match(sql,/Exact timely mentoring response receipt required/);
 assert.match(sql,/v\.status='acceptable' and v\.fail_open=false/);
 assert.match(sql,/r\.status='approved' and r\.reviewed_at>=receipt\.submitted_at/);
 assert.match(sql,/a\.review_status='approved' and a\.is_active_attempt=true/);
 assert.match(sql,/source_digest/);
 assert.match(sql,/unique\(user_id,lesson_kind,lesson_id\)/);
 assert.match(sql,/on conflict\(source_key\) do nothing/);
 assert.match(sql,/'not_credited_by_candidate'/);
 assert.doesNotMatch(sql,/insert into public\.buklod_points_ledger|buklod_community_qmp_record_event_v1\(/);
});

test('confirmation records a timely persisted receipt but official finalization remains approval-only',()=>{
 const confirm=sql.slice(sql.indexOf('create function public.buklod_confirm_timed_mentoring_v1'),sql.indexOf('create function public.buklod_finalize_timed_mentee_v1'));
 const final=sql.slice(sql.indexOf('create function public.buklod_finalize_timed_mentee_v1'));
 assert.match(confirm,/b.response_digest=current_digest and b.bound_at=submitted and b.deadline>=ts/);
 assert.doesNotMatch(confirm,/buklod_lesson_ai_auto_approval_ready_v1/);
 assert.match(final,/a.review_status='approved'/);
 assert.match(final,/v.status='acceptable' and v.fail_open=false/);
 assert.match(final,/v.created_at<=r.reviewed_at/);
 assert.match(final,/buklod_mentoring_worker_cutover_v1/);
 assert.match(final,/if not coalesce\(private.buklod_timed_receipt_binding_ok_v1/);
});

test('timely revised response requires explicit reconfirmation and never replaces verified receipt',()=>{
 const confirm=sql.slice(sql.indexOf('create function public.buklod_confirm_timed_mentoring_v1'),sql.indexOf('create function public.buklod_finalize_timed_mentee_v1'));
 assert.match(confirm,/b.source_id=v_source_id/);
 assert.match(confirm,/if found and exists\(select 1 from private\.buklod_timed_verified_mentee_v1/);
 assert.match(confirm,/receipt.source_digest=current_digest/);
 assert.match(confirm,/on conflict\(session_id,user_id\) do update set source_id=excluded.source_id/);
 assert.match(confirm,/result in \('pending','needs_review'\)/);
});
