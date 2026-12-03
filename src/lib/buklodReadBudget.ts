import { supabase } from '@/lib/supabase';
import { withBuklodTimeout } from '@/lib/buklodAsyncTimeout';

// Read-only budgets. Never use this on mutations or call creation.
export async function boundedBuklodRead<T>(builder: PromiseLike<T> & { abortSignal?: (signal: AbortSignal) => PromiseLike<T> }, ms: number, label: string): Promise<T> {
  const controller = new AbortController();
  try {
    return await withBuklodTimeout(builder.abortSignal ? builder.abortSignal(controller.signal) : builder, ms, label);
  } finally {
    controller.abort();
  }
}

// Coalesce only concurrent requests for the same authenticated account and room.
// No persistent authorization cache; each new read revalidates on the server.
const pendingRoomDetails = new Map<string, Promise<any>>();
export function readBuklodRoomDetails(scopeId: string, accountId: string | null | undefined): Promise<any> {
  if (!accountId) return Promise.reject(new Error('Authentication required'));
  const key = JSON.stringify([accountId, scopeId]);
  const existing = pendingRoomDetails.get(key);
  if (existing) return existing;
  const request = boundedBuklodRead<any>((supabase as any).rpc('buklod_connect_room_details', { _scope_id: scopeId }), 6500, 'Room details');
  pendingRoomDetails.set(key, request);
  const clear = () => { if (pendingRoomDetails.get(key) === request) pendingRoomDetails.delete(key); };
  void request.then(clear, clear);
  return request;
}
