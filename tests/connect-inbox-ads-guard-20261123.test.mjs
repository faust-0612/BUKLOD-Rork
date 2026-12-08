import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildConnectInboxAdRows, isConnectInboxAdRow } from '../src/lib/connectInboxAdCadence.ts';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
test('Connect inbox uses compact, viewport-gated SDK banners after five organic conversations', () => {
 const inbox = read('src/app/(tabs)/messages.tsx');
 const cadence = read('src/lib/connectInboxAdCadence.ts');
 assert.match(inbox, /<BuklodAdMobBanner placement="messages" placementId=\{item.id\} format="inline" maxHeight=\{50\} requireViewport showLabel/);
 assert.match(inbox, /enabled: !isSearching && !query.trim\(\) && tab !== 'requests'/);
 assert.match(cadence, /CONNECT_INBOX_AD_INTERVAL = 5/);
 assert.match(cadence, /\(index \+ 1\) % CONNECT_INBOX_AD_INTERVAL === 0/);
 assert.doesNotMatch(inbox, /<BuklodNativeSponsoredCard|<BuklodFirstViewAd/);
});
test('Connect chat and notifications preserve unrelated AdMob and tab-navigation boundaries', () => {
 const messages = read('src/app/(tabs)/messages.tsx');
 const thread = read('src/components/BuklodConnectThread.tsx');
 assert.match(messages, /reportBuklodDashboardScroll\('connect'/);
 assert.match(messages, /<FlatList/);
 assert.match(thread, /nearBottomRef/);
 assert.match(thread, /pinLatestOnOpenRef/);
 assert.match(thread, /connectOlderPrependScrollOffset/);
});

test('the MAIN Connect row builder preserves organic order and suppresses all ads when disabled', () => {
 const conversations = Array.from({length: 11}, (_, index) => ({id: 'thread-' + (index + 1)}));
 const combined = buildConnectInboxAdRows(conversations, {enabled: true, namespace: 'personal'});
 assert.deepEqual(combined.filter(isConnectInboxAdRow).map(row => row.id), [
   'connect_personal_inline_5', 'connect_personal_inline_10'
 ]);
 assert.deepEqual(combined.filter(row => !isConnectInboxAdRow(row)), conversations);
 assert.equal(combined.indexOf(conversations[4]) + 1, combined.findIndex(isConnectInboxAdRow));
 assert.equal(combined.indexOf(conversations[9]) + 1, combined.findIndex(row => row.id === 'connect_personal_inline_10'));
 assert.deepEqual(buildConnectInboxAdRows(conversations.slice(0, 4), {enabled: true, namespace: 'personal'}), conversations.slice(0, 4));
 assert.deepEqual(buildConnectInboxAdRows(conversations, {enabled: false, namespace: 'requests'}), conversations);
 assert.deepEqual(buildConnectInboxAdRows(conversations, {enabled: true, namespace: 'community_abc'}).filter(isConnectInboxAdRow).map(row => row.id), [
   'connect_community_abc_inline_5', 'connect_community_abc_inline_10'
 ]);
});
