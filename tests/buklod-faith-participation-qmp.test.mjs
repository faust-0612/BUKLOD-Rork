import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('faith adapters require private configuration, exact source ownership, canonical recorder and no backfill',()=>{
 const s=readFileSync('supabase/finance-dev/faith_participation_qmp_candidate.sql','utf8');
 assert.match(s,/enabled boolean NOT NULL DEFAULT false/);
 assert.match(s,/l.activity_type NOT IN \('daily_bible','devotional','kl_episode_completion','learning_progress_verification','abc_growth_lesson','bible_quiz_easy','bible_quiz_medium','bible_quiz_hard'\)/);
 assert.match(s,/s.id=l.source_id AND s.user_id=l.user_id/);
 assert.match(s,/c.id=s.completion_id AND c.user_id=s.user_id/);
 assert.match(s,/CORRECTION_REQUIRED/);
 assert.match(s,/buklod_community_qmp_record_event_v1\(l.user_id,NULL,v_key/);
 assert.match(s,/buklod_faith_qmp_evidence_holds_v1/);
 assert.doesNotMatch(s,/INSERT INTO private.buklod_faith_qmp_policy_v1/i);
 assert.doesNotMatch(s,/GRANT EXECUTE/i);
});

test('evidence hold propagates into private daily estimator and prevents month close',()=>{
 const p=readFileSync('supabase/finance-dev/daily_qmp_preview_v1.sql','utf8');
 assert.match(p,/buklod_faith_qmp_evidence_holds_v1\(p_period_key\)/);
 assert.match(p,/SOURCE_EVIDENCE_REVIEW_REQUIRED/);
 const r=readFileSync('scripts/db-reconcile/test-faith-participation-qmp-fixture.mjs','utf8');
 assert.match(r,/20261111082405_buklod_qmp_automatic_qualification_v2\.sql/);
 assert.match(r,/qualified_qmp/);
});

test('KL requires the canonical per-reader receipt and a completed verified quiz',()=>{
 const s=readFileSync('supabase/finance-dev/faith_participation_qmp_candidate.sql','utf8');
 assert.match(s,/l.source_key='kl:episode:'\|\|l.user_id::text\|\|':'\|\|l.source_id::text/);
 assert.match(s,/a.user_id=s.user_id AND a.verified_at<=s.completed_at/);
 assert.match(s,/then l.user_id::text\|\|':'\|\|l.source_id::text else l.source_id::text end/);
});

test('learning qualification excludes repeat attempts, approver receipts and invalidated attempts',()=>{
 const s=readFileSync('supabase/finance-dev/faith_participation_qmp_candidate.sql','utf8');
 assert.match(s,/a.id=l.source_id AND a.user_id=l.user_id/);
 assert.match(s,/a.review_status='approved' AND a.is_active_attempt AND a.reset_at IS NULL/);
 assert.match(s,/a.supersedes_attempt_id IS NULL AND a.repeat_request_id IS NULL/);
 assert.match(s,/l.source_key='verification:learning:learner:'/);
});

test('ABC requires an exact progress-to-BP receipt binding, even with null source_id',()=>{
 const s=readFileSync('supabase/finance-dev/faith_participation_qmp_candidate.sql','utf8');
 assert.match(s,/a.point_ledger_id=l.id AND a.user_id=l.user_id/);
 assert.match(s,/a.source_key=l.source_key/);
 assert.match(s,/when l.activity_type IN \('abc_growth_lesson','bible_quiz_easy','bible_quiz_medium','bible_quiz_hard'\) then l.id::text/);
});

test('V4 daily quiz requires completed authoritative attempt with matching award and day key',()=>{
 const s=readFileSync('supabase/finance-dev/faith_participation_qmp_candidate.sql','utf8');
 assert.match(s,/private.buklod_bible_v4_attempts a WHERE a.ledger_id=l.id AND a.user_id=l.user_id/);
 assert.match(s,/a.state='completed' AND l.activity_type='bible_quiz_'\|\|a.difficulty/);
 assert.match(s,/a.points_awarded=l.points AND a.points_awarded>0/);
 assert.match(s,/l.source_key='bible_quiz:r3:'\|\|a.local_date::text/);
});
