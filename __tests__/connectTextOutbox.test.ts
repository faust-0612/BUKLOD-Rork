import AsyncStorage from '@react-native-async-storage/async-storage';
import { readConnectTextOutbox, storeConnectTextOutbox, getConnectTextOutboxRow, removeConnectTextOutbox, runConnectTextOutboxDrain, type ConnectTextOutboxRow } from '../src/lib/connectTextOutbox';
jest.mock('../src/lib/connectSendReceipt', () => ({
  connectServerId: (value: string) => /^local-[0-9a-f-]{36}$/i.test(value) ? value.slice(6) : null,
}));
jest.mock('@react-native-async-storage/async-storage', () => {
  const records = new Map<string, string>();
  return { getAllKeys: async () => [...records.keys()], multiGet: async (keys: string[]) => keys.map(key => [key, records.get(key) ?? null]), getItem: async (key: string) => records.get(key) ?? null, setItem: async (key: string, value: string) => {records.set(key,value);}, removeItem: async (key: string) => {records.delete(key);}, clear: async () => records.clear() };
});
const context = { userId: '11111111-1111-4111-8111-111111111111', mode: 'direct' as const, containerId: '22222222-2222-4222-8222-222222222222' };
const row = (i: number): ConnectTextOutboxRow => ({id:'local-01234567-1234-4234-8234-'+String(i).padStart(12,'0'),body:'Message '+i,created_at:'2026-12-01T00:00:00Z',state:'queued'});
beforeEach(async () => {await AsyncStorage.clear();});
test('concurrent writes retain each distinct UUID, with a hard non-evicting room limit', async () => {
 await Promise.all(Array.from({length:100},(_,i)=>storeConnectTextOutbox(context,row(i))));
 expect(await readConnectTextOutbox(context)).toHaveLength(100);
 await expect(storeConnectTextOutbox(context,row(100))).rejects.toThrow('queue is full');
 await removeConnectTextOutbox(context,row(0).id);
 await storeConnectTextOutbox(context,row(100));
 expect(await readConnectTextOutbox(context)).toHaveLength(100);
});
test('same room and UUID are isolated by account and mode', async () => {
 await storeConnectTextOutbox(context,row(0));
 expect(await readConnectTextOutbox({...context,userId:'33333333-3333-4333-8333-333333333333'})).toEqual([]);
 expect(await readConnectTextOutbox({...context,mode:'scope'})).toEqual([]);
});
test('retry state can change but content cannot reuse another UUID', async () => {
 await storeConnectTextOutbox(context,row(0));
 await storeConnectTextOutbox(context,{...row(0),state:'failed'});
 expect((await getConnectTextOutboxRow(context,row(0).id))?.state).toBe('failed');
 await expect(storeConnectTextOutbox(context,{...row(0),body:'Different'})).rejects.toThrow('identity conflict');
});
test('drain tasks execute serially within one conversation', async () => {
 const events:string[]=[];
 await Promise.all([runConnectTextOutboxDrain(context,async()=>{events.push('start1');await Promise.resolve();events.push('end1');}),runConnectTextOutboxDrain(context,async()=>{events.push('start2');events.push('end2');})]);
 expect(events).toEqual(['start1','end1','start2','end2']);
});
