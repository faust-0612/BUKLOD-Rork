import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('standalone four tabs replace duplicate community filter row, requests remain in menu',()=>{
 const t=read('src/components/connect/ConnectInboxTabs.tsx');
 const i=read('src/app/(tabs)/messages.tsx');
 assert.match(t,/hideRequests \? 'Organization' : 'Org'/);
 assert.match(t,/selectCommunity\('location'\)/);
 assert.match(t,/unreadBadge\(locationUnread\)/);
 assert.match(t,/!hideRequests && <ConnectPressable/);
 assert.match(i,/community && !forcedScopeId && !usesStandaloneMenu/);
 assert.match(i,/setTab\('requests'\)/);
});
test('organization includes suborganizations in standalone; location and cluster remain distinct',()=>{
 const i=read('src/app/(tabs)/messages.tsx');
 const source=i.slice(i.indexOf('function matchesCommunityFilter('),i.indexOf('function communitySectionLabel(')).replace(/room: CommunityRoom/,'room').replace(/filter: CommunityFilterKey/,'filter');
 const matches=runInNewContext(source+';matchesCommunityFilter');
 const sub={scope_type:'ORGANIZATION',geo_level:'SUB_ORGANIZATION'};
 assert.equal(matches(sub,'organization',true),true);
 assert.equal(matches(sub,'organization',false),false);
 assert.equal(matches(sub,'location',true),false);
 assert.equal(matches({scope_type:'LOCAL'},'location',true),true);
 assert.equal(matches({scope_type:'CHURCH'},'location',true),true);
 assert.equal(matches({scope_type:'CLUSTER'},'location',true),false);
 assert.equal(matches({scope_type:'CLUSTER'},'cluster',true),true);
});
