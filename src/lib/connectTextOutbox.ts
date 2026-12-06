import AsyncStorage from '@react-native-async-storage/async-storage';
import { connectServerId, type ConnectSendReceipt } from '@/lib/connectSendReceipt';
import { validConnectMediaManifest, type ConnectMediaFile } from '@/lib/connectMediaManifest.mjs';

export type ConnectTextOutboxContext = { userId: string; mode: 'direct' | 'scope'; containerId: string };
export type ConnectTextOutboxRow = { id: string; body: string; created_at: string; state: 'queued' | 'failed'; media?: ConnectMediaFile[]; attempts?: number; retry_at?: number };
export type ConnectQueuedReceipt = ConnectSendReceipt & { message?: { body: string; attachment_path: string; attachment_name: string; attachment_mime: string; attachment_size: number } };
const MAX_ROWS = 100;
const MAX_BODY = 65536;
const storageTails = new Map<string, Promise<unknown>>();
const drainTails = new Map<string, Promise<unknown>>();
const focusedRooms = new Map<string, number>();
const wakeListeners = new Set<(userId: string) => void>();
const receiptListeners = new Set<(context: ConnectTextOutboxContext, id: string, receipt: ConnectQueuedReceipt | null) => void>();
export function subscribeConnectOutboxWake(listener: (userId: string) => void) {
  wakeListeners.add(listener);
  return () => { wakeListeners.delete(listener); };
}
function wake(userId: string) {
  for (const listener of wakeListeners) { try { listener(userId); } catch {} }
}
export function isConnectOutboxRoomFocused(context: ConnectTextOutboxContext) {
  return (focusedRooms.get(prefix(context)) ?? 0) > 0;
}
export function focusConnectOutboxRoom(context: ConnectTextOutboxContext) {
  const key = prefix(context);
  focusedRooms.set(key, (focusedRooms.get(key) ?? 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const count = (focusedRooms.get(key) ?? 1) - 1;
    if (count > 0) focusedRooms.set(key, count);
    else { focusedRooms.delete(key); wake(context.userId); }
  };
}
export function subscribeConnectOutboxReceipt(listener: (context: ConnectTextOutboxContext, id: string, receipt: ConnectQueuedReceipt | null) => void) {
  receiptListeners.add(listener);
  return () => { receiptListeners.delete(listener); };
}
export function emitConnectOutboxReceipt(context: ConnectTextOutboxContext, id: string, receipt: ConnectQueuedReceipt | null) {
  for (const listener of receiptListeners) { try { listener(context, id, receipt); } catch {} }
}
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
    (r.body.length > 0 || validConnectMediaManifest(r.media)) && r.body.length <= MAX_BODY &&
    (r.media === undefined || validConnectMediaManifest(r.media)) && Number.isFinite(Date.parse(r.created_at)) &&
    (r.attempts === undefined || (Number.isInteger(r.attempts) && r.attempts >= 0 && r.attempts <= 4)) &&
    (r.retry_at === undefined || (Number.isSafeInteger(r.retry_at) && r.retry_at >= 0)) &&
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
      if (!valid(old) || old.body !== row.body || JSON.stringify(old.media ?? null) !== JSON.stringify(row.media ?? null)) throw new Error('Message identity conflict.');
    }
    await AsyncStorage.setItem(key, JSON.stringify(row));
    if (row.state === 'queued' && (row.retry_at ?? 0) <= Date.now() && !isConnectOutboxRoomFocused(c)) wake(c.userId);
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

/** One key scan per account wake, batched reads, no cross-account records. */
export async function listConnectAccountOutbox(userId: string): Promise<Array<{ context: ConnectTextOutboxContext; row: ConnectTextOutboxRow }>> {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return [];
  const base = '@buklod/cache/v1/' + userId + '/connect-outbox:';
  const keys = (await AsyncStorage.getAllKeys()).filter(key => key.startsWith(base));
  const result: Array<{ context: ConnectTextOutboxContext; row: ConnectTextOutboxRow }> = [];
  for (let i = 0; i < keys.length; i += 100) {
    for (const [key, raw] of await AsyncStorage.multiGet(keys.slice(i, i + 100))) {
      const [mode, containerId, id, extra] = key.slice(base.length).split(':');
      if (extra !== undefined || (mode !== 'direct' && mode !== 'scope') || !/^[0-9a-f-]{36}$/i.test(containerId ?? '') || !id) continue;
      try {
        const row = JSON.parse(raw ?? 'null');
        if (valid(row) && row.id === id && row.state === 'queued') result.push({ context: { userId, mode, containerId }, row });
      } catch {}
    }
  }
  return result.sort((a, b) => a.row.created_at.localeCompare(b.row.created_at) || a.row.id.localeCompare(b.row.id));
}
