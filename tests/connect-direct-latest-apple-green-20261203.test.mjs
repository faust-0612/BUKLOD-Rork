import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL('../'+path, import.meta.url), 'utf8');
test('thread reveals initial nonempty list only on measured latest geometry', () => {
 const s=read('src/components/BuklodConnectThread.tsx');
 const open=s.slice(s.indexOf('const scheduleInitialAnchor ='),s.indexOf('const applyHistoryPage ='));
 assert.match(open,/remaining <= 2/);
 assert.match(open,/scrollToEnd\(\{ animated: false \}\)/);
 assert.doesNotMatch(open,/scrollToEnd[^\n]+\n\s*finishInitialAnchor/);
 assert.match(s,/contentSize.height - \(Math.max\(0, contentOffset.y\) \+ layoutMeasurement.height\) <= 2/);
 assert.match(s,/viewableMessageIdsRef\.current\.has\(latestId\)/);
 assert.match(s,/onViewableItemsChanged=\{onLatestViewabilityChanged\}/);
 assert.match(s,/key=\{threadSessionKeyValue\}/);
 assert.match(s,/scrollEnabled=\{listAnchored\}/);
});
test('shared theme roles replace hardcoded pine inside chat and standalone follows apple green', () => {
 for (const name of ['ConnectThreadHeader','ConnectMessageBubble','ConnectComposer']) {
  assert.doesNotMatch(read('src/components/connect/'+name+'.tsx'),/HIBLA\.pine|HIBLA\.cream/);
 }
 assert.match(read('src/lib/messagesTheme.ts'),/headerSurface: '#90D43A'/);
 assert.match(read('src/providers/ConnectThemeProvider.tsx'),/if \(isBuklodConnectStandalone\)/);
});
