import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const inbox = read('src/app/(tabs)/messages.tsx');
const helper = read('src/lib/connectInboxActivity.ts');
const signals = read('src/lib/connectInboxSignal.ts');
const thread = read('src/components/BuklodConnectThread.tsx');

test('every conversation section is chronological within explicit pinned and ordinary groups, not unread-prioritized', () => {
  assert.match(inbox, /sortConnectInboxByActivity\(personal\)/);
  assert.match(inbox, /sortConnectInboxByActivity\(rooms\.filter/);
  assert.match(inbox, /partitionConnectInboxThreads\(sortedPersonal, requestThreadIds\)/);
  assert.match(helper, /activityTime\(b\.value\.last_message_at\)/);
  assert.match(helper, /a\.index - b\.index/);
  assert.doesNotMatch(inbox, /sort\(\s*\(a, b\) =>\s*b\.unread_count/);
});

test('realtime inserts refresh only account authorized thread/room snapshots', () => {
  assert.match(inbox, /thread_id=in\.\(\$\{idChunk\.join\(','\)\}\)/);
  assert.match(inbox, /scope_id=in\.\(\$\{idChunk\.join\(','\)\}\)/);
  assert.match(inbox, /applyConnectInboxRealtimeActivity\(/);
  assert.match(inbox, /invalidateBuklodConnectUnreadCaches\(kind\)/);
  assert.doesNotMatch(inbox, /\.channel\([^\n]*all_connect_messages/);
  assert.match(helper, /nextTime < activityTime\(row\.last_message_at\)/);
  assert.match(helper, /changed \? next : rows/);
});

test('focus/read revision invalidates cached inbox after foreground first-message pushes', () => {
  assert.match(inbox, /subscribeConnectInboxChanged\(/);
  assert.match(inbox, /connectInboxRevision\(profileId\)/);
  assert.match(inbox, /inboxFocusedRef\.current/);
  assert.match(inbox, /refreshDebounceRef/);
  assert.match(signals, /const revisions = new Map<string, number>\(\)/);
  assert.match(signals, /if \(!id\) return/);
  assert.match(signals, /'direct_message'/);
});

test('only successful outgoing text and attachments signal inbox; never pending or failed', () => {
  assert.match(thread, /const markLocalMessageSent =[\s\S]*?notifyConnectInboxChanged\(profileId\)/);
  const receipt = read('src/lib/connectSendReceipt.ts');
  assert.match(receipt, /result\.data\?\.id === id/);
  assert.match(receipt, /row\.body === payload\.body/);
  assert.match(thread, /const receipt = await insertConnectMessage/);
  assert.match(thread, /markLocalMessageFailed/);
  assert.equal((thread.match(/if \(profileId\) notifyConnectInboxChanged\(profileId\);/g) || []).length, 1);
  assert.match(thread, /userDraggingRef\.current \|\| userMomentumRef\.current/);
  assert.match(thread, /pinLatestOnOpenRef\.current/);
});

test('compact five-conversation ads remain separate from chat navigation and management', () => {
  const cadence = read('src/lib/connectInboxAdCadence.ts');
  assert.match(cadence, /CONNECT_INBOX_AD_INTERVAL = 5/);
  assert.match(inbox, /buildConnectInboxAdRows/);
  assert.match(inbox, /maxHeight=\{50\}/);
  assert.match(inbox, /inboxFilter === 'all'/);
  assert.doesNotMatch(inbox, /<BuklodFirstViewAd|<BuklodNativeSponsoredCard/);
});

test('missed push can use existing unread fallback without aggressive inbox polling', () => {
  const hook = read('src/hooks/useBuklodConnectUnread.ts');
  const scale = read('src/lib/performanceScale.ts');
  assert.match(hook, /notifyConnectInboxChanged\(profileId\)/);
  assert.match(hook, /activityIncreased/);
  assert.match(hook, /SCALE_LIMITS\.connectUnreadPollMs/);
  assert.match(scale, /connectUnreadPollMs: 90_000/);
  assert.match(scale, /messagesInboxPollMs: 300_000/);
  assert.doesNotMatch(inbox, /setInterval\([^\n]*1000/);
});

test('search filters authorized conversations and only shows people not in a known thread', () => {
  const search = read('src/lib/connectInboxSearch.ts');
  assert.match(inbox, /matchesConnectInboxSearch\(room, query\)/);
  assert.match(inbox, /currentThreads\.filter\(thread => matchesConnectInboxSearch\(thread, query\)\)/);
  assert.match(inbox, /people\.filter\(person => !personal\.some\(thread => thread\.other_user_id === person\.user_id\)\)/);
  assert.match(search, /item\.other_user_name, item\.scope_name, item\.last_message/);
  assert.match(inbox, /tab === 'requests'\s*\? \[\]/);
});

test('new message invalidates in-flight older snapshots before the 180ms reload', () => {
  const staleInvalidations = inbox.match(/\+\+loadSequenceRef\.current;/g) ?? [];
  assert.ok(staleInvalidations.length >= 2);
  assert.match(inbox, /sequence !== loadSequenceRef\.current/);
  assert.match(inbox, /refreshDebounceRef\.current = setTimeout/);
});
