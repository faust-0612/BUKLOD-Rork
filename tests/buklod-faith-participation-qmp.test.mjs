import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('faith adapters require private configuration, exact source ownership, canonical recorder and no backfill',()=>{
 const s=readFileSync('supabase/finance-dev/faith_participation_qmp_candidate.sql','utf8');
 assert.match(s,/enabled boolean NOT NULL DEFAULT false/);
 assert.match(s,/l.activity_type NOT IN \('daily_bible','devotional'\)/);
 assert.match(s,/s.id=l.source_id AND s.user_id=l.user_id/);
 assert.match(s,/c.id=s.completion_id AND c.user_id=s.user_id/);
 assert.match(s,/CORRECTION_REQUIRED/);
 assert.match(s,/buklod_community_qmp_record_event_v1\(l.user_id,NULL,v_key/);
 assert.match(s,/buklod_faith_qmp_evidence_holds_v1/);
 assert.doesNotMatch(s,/INSERT INTO private.buklod_faith_qmp_policy_v1/i);
 assert.doesNotMatch(s,/GRANT EXECUTE/i);
});
