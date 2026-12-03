import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = p => readFileSync(new URL('../'+p, import.meta.url),'utf8');
test('scoped feed starts small and does not show a blocking read error',()=>{
 const s=read('src/components/BuklodExclusiveScopeCommunity.tsx');
 assert.match(s,/feedLimitRef = useRef\(20\)/);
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
