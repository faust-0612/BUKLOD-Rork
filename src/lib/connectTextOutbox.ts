import AsyncStorage from '@react-native-async-storage/async-storage';
import { connectServerId } from '@/lib/connectSendReceipt';

export type ConnectTextOutboxContext = { userId: string; mode: 'direct' | 'scope'; containerId: string };
export type ConnectTextOutboxRow = { id: string; body: string; created_at: string; state: 'queued' | 'failed' };
const MAX_ROWS = 100;
const MAX_BODY = 65536;
const storageTails = new Map<string, Promise<unknown>>();
const drainTails = new Map<string, Promise<unknown>>();
function prefix(c: ConnectTextOutboxContext) {
  if (![c.userId, c.containerId].every(v => /^[0-9a-f-]{36}$/i.test(v))) throw new Error('Invalid outbox identity.');
  return '@buklod/cache/v1/' + c.userId + '/connect-outbox:' + c.mode + ':' + c.containerId + ':';
}
function serial<T>(map: Map<string, Promise<unknown>>, key: string, task: () => Promise<T>): Promise<T> {
  const result = (map.get(key) ?? Promise.resolve()).catch(() => undefined).then(task);
  map.set(key, result);
  void result.then(() => { if (map.get(key) === result) map.delete(key); }, () => { if (map.get(key) === result) map.delete(key); });
  return result;
}
function valid(r: any): r is ConnectTextOutboxRow {
  return !!r && typeof r.id === 'string' && !!connectServerId(r.id) && typeof r.body === 'string' &&
    r.body.length > 0 && r.body.length <= MAX_BODY && Number.isFinite(Date.parse(r.created_at)) &&
    (r.state === 'queued' || r.state === 'failed');
}
export async function getConnectTextOutboxRow(c: ConnectTextOutboxContext, id: string): Promise<ConnectTextOutboxRow | null> {
  if (!connectServerId(id)) return null;
  const raw = await AsyncStorage.getItem(prefix(c) + id);
  if (!raw) return null;
  try { const row = JSON.parse(raw); return valid(row) && row.id === id ? row : null; } catch { return null; }
}
export async function readConnectTextOutbox(c: ConnectTextOutboxContext): Promise<ConnectTextOutboxRow[]> {
  const p = prefix(c);
  const keys = (await AsyncStorage.getAllKeys()).filter(k => k.startsWith(p));
  if (!keys.length) return [];
  const pairs = await AsyncStorage.multiGet(keys);
  const rows: ConnectTextOutboxRow[] = [];
  for (const [key, raw] of pairs) {
    try { const row = JSON.parse(raw ?? 'null'); if (valid(row) && key === p + row.id) rows.push(row); } catch {}
  }
  return rows.sort((a,b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
}
export function storeConnectTextOutbox(c: ConnectTextOutboxContext, row: ConnectTextOutboxRow): Promise<void> {
  const p = prefix(c);
  if (!valid(row)) return Promise.reject(new Error('Message is too large or invalid.'));
  return serial(storageTails, p, async () => {
    const key = p + row.id;
    const existing = await AsyncStorage.getItem(key);
    if (!existing && (await AsyncStorage.getAllKeys()).filter(k => k.startsWith(p)).length >= MAX_ROWS) {
      throw new Error('Unsent message queue is full. Retry or remove older messages first.');
    }
    if (existing) {
      const old = JSON.parse(existing);
      if (!valid(old) || old.body !== row.body) throw new Error('Message identity conflict.');
    }
    await AsyncStorage.setItem(key, JSON.stringify(row));
  });
}
export function removeConnectTextOutbox(c: ConnectTextOutboxContext, id: string): Promise<void> {
  const p = prefix(c);
  if (!connectServerId(id)) return Promise.resolve();
  return serial(storageTails, p, () => AsyncStorage.removeItem(p + id));
}
export function runConnectTextOutboxDrain<T>(c: ConnectTextOutboxContext, task: () => Promise<T>): Promise<T> {
  return serial(drainTails, prefix(c), task);
}
// Individual records are excluded from the history LRU index and covered
// by the existing account-scoped cache-clear prefix.
