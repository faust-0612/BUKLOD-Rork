import { organizeConnectInbox, isInboxArchived } from '../src/lib/connectInboxPreferences';
const a = {id:'a',last_message_at:'2026-12-01T03:00:00Z',unread_count:1};
const b = {id:'b',last_message_at:'2026-12-01T02:00:00Z',unread_count:0};
const c = {id:'c',last_message_at:'2026-12-01T01:00:00Z',unread_count:2};
const rows=[a,b,c];
const p={b:{pinned:true},c:{archivedAtActivity:Date.parse(c.last_message_at)}};
test('pinned conversations lead without losing newest-first within groups',()=>expect(organizeConnectInbox(rows,r=>r.id,p,'all',false).map(r=>r.id)).toEqual(['b','a']));
test('archive, unread, search and newer activity',()=>{
 expect(organizeConnectInbox(rows,r=>r.id,p,'archived',false)).toEqual([c]);
 expect(organizeConnectInbox(rows,r=>r.id,p,'unread',false)).toEqual([a]);
 expect(organizeConnectInbox(rows,r=>r.id,p,'all',true)).toHaveLength(3);
 expect(isInboxArchived({...c,last_message_at:'2026-12-01T04:00:00Z'},p.c)).toBe(false);
});
