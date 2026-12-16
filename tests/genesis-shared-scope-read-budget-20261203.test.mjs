import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = p => readFileSync(new URL('../'+p, import.meta.url),'utf8');
test('scoped feed starts small and does not show a blocking read error',()=>{
 const s=read('src/components/BuklodExclusiveScopeCommunity.tsx');
 assert.match(s,/feedLimitRef = useRef\(12\)/);
 assert.match(s,/feedLimitRef.current = 12;/);
 assert.match(s,/p_limit:\s*feedLimitRef.current/);
 assert.match(s,/Math.min\(120, feedLimitRef.current \+ 20\)/);
 assert.match(s,/feedFlightRef.current === scopeMediaLoadSeqRef.current/);
 assert.match(s,/setFeedError\(denied/);
 assert.doesNotMatch(s,/Alert.alert\(\s*'Community',\s*error\?\.message/);
});
test('room and history reads are bounded across native and web',()=>{
 const h=read('src/lib/buklodReadBudget.ts');
 assert.match(h,/JSON.stringify\(\[accountId, scopeId\]\)/);
 assert.match(h,/controller.abort\(\)/);
 assert.match(h,/pendingRoomDetails.delete\(key\)/);
 for(const p of ['src/components/BuklodConnectThread.tsx','src/components/BuklodScopeCallLauncher.tsx','src/components/BuklodScopeCallLauncher.web.tsx']) assert.match(read(p),/readBuklodRoomDetails\(/);
 assert.match(read('src/lib/buklodConnectMessageHistory.ts'),/6500, 'Message history'/);
});

test('progressive feed and retry are bounded and stale call setup is ignored',()=>{
 const s=read('src/components/BuklodExclusiveScopeCommunity.tsx');
 assert.match(s,/onEndReachedThreshold=\{0.25\}/);
 assert.match(s,/feedRetryUsedRef.current = true/);
 assert.match(s,/feedQueuedRef.current = true/);
 for(const p of ['src/components/BuklodScopeCallLauncher.tsx','src/components/BuklodScopeCallLauncher.web.tsx']) assert.match(read(p),/setupGenerationRef.current === generation/);
});

test('account and scope changes remount private Community state; denied cache cannot repaint',()=>{
 const s=read('src/components/BuklodExclusiveScopeCommunity.tsx');
 assert.match(s,/key=\{JSON.stringify\(\[user\?\.id, props.scope.scope_type, props.scope.scope_id\]\)\}/);
 assert.match(s,/feedAccessDeniedRef.current = true/);
 assert.match(s,/removeOfflineCache\(scopedCommunityOfflineCacheKey, user.id\)/);
 assert.match(s,/!feedAccessDeniedRef.current &&\s*cached\?\.data\?\.length/);
});

test('thread history reload tracks authenticated account while preserving latest anchor',()=>{
 const s=read('src/components/BuklodConnectThread.tsx');
 assert.match(s,/loadReactions,\s*mode,\s*profileId,\s*user\?\.id,\s*threadSessionKeyValue/);
 assert.match(s,/currentLoadSessionRef.current !== requestSession/);
 assert.match(s,/scheduleInitialAnchor/);
});
