import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
test('shared eligibility and default standby authorization cover both Wall paths',()=>{
 const sql=read('scripts/db-reconcile/genesis_wall_v8_promotion_candidate.sql');
 const calls=sql.match(/private\.buklod_wall_eligible_v8\(/g);
 assert.ok(calls.length>=6);
 assert.match(sql,/public\.can_view_community_post_v2\(p\.id\)/);
 assert.match(sql,/revoke all on function public\.get_buklod_public_community_feed_v8_session[^;]+from public,anon,authenticated,service_role/);
 assert.match(sql,/revoke all on function public\.get_buklod_public_community_feed_v8_page[^;]+from public, anon, authenticated, service_role/);
 assert.doesNotMatch(sql,/grant execute/i);
 assert.doesNotMatch(sql,/create or replace function public\.get_buklod_public_community_feed_v7/);
});
test('new pager passes opaque cursor and signed-in view identity during mode changes',()=>{
 const wall=read('src/app/(tabs)/buklod.tsx');
 assert.match(wall,/p_before_id:before\?\.id \?\? null/);
 assert.match(wall,/wallFeedIdentityRef\.current !== wallFeedIdentity \|\| session\.active !== pageToken/);
 assert.match(wall,/finishWallPage\(session, pageToken\)/);
});
