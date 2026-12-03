import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('one automatically queued recognition per verified session, exact Cluster, all actual participant consent',()=>{
 const sql=read('scripts/db-reconcile/mentoring_publication_queue_candidate.sql');
 assert.match(sql,/session_id uuid primary key references private.buklod_mentor_timed_sessions_v1/);
 assert.match(sql,/source_key='verified_mentoring:'\|\|session_id::text/);
 assert.match(sql,/after insert on private.buklod_timed_verified_mentee_v1/);
 assert.match(sql,/sc.scope_type='CLUSTER' and sc.status='ACTIVE'/);
 assert.match(sql,/a.attendance_confirmed_at is not null/);
 assert.match(sql,/declined>0 then 'withheld'/);
 assert.match(sql,/allowed=n then 'ready_for_identity_review'/);
 assert.match(sql,/photos=n/);
 assert.match(sql,/on conflict\(session_id\) do update/);
 assert.doesNotMatch(sql,/insert into public\.community_posts|insert into public\.buklod_points_ledger/);
});
test('own consent only; withdrawal works after transfer; UI does not claim publication or reuse evidence',()=>{
 const sql=read('scripts/db-reconcile/mentoring_publication_queue_candidate.sql'),ui=read('src/components/BuklodTimedMentoringCard.tsx');
 assert.match(sql,/s.mentor_id<>actor and not exists/);
 assert.match(sql,/if p_public and not coalesce\(public.buklod_user_is_active_scope_member/);
 assert.match(sql,/not allow_photo or allow_public/);
 assert.match(sql,/buklod_mentoring_public_consent_audit_v1/);
 assert.match(sql,/'published',false/);
 assert.match(ui,/Optional public Cluster recognition/);
 assert.match(ui,/Keep private \/ withdraw consent/);
 assert.match(ui,/No public post is confirmed/);
 assert.match(ui,/Photo permission does not authorize private proof reuse/);
});
