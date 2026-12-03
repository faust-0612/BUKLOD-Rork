import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('latest opening waits for measured native viewability',()=>{
 const s=read('src/components/BuklodConnectThread.tsx');
 assert.match(s,/viewableMessageIdsRef\.current\.has\(latestId\)/);
 assert.match(s,/onViewableItemsChanged=\{onLatestViewabilityChanged\}/);
 assert.match(s,/scrollEnabled=\{listAnchored\}/);
 assert.match(s,/currentLoadSessionRef\.current !== session/);
});
test('shared headers preserve compact scope toolbar and theme roles',()=>{
 for(const n of ['ConnectThreadHeader','ConnectThreadHeader.web']) assert.match(read('src/components/connect/'+n+'.tsx'),/ScopedConnectToolbar/);
 for(const n of ['ConnectThreadHeader','ConnectComposer','ConnectMessageBubble']) assert.doesNotMatch(read('src/components/connect/'+n+'.tsx'),/HIBLA\.(pine|cream|paper|ink|outline)/);
});
test('unscoped inbox suggestions do not change scoped search or request behavior',()=>{
 const s=read('src/app/(tabs)/messages.tsx');
 assert.match(s,/tab === 'community' && !forcedScopeId/);
 assert.match(s,/!query\.trim\(\) && !isSearching && inboxFilter==='all'/);
 assert.match(s,/geoLevel: item\?\.geo_level/);
 assert.match(read('src/app/connect/community/[scopeId].tsx'),/CITY \/ MUNICIPALITY/);
});
