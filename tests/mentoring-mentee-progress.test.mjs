import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const sql=read('scripts/db-reconcile/mentoring_mentee_progress_candidate.sql'),home=read('src/components/BuklodClusterHomeCommandCenterImpl.tsx'),card=read('src/components/BuklodMenteeProgressCard.tsx');
test('Cluster Home is admin and faith scoped; no cached report across viewer/scope',()=>{
 assert.match(home,/isAdmin && scope\.show_faith_content && user\?\.id/);
 assert.match(home,/key=\{\x60\$\{user.id\}:\$\{scope.scope_id\}\x60\}/);
 assert.match(card,/data.actor_id!==viewerId\|\|data.scope_id!==scopeId/);
 assert.match(card,/controller.abort\(\)/);
 assert.match(card,/No inactivity status inferred/);
});
test('RPC restricts roster and grants, is read-only and uses approved canonical evidence',()=>{
 for(const s of ["auth.uid()","sc.scope_type='CLUSTER'","ra.scope_id=p_scope_id","ra.user_id=actor","ra.status='ACTIVE'","ma.mentor_id=actor","ma.is_active","buklod_user_is_active_scope_member(p_scope_id,p.id)","a.review_status='approved'","a.reset_at is null","s.status='approved'","from public,anon,authenticated","to authenticated"])assert.ok(sql.includes(s),s);
 assert.doesNotMatch(sql,/\b(insert into|update private\.|delete from|grant execute .* to anon)\b/i);
});
test('exemptions, valid pending, pauses and no teaching opportunity precede advisory thresholds',()=>{
 const order=["when exempt","when paused","when valid_pending","when in_session","when not mentor_committed","when next_lesson is null","when next_start>ts","when days>=30","when days>=21","when days>=14","when days>=7"];
 for(let i=1;i<order.length;i++)assert.ok(sql.indexOf(order[i-1])>=0&&sql.indexOf(order[i-1])<sql.indexOf(order[i]),order[i]);
 assert.match(sql,/buklod_timed_next_start_v1\(m.id\)/);
 assert.match(sql,/buklod_timed_evidence_validation_v1/);
 assert.match(sql,/interval '48 hours'/);
 assert.match(card,/targetUserId:r.id/);
 assert.match(card,/buildScopeBuklodLessonHubPath\(scopeId\)/);
});
