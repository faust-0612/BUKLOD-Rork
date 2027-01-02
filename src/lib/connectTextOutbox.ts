import AsyncStorage from '@react-native-async-storage/async-storage';
import { connectServerId, insertConnectMessage, type ConnectSendReceipt } from '@/lib/connectSendReceipt';

export type ConnectTextOutboxContext = { userId: string; mode: 'direct' | 'scope'; containerId: string };
export type ConnectTextOutboxRow = { id: string; body: string; created_at: string; state: 'queued' | 'failed'; attempts?: number; retryAt?: number };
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
// Unsent rows live outside the disposable history LRU, including on logout.
const subscribers = new Set<(ctx: ConnectTextOutboxContext, id: string, ack: ConnectSendReceipt | null) => void>();
export function onConnectOutboxResult(listener: Parameters<typeof subscribers.add>[0]) {
  subscribers.add(listener);
  return () => { subscribers.delete(listener); };
}

export function failedConnectAttempt(row: ConnectTextOutboxRow, error: unknown): ConnectTextOutboxRow {
  const code = (error as { code?: string })?.code ?? '';
  const attempts = (row.attempts ?? 0) + 1;
  const permanent = ['42501','23503','23505','23514','22023'].includes(code) || attempts >= 6;
  return { ...row, attempts, state: permanent ? 'failed' : 'queued',
    retryAt: permanent ? undefined : Date.now() + Math.min(300_000, 3000 * 2 ** attempts) };
}

export async function replayConnectOutboxes(client: any, userId: string, canRun: () => boolean, limit = 8) {
  if (!/^[0-9a-f-]{36}$/i.test(userId) || !canRun()) return;
  const root = '@buklod/cache/v1/' + userId + '/connect-outbox:';
  const rooms = new Map<string, ConnectTextOutboxContext>();
  for (const key of await AsyncStorage.getAllKeys()) {
    if (!key.startsWith(root)) continue;
    const [mode, containerId] = key.slice(root.length).split(':');
    if ((mode === 'direct' || mode === 'scope') && /^[0-9a-f-]{36}$/i.test(containerId)) {
      rooms.set(mode + containerId, { userId, mode, containerId });
    }
  }
  let remaining = Math.min(8, limit);
  for (const context of rooms.values()) {
    if (!canRun() || remaining <= 0) break;
    await runConnectTextOutboxDrain(context, async () => {
      for (const row of await readConnectTextOutbox(context)) {
        if (!canRun() || remaining <= 0 || row.state !== 'queued' || (row.retryAt ?? 0) > Date.now()) break;
        const auth = await client.auth.getSession();
        if (auth.error || auth.data.session?.user.id !== userId || !canRun()) return;
        const latest = await getConnectTextOutboxRow(context, row.id);
        if (!canRun() || !latest || latest.body !== row.body || latest.state !== 'queued') break;
        remaining--;
        const direct = context.mode === 'direct';
        let receipt: ConnectSendReceipt | null = null;
        try {
          receipt = await insertConnectMessage(client,
            direct ? 'buklod_connect_direct_messages' : 'buklod_connect_scope_messages', {
              sender_id: userId, body: row.body,
              ...(direct ? { thread_id: context.containerId } : { scope_id: context.containerId }),
              attachment_path: null, attachment_name: null, attachment_mime: null, attachment_size: null,
            }, row.id);
        } catch (error) {
          const retry = failedConnectAttempt(row, error);
          if (await getConnectTextOutboxRow(context, row.id)) await storeConnectTextOutbox(context, retry);
          if (retry.state === 'queued') break;
        }
        if (receipt) await acknowledgeConnectText(context, row, receipt);
        for (const listener of subscribers) listener(context, row.id, receipt);
        if (!receipt) break;
      }
    });
  }
}

async function acknowledgeConnectText(context: ConnectTextOutboxContext, row: ConnectTextOutboxRow, receipt: ConnectSendReceipt) {
  if (receipt.id !== connectServerId(row.id) || !receipt.created_at) throw Error('Receipt mismatch');
  await removeConnectTextOutbox(context, row.id);
}
