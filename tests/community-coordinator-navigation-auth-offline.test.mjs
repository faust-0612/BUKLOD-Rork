import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {coordinatorDraftKey,parseCoordinatorDraft,bindCoordinatorDraft} from '../src/lib/communityCoordinatorMarketing.ts';
const u='00000000-0000-4000-8000-000000000001',v='00000000-0000-4000-8000-000000000002',id='00000000-0000-4000-8000-000000000003';
test('offline draft is original-account isolated and retries retain stable request identity',()=>{
 const d={version:1,owner:u,id,kind:'PROMOTION',title:'Community demo',plan:'Public invitation demonstration',appointment:null};
 assert.notEqual(coordinatorDraftKey(u),coordinatorDraftKey(v));
 assert.equal(parseCoordinatorDraft(JSON.stringify(d),v),null);
 assert.equal(parseCoordinatorDraft(JSON.stringify({...d,kind:'WELFARE'}),u),null);
 const draft=parseCoordinatorDraft(JSON.stringify(d),u);
 const bound=bindCoordinatorDraft(draft,u,v);
 assert.deepEqual(bindCoordinatorDraft(bound,u,v),bound);
 assert.equal(bound.id,id);assert.throws(()=>bindCoordinatorDraft(bound,u,u));assert.throws(()=>bindCoordinatorDraft(draft,v,u));
 assert.equal(parseCoordinatorDraft(JSON.stringify({...d,appointment:'invalid'}),u),null);
});
test('guarded MAIN Connect navigation retains authenticated entry and original-account sync boundary',()=>{
 const route=readFileSync('src/app/community-coordinator.tsx','utf8');
 const main=readFileSync('src/app/(tabs)/messages.tsx','utf8');
 assert.match(main,/COORDINATOR_RELEASE_ENABLED&&profileId/);
 assert.match(main,/router.push\('\/community-coordinator'/);
 assert.match(route,/if\(!session\)return <Redirect/);
 assert.ok(route.indexOf('if(!COORDINATOR_RELEASE_ENABLED)')<route.indexOf('return <CoordinatorHub'));
 assert.match(route,/key=\{session.user.id\} owner=\{session.user.id\}/);
 const sync=route.slice(route.indexOf('async function syncOfflineDraft'),route.indexOf('async function discardOfflineDraft'));
 assert.match(sync,/latest.session\?\.user.id!==owner/);
 assert.ok(sync.indexOf('AsyncStorage.setItem')<sync.indexOf("supabase.rpc('buklod_ccs_campaign_create_v1'"));
 assert.ok(sync.indexOf('if(result.error)throw result.error')<sync.indexOf('AsyncStorage.removeItem'));
 assert.doesNotMatch(sync,/welfare|payout|office_message_send/);
});


test('personal Action Tracker coordinator projection remains guarded, isolated and read-only',()=>{
 const route=readFileSync('src/app/scope/action-tracker.tsx','utf8');
 const sql=readFileSync('scripts/db-reconcile/community_coordinator_r1_candidate.sql','utf8');
 assert.match(route,/COORDINATOR_RELEASE_ENABLED&&scopeId==='mine'&&user\?\.id/);
 const bridge=route.slice(route.indexOf('function CoordinatorPersonalActions'),route.indexOf('export default function ActionTracker'));
 assert.match(bridge,/isSameSignedInAccount\(owner\)/);assert.match(bridge,/active=false/);
 assert.match(bridge,/buklod_ccs_my_action_tasks_v1/);assert.doesNotMatch(bridge,/buklod_action_assign|buklod_action_transition|AsyncStorage/);
 const fn=sql.slice(sql.indexOf('create function public.buklod_ccs_my_action_tasks_v1'));
 assert.match(fn,/c.owner_id=u and buklod_ccs_private.active_holder/);assert.match(fn,/offset off limit 50/);
 assert.match(fn,/grant execute on function public.buklod_ccs_my_action_tasks_v1\(text,integer\) to authenticated/);
 assert.doesNotMatch(fn,/welfare_|funding_|payment_|owner_id as|review_note|insert into|update buklod/);
});


test('CCS reminders are optional, owner-only and no new background notification path',()=>{
 const route=readFileSync('src/app/scope/action-tracker.tsx','utf8');const sql=readFileSync('scripts/db-reconcile/community_coordinator_r1_candidate.sql','utf8');
 const fn=sql.slice(sql.indexOf('create function public.buklod_ccs_action_reminder_v1'),sql.indexOf('-- Personal Action Tracker projection'));
 assert.match(fn,/c.owner_id=u and buklod_ccs_private.active_holder/);assert.match(fn,/m.status in \('OPEN','RETURNED'\)/);assert.match(fn,/where buklod_ccs_private.action_reminder_preferences.holder=u/);assert.match(fn,/today\+7/);
 assert.doesNotMatch(fn,/notifications|cron\.|buklod_points_ledger|payment_/);
 assert.match(route,/no background notification or penalty/);assert.match(route,/buklod_ccs_action_reminder_v1/);assert.match(route,/writeLock.current/);
});

test('coordinator writes and office reads check the original session; stale threads cannot overwrite the selected one',()=>{
 const route=readFileSync('src/app/community-coordinator.tsx','utf8');
 assert.match(route,/async function requireCurrentOwner\(\).*data.session\?\.user.id!==owner/);
 for(const name of ['submit','queryAction']){
  const fn=route.slice(route.indexOf('async function '+name),route.indexOf('async function ',route.indexOf('async function '+name)+15));
  assert.ok(fn.indexOf('await requireCurrentOwner()')>=0);
  assert.ok(fn.indexOf('await requireCurrentOwner()')<fn.indexOf('supabase.rpc(name,args)'));
 }
 assert.match(route,/gen===officeThreadGeneration.current&&selectedOfficeThread.current===target/);
 assert.match(route,/if\(selectedOfficeThread.current===target\)\{setOfficeMessageDraft/);
});

test('coordinator checks the session again before showing late results or calling a completion callback',()=>{
 const route=readFileSync('src/app/community-coordinator.tsx','utf8');
 const office=route.slice(route.indexOf('async function loadOfficeThread'),route.indexOf('async function submit'));
 assert.match(office,/buklod_ccs_office_messages_v1[^;]+;await requireCurrentOwner\(\);if\(!current\(\)\)return/);
 for(const [start,end] of [['submit','queryAction'],['queryAction','exportPoster']]){
  const fn=route.slice(route.indexOf('async function '+start),route.indexOf('async function '+end));
  assert.match(fn,/supabase\.rpc\(name,args\)[\s\S]*await requireCurrentOwner\(\)[\s\S]*done\(/);
 }
 const hub=route.slice(route.indexOf('async function load()'),route.indexOf(' useEffect',route.indexOf('async function load()')));
 assert.match(hub,/buklod_ccs_term_hub_v1[^;]+;await requireCurrentOwner\(\);if\(!active\.current/);
 assert.match(hub,/buklod_ccs_region_dashboard_v1[^;]+;await requireCurrentOwner\(\);if\(!active\.current/);
});
