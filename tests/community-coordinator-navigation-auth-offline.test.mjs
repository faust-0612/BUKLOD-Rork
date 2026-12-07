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
