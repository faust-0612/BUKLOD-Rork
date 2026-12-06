import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('new isolated workflow does not rerun assessment fixture and includes exact lifecycle candidates',()=>{
 const y=read('.eas/workflows/genesis-206-mentoring-lifecycle-qa.yml'),r=read('scripts/db-reconcile/run-mentoring-lifecycle-pglite-qa.mjs'),f=read('tests/fixtures/mentoring-lifecycle-pglite-fixture.sql');
 assert.match(y,/genesis-206-mentoring-lifecycle-qa/);
 assert.match(y,/@electric-sql\/pglite@0.3.15/);
 assert.match(y,/github.event.pull_request.number == 1204/);
 assert.match(y,/type: github-comment/);
 assert.doesNotMatch(y,/run-mentoring-pglite-qa.mjs|type: update|eas update|supabase db push/);
 for(const n of ['commitment','timed_sessions','assessment_verification','assessment_gate','finalization_worker','publication_queue','photo_worker'])assert.ok(r.includes("'"+n+"'"));
 assert.doesNotMatch(f,/create table private\.buklod_mentor_timed_sessions_v1|create function private\.buklod_timed_lesson_version_v1/);
});
test('actual SQL tests independent checkpoints, denial, leases, delayed grade, group reward queue and consent withdrawal',()=>{
 const s=read('tests/fixtures/mentoring-lifecycle-pglite-assertions.sql');
 for(const marker of ['OVERLAP_ACCEPTED','EARLY_END_ACCEPTED','EARLY_CHECKPOINT_ACCEPTED','Outsider check-in accepted','Stale lease accepted','Ungraded assessment finalized','Stale receipt accepted','Reward queue group count/rates mismatch','Consent withdrawal failed','Privileged path exposed'])assert.ok(s.includes(marker));
 assert.match(s,/public\.buklod_finalize_mentoring_batch_v1\(25\)/);
 assert.match(s,/sum\(bp\).*<>60/);
});

test('fixture uses a valid named SQL dollar quote for membership helper',()=>{
 const f=read('tests/fixtures/mentoring-lifecycle-pglite-fixture.sql');
 assert.match(f,/as \$membership\$select exists\(select 1 from private\.fixture_members m where m\.user_id=u and m\.scope_id=s\)\$membership\$;/);
 assert.doesNotMatch(f,/\bas\s+\$(?!\$|[a-zA-Z_][a-zA-Z_0-9]*\$)/i);
});
