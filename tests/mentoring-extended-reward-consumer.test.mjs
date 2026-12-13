import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const sql=readFileSync(new URL('../scripts/db-reconcile/mentoring_extended_reward_consumer_candidate.sql',import.meta.url),'utf8');
test('extended credits are disabled, internal source-derived and service only',()=>{
 assert.match(sql,/values\(true,false,null\)/);
 assert.match(sql,/when 'daily_bible' then 2 when 'devotional' then 2 when 'abc_growth_lesson' then 5 when 'faithful_mentor' then 200/);
 assert.match(sql,/case when p_kind='faithful_mentor' then 5 else 2 end/);
 assert.match(sql,/revoke all on function private\.buklod_credit_mentoring_extended_v1.*from public,anon,authenticated,service_role/);
 assert.match(sql,/grant execute on function public\.buklod_credit_mentoring_activity_share_v1\(text,uuid,text\) to service_role/);
 assert.match(sql,/buklod_foundation_protected_principals/);
 assert.match(sql,/period.status<>'OPEN'/);
 assert.match(sql,/if inserted_event is not null then/);
 assert.match(sql,/QMP receipt mismatch/);
});
test('share uses exact captured source, event-time accountability and global immutable key',()=>{
 assert.match(sql,/a.attribution_state<>'attributed'/);
 assert.match(sql,/mentor_activity_share:'\|\|a.activity\|\|':'\|\|a.mentee_id/);
 assert.match(sql,/buklod_mentoring_share_source_credit_v1/);
 assert.match(sql,/a.accountability_observed_at<a.observed_at-interval '2 hours'/);
 assert.match(sql,/SOURCE_INVALIDATED_OR_REPLACED/);
 assert.doesNotMatch(sql,/delete from public\.buklod_points_ledger|update public\.buklod_points_ledger/i);
});
test('initial Faithful Mentor uses three separate credited verified sessions and one mentor key',()=>{
 assert.match(sql,/mentor_id uuid primary key references auth.users\(id\)/);
 assert.match(sql,/r.mentee_id is null and r.state='credited'/);
 assert.match(sql,/coalesce\(cardinality\(ids\),0\)<>3/);
 assert.match(sql,/faithful_mentor:'\|\|p_mentor::text\|\|':initial'/);
 assert.match(sql,/not a.hold_achievement/);
 assert.match(sql,/on conflict\(mentor_id\) do nothing/);
});
