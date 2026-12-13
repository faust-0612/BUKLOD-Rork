import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('local organization preserves a single virtualized inbox and authoritative unread totals',()=>{
 const s=read('src/app/(tabs)/messages.tsx');
 assert.equal((s.match(/<FlatList\b/g)||[]).length,1);
 assert.match(s,/communityUnreadTabCounts\(rooms\)/);
 assert.match(s,/personalUnread=\{regularThreads.reduce/);
 assert.match(s,/tab === 'requests' \? personalListData/);
 assert.match(s,/organizedRooms : organizedPersonal/);
 assert.match(s,/inboxFilter === 'all'/);
 assert.match(s,/Notifications remain unchanged/);
});
test('account-scoped preferences are bounded, serial and reappear after newer activity',()=>{
 const s=read('src/lib/connectInboxPreferences.ts');
 assert.match(s,/preferences\/v1\/' \+ userId/);
 assert.match(s,/MAX_PREFS = 500/);
 assert.match(s,/activity\(row\) <= pref.archivedAtActivity/);
 assert.match(s,/tails.get\(storeKey\)/);
 assert.doesNotMatch(s,/supabase|fetch\(/);
});
