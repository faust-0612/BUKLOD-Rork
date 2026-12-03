import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildConnectInboxAdRows, isConnectInboxAdRow } from '../src/lib/connectInboxAdCadence.ts';
const read = p => readFileSync(new URL('../'+p,import.meta.url),'utf8');
const me = read('src/app/(tabs)/me.tsx');
const lib = read('src/lib/buklodMemberProfile.ts');
const connect = read('src/app/(tabs)/messages.tsx');
const contacts = read('src/components/connect/ConnectQuickContacts.tsx');

test('BUKLOD Official authored posts are not gated out',()=>{
 assert.ok(me.includes('isBuklodOfficial && !!profile?.id && <BuklodProfilePostCards userId={profile.id} />'));
 assert.ok(me.includes('!isBuklodOfficial && !!profile?.id && <BuklodProfilePostCards userId={profile.id} />'));
 assert.ok(me.indexOf('isBuklodOfficial && !!profile?.id && <BuklodProfilePostCards') < me.indexOf('<BuklodSystemAnnouncementBoard slot="profile"'));
 assert.match(me,/MY OVERALL & MONTHLY RANK/);
 assert.match(me,/BuklodProfileActivityCards/);
});
test('filtered Marites cannot starve owner post preview and account filters remain',()=>{
 assert.match(lib,/const targetRows = Math\.max\(1, Math\.min\(40,/);
 assert.match(lib,/page < 3 && visible\.length < targetRows/);
 assert.ok(lib.includes('.range(page * pageSize, (page + 1) * pageSize - 1)'));
 assert.ok(lib.includes('if (row?.is_hidden) continue;'));
 assert.ok(lib.includes('if (row?.author_only && !isSelf) continue;'));
 assert.ok(lib.includes("includes(MARITES_POST_MARKER)"));
 assert.ok(lib.includes("audience !== 'public'"));
 assert.ok(lib.includes("visible.length >= targetRows"));
 assert.ok(lib.includes(".eq('user_id', id)"));
 assert.ok(lib.includes("if (rows.length < pageSize) break;"));
});
test('the themed Connect search stays visible above aligned contact avatars',()=>{
 const search = read('src/components/connect/ConnectInboxSearch.tsx');
 assert.match(connect, /const \{ theme \} = useConnectTheme\(\)/);
 assert.match(connect, /<View style=\{styles.searchDock\}>[\s\S]*?<ConnectInboxSearch[\s\S]*?<ConnectThemeSelectorButton/);
 assert.match(search, /backgroundColor: theme\.surface/);
 assert.match(search, /color: theme\.textPrimary/);
 assert.match(connect, /searchDock:\s*\{[\s\S]*?marginTop:\s*4/);
 assert.ok(!connect.includes('marginTop: -12'));
 assert.ok(contacts.includes("backgroundColor: 'transparent'"));
 assert.ok(contacts.includes('height: NOTE_ZONE_HEIGHT'));
 assert.ok(contacts.includes('style={styles.editingPopover}'));
 assert.ok(!contacts.includes('minHeight: NOTE_ZONE_EDIT_HEIGHT'));
 assert.ok(contacts.includes('markConnectStatusNoteSeen'));
 assert.ok(contacts.includes('onSaveSelfNote={persistSelfNote}'));
});
test('Connect renders navigation and contacts before viewport-gated list ads',()=>{
 const tab=connect.indexOf('<ConnectInboxTabs\n');
 const people=connect.indexOf('<ConnectSuggestedContacts\n');
 const ad=connect.indexOf('<BuklodAdMobBanner placement="messages"');
 assert.ok(tab>0 && people>tab && ad>people);
 assert.equal(connect.split('<ConnectInboxTabs\n').length-1,1);
 assert.match(connect, /ListHeaderComponent=\{renderHiblaHeader\(tab === 'community'\)\}/);
 assert.match(connect, /data=\{inboxRows\}/);
 assert.match(connect, /if \(isConnectInboxAdRow\(item\)\)[\s\S]*?maxHeight=\{50\} requireViewport/);
 assert.match(connect, /enabled: !isSearching && !query.trim\(\) && tab !== 'requests' && inboxFilter === 'all'/);
 assert.match(connect, /setTab\(next\);setInboxFilter\('all'\)/);
 for(const preserved of ['openPersonalThread','openCommunityRoom'])
  assert.ok(connect.includes(preserved),preserved);
});

test('Connect ad cadence preserves organic order and emits no ad when disabled',()=>{
 const conversations = Array.from({ length: 11 }, (_, index) => ({ id: String(index) }));
 for (const namespace of ['personal', 'community_cluster', 'community_org']) {
  const rows = buildConnectInboxAdRows(conversations, { enabled: true, namespace });
  assert.deepEqual(rows.filter(row => !isConnectInboxAdRow(row)), conversations);
  assert.deepEqual(rows.flatMap((row, index) => isConnectInboxAdRow(row) ? [index] : []), [5, 11]);
  assert.deepEqual(rows.filter(isConnectInboxAdRow).map(row => row.id), [
   `connect_${namespace}_inline_5`,
   `connect_${namespace}_inline_10`,
  ]);
  assert.deepEqual(buildConnectInboxAdRows(conversations.slice(0, 4), { enabled: true, namespace }), conversations.slice(0, 4));
  assert.deepEqual(buildConnectInboxAdRows(conversations, { enabled: false, namespace }), conversations);
 }
});
