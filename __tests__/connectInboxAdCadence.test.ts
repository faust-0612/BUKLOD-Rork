import { buildConnectInboxAdRows, isConnectInboxAdRow } from '../src/lib/connectInboxAdCadence';
describe('Connect inbox ad cadence', () => {
 const items = Array.from({length: 15}, (_, i) => ({ id: String(i) }));
 it('places separate markers at 5, 10 and 15 with stable IDs', () => {
   const rows = buildConnectInboxAdRows(items, { enabled: true, namespace: 'personal' });
   expect(rows.filter(isConnectInboxAdRow).map(x=>x.id)).toEqual(['connect_personal_inline_5','connect_personal_inline_10','connect_personal_inline_15']);
   expect(rows.filter(x=>!isConnectInboxAdRow(x))).toEqual(items);
   expect([rows[5],rows[11],rows[17]].every(isConnectInboxAdRow)).toBe(true);
 });
 it('does not render ads in search, requests or fewer than five conversations', () => {
   expect(buildConnectInboxAdRows(items, {enabled:false,namespace:'personal'})).toEqual(items);
   expect(buildConnectInboxAdRows(items.slice(0,4), {enabled:true,namespace:'personal'})).toEqual(items.slice(0,4));
 });
 it('keeps the same placement identities when conversations reorder', () => {
   const a = buildConnectInboxAdRows(items,{enabled:true,namespace:'community_all'}).filter(isConnectInboxAdRow);
   const b = buildConnectInboxAdRows([...items].reverse(),{enabled:true,namespace:'community_all'}).filter(isConnectInboxAdRow);
   expect(a).toEqual(b);
 });
});
