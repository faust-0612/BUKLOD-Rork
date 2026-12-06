import { randomUUID } from 'expo-crypto';
import { withBuklodTimeout } from '@/lib/buklodAsyncTimeout';

export type ConnectSendReceipt = { id: string; created_at: string };
type Payload = { sender_id: string; body: string; thread_id?: string; scope_id?: string; attachment_path?: string | null; attachment_name?: string | null; attachment_mime?: string | null; attachment_size?: number | null };
export const makeConnectLocalId = () => 'local-' + randomUUID();
export function connectServerId(localId: string): string | null {
  const id = localId.startsWith('local-') ? localId.slice(6) : '';
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : null;
}

/** Existing UUID primary key and RLS; never upsert or bypass authorization. */
export async function insertConnectMessage(client: any, table: 'buklod_connect_direct_messages' | 'buklod_connect_scope_messages', payload: Payload, localId: string): Promise<ConnectSendReceipt> {
  const id = connectServerId(localId);
  if (!id) throw new Error('Invalid message identifier.');
  const containerKey = table === 'buklod_connect_direct_messages' ? 'thread_id' : 'scope_id';
  const containerId = payload[containerKey];
  if (!containerId || !payload.sender_id) throw new Error('Message conversation unavailable.');
  let failure: unknown;
  try {
    const result = await withBuklodTimeout<any>(client.from(table).insert({ ...payload, id }).select('id,created_at').single(), 20000, 'Message send');
    if (!result.error && result.data?.id === id && result.data?.created_at) return result.data;
    failure = result.error ?? new Error('Message delivery not confirmed.');
  } catch (error) { failure = error; }
  // A lost HTTP response can hide a successful insert. Read only the same
  // sender/container/UUID and verify the payload before showing Sent.
  try {
    const result = await withBuklodTimeout<any>(client.from(table)
      .select('id,created_at,sender_id,body,attachment_path,attachment_name,attachment_mime,attachment_size')
      .eq('id', id).eq('sender_id', payload.sender_id).eq(containerKey, containerId).maybeSingle(),
      8000, 'Message confirmation');
    const row = result.data;
    if (!result.error && row?.id === id && row.created_at && row.sender_id === payload.sender_id &&
        row.body === payload.body && (row.attachment_path ?? null) === (payload.attachment_path ?? null) &&
        (row.attachment_name ?? null) === (payload.attachment_name ?? null) &&
        (row.attachment_mime ?? null) === (payload.attachment_mime ?? null) &&
        (row.attachment_size ?? null) === (payload.attachment_size ?? null)) return { id, created_at: row.created_at };
  } catch { /* Explicit retry reuses this UUID. */ }
  throw failure ?? new Error('Message delivery not confirmed.');
}
