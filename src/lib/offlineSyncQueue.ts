import AsyncStorage from '@react-native-async-storage/async-storage';

const QUEUE_KEY = '@buklod/offline-sync/v1';
const MAX_QUEUE_ITEMS = 500;
const RETRY_DELAYS_MS = [
  2_000,
  5_000,
  15_000,
  60_000,
  5 * 60_000,
  15 * 60_000,
  60 * 60_000,
];

export type OfflineQueueItem = {
  id: string;
  kind: string;
  payload: unknown;
  userId: string | null;
  dedupeKey: string | null;
  /** Operations on the same record depend on the preceding server receipt. */
  orderingKey?: string | null;
  createdAt: number;
  updatedAt: number;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: number;
  lastError: string | null;
};

export type OfflineQueueSnapshot = {
  pendingCount: number;
  items: OfflineQueueItem[];
};

export type OfflineQueueHandler = (
  item: OfflineQueueItem,
) => Promise<void | { serverAcknowledged: true }>;

export class OfflineQueuePermanentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OfflineQueuePermanentError';
  }
}

// Never silently evict an unsynced action when the device queue is full.
export class OfflineQueueCapacityError extends Error {
  constructor() {
    super(`Offline queue is full (${MAX_QUEUE_ITEMS} pending actions). Sync or remove a pending item before saving another.`);
    this.name = 'OfflineQueueCapacityError';
  }
}

// A queued action for a different signed-in account must wait, not fail,
// consume attempts, or be replayed under the wrong user's credentials.
export class OfflineQueueDeferredError extends Error {
  constructor(message = 'Waiting for the original account to sign in.') {
    super(message);
    this.name = 'OfflineQueueDeferredError';
  }
}

const handlers = new Map<string, OfflineQueueHandler>();
const listeners = new Set<(snapshot: OfflineQueueSnapshot) => void>();

let mutationChain: Promise<unknown> = Promise.resolve();
let draining: Promise<OfflineQueueSnapshot> | null = null;
const recoveryReceipts = new Map<string, number>();
export function hasOfflineRecoveryReceipt(item: OfflineQueueItem): boolean {
  return recoveryReceipts.get(item.id) === item.updatedAt;
}
export async function getAccountRecoveryItems(userId: string): Promise<OfflineQueueItem[]> {
  const items = await readQueue();
  return items.filter(item => item.userId === userId);
}

function queueMutation<T>(fn: () => Promise<T>): Promise<T> {
  const next = mutationChain.then(fn, fn);
  mutationChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

function id(): string {
  return `oq_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function cleanError(error: unknown): string {
  const message =
    error instanceof Error ? error.message : String(error ?? 'Sync failed.');
  return message.replace(/\s+/g, ' ').trim().slice(0, 600);
}

async function readQueue(): Promise<OfflineQueueItem[]> {
  // A missing key is empty; a transient read failure or malformed queue
  // is not. Never overwrite pending records with a fabricated empty list.
  const raw = await AsyncStorage.getItem(QUEUE_KEY);
  if (raw == null) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.some(row =>
    !row || typeof row.id !== 'string' || typeof row.kind !== 'string'
  )) {
    throw new Error('Offline queue storage is invalid; pending actions preserved.');
  }
  return parsed as OfflineQueueItem[];
}

async function writeQueue(items: OfflineQueueItem[]): Promise<void> {
  // Persist append order even if the device clock changes between saves.
  const safe = items;
  // Older versions silently kept only the newest 500 rows. Retain all
  // previously persisted actions, including any oversized legacy queue;
  // enforce the cap only when accepting a *new* action below.

  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(safe));
  const snapshot = { pendingCount: safe.length, items: safe };
  listeners.forEach((listener) => {
    try {
      listener(snapshot);
    } catch {
      // Listener errors must not break persistence.
    }
  });
}

export async function getOfflineQueueSnapshot(): Promise<OfflineQueueSnapshot> {
  const items = await readQueue();
  return { pendingCount: items.length, items };
}

export function subscribeOfflineQueue(
  listener: (snapshot: OfflineQueueSnapshot) => void,
): () => void {
  listeners.add(listener);
  void getOfflineQueueSnapshot().then(snapshot => {
    if (listeners.has(listener)) listener(snapshot);
  }).catch(() => undefined);
  return () => listeners.delete(listener);
}

export function registerOfflineQueueHandler(
  kind: string,
  handler: OfflineQueueHandler,
): () => void {
  handlers.set(kind, handler);
  return () => {
    if (handlers.get(kind) === handler) {
      handlers.delete(kind);
    }
  };
}

export async function enqueueOfflineAction(args: {
  kind: string;
  payload: unknown;
  userId?: string | null;
  dedupeKey?: string | null;
  orderingKey?: string | null;
  maxAttempts?: number;
}): Promise<OfflineQueueItem> {
  if (!args.kind.trim()) {
    throw new Error('Offline queue action kind is required.');
  }

  return queueMutation(async () => {
    const items = await readQueue();
    const now = Date.now();
    const dedupeKey = args.dedupeKey?.trim() || null;

    const orderingKey = args.orderingKey?.trim() || null;
    if (orderingKey && !args.userId) throw new Error('Ordered actions require an account.');
    if (dedupeKey) {
      const existingIndex = items.findIndex(
        (row) =>
          row.kind === args.kind &&
          row.dedupeKey === dedupeKey &&
          (row.orderingKey ?? null) === orderingKey &&
          row.userId === (args.userId ?? null),
      );

      if (existingIndex >= 0) {
        const updated: OfflineQueueItem = {
          ...items[existingIndex],
          payload: args.payload,
          // Two edits can arrive in the same millisecond. Keep versions
          // distinct so the older replay can never consume the new edit.
          updatedAt: Math.max(now, items[existingIndex].updatedAt + 1),
          attempts: 0,
          nextAttemptAt: now,
          lastError: null,
        };
        items[existingIndex] = updated;
        await writeQueue(items);
        return updated;
      }
    }

    if (items.length >= MAX_QUEUE_ITEMS) {
      throw new OfflineQueueCapacityError();
    }

    const row: OfflineQueueItem = {
      id: id(),
      kind: args.kind.trim(),
      payload: args.payload,
      userId: args.userId ?? null,
      dedupeKey,
      orderingKey,
      createdAt: now,
      updatedAt: now,
      attempts: 0,
      maxAttempts: Math.max(1, Number(args.maxAttempts ?? 8)),
      nextAttemptAt: now,
      lastError: null,
    };

    items.push(row);
    await writeQueue(items);
    return row;
  });
}

// A manual retry must not re-create a completed action, overwrite a newer
// draft, or mint a new operation id after a lost response.
export function retryStoppedAction(owner:string, item:OfflineQueueItem):Promise<boolean> {
  return queueMutation(async()=>{
    if(!owner || item.userId!==owner || !item.orderingKey)return false;
    const items=await readQueue();
    const row=items.find(r=>r.id===item.id && r.userId===owner && r.kind===item.kind);
    if(!row || row.updatedAt!==item.updatedAt || row.nextAttemptAt!==Number.MAX_SAFE_INTEGER)
      return false;
    const now=Date.now();
    row.updatedAt=Math.max(row.updatedAt+1,now);
    row.nextAttemptAt=now;
    row.attempts=0;
    row.lastError=null;
    await writeQueue(items);
    return true;
  });
}

export async function removeOfflineQueueItem(itemId: string): Promise<void> {
  await queueMutation(async () => {
    const items = await readQueue();
    await writeQueue(items.filter((row) => row.id !== itemId));
  });
}

export async function clearOfflineQueueForUser(
  userId: string,
): Promise<void> {
  await queueMutation(async () => {
    const items = await readQueue();
    await writeQueue(items.filter((row) => row.userId !== userId));
  });
}

async function processOne(item: OfflineQueueItem): Promise<void> {
  const handler = handlers.get(item.kind);
  if (!handler) {
    return;
  }

  // The bounded wave is a snapshot. An action can be removed or edited
  // while an earlier wave item is running; do not dispatch that stale copy.
  const stillCurrent = await queueMutation(async () => {
    const rows = await readQueue();
    const current = rows.find(row => row.id === item.id);
    if (item.orderingKey && rows.find(row => row.userId === item.userId &&
        row.orderingKey === item.orderingKey)?.id !== item.id) return false;
    return current?.updatedAt === item.updatedAt;
  });
  if (!stillCurrent || handlers.get(item.kind) !== handler) return;

  try {
    const result = await handler(item);
    if (item.orderingKey && result?.serverAcknowledged !== true) {
      throw new Error('Waiting for a server receipt.');
    }
    // A successful older replay must not remove a newly edited action.
    await queueMutation(async () => {
      const items = await readQueue();
      const current = items.find(row => row.id === item.id);
      if (!current || current.updatedAt !== item.updatedAt) return;
      await writeQueue(items.filter(row => row.id !== item.id));
      if (result?.serverAcknowledged === true) recoveryReceipts.set(item.id, item.updatedAt);
      if (recoveryReceipts.size > 1000) {
        const oldest = recoveryReceipts.keys().next().value;
        if (oldest !== undefined) recoveryReceipts.delete(oldest);
      }
    });
  } catch (error) {
    if (error instanceof OfflineQueueDeferredError) return;
    await queueMutation(async () => {
      const items = await readQueue();
      const index = items.findIndex((row) => row.id === item.id);
      if (index < 0) return;

      const current = items[index];
      // A late failure belongs to the replayed version, not to a new edit.
      if (current.updatedAt !== item.updatedAt) return;
      const attempts = current.attempts + 1;
      const permanent = error instanceof OfflineQueuePermanentError;
      const exhausted = attempts >= current.maxAttempts;

      if (permanent || exhausted) {
        items[index] = {
          ...current,
          attempts,
          updatedAt: Date.now(),
          nextAttemptAt: Number.MAX_SAFE_INTEGER,
          lastError: cleanError(error),
        };
      } else {
        const delay =
          RETRY_DELAYS_MS[
            Math.min(attempts - 1, RETRY_DELAYS_MS.length - 1)
          ] ?? RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1];

        items[index] = {
          ...current,
          attempts,
          updatedAt: Date.now(),
          nextAttemptAt: Date.now() + delay,
          lastError: cleanError(error),
        };
      }

      await writeQueue(items);
    });
  }
}

/**
 * Do not start a visible sync for an empty, delayed, exhausted, unknown-kind,
 * or different-account queue. This is only a preflight: drain still rechecks.
 */
export async function hasReplayableOfflineQueueItems(
  userId?: string | null,
): Promise<boolean> {
  const { items } = await getOfflineQueueSnapshot();
  const now = Date.now();
  return replayGroups(items, userId, now).length > 0;
}

// One serial worker per record, other records may proceed independently.
// A blocked head (including a failed or unknown kind) never lets a later
// confirmation, vote or edit overtake the action it references.
function replayGroups(items: OfflineQueueItem[], userId: string | null | undefined, now: number) {
  const groups = new Map<string, OfflineQueueItem[]>();
  const blocked = new Set<string>();
  for (const item of items) {
    if (userId !== undefined && item.userId !== null && item.userId !== userId) continue;
    const key = item.orderingKey ? JSON.stringify([item.userId, item.orderingKey]) : item.id;
    if (blocked.has(key)) continue;
    if (!(item.nextAttemptAt <= now && item.attempts < item.maxAttempts && handlers.has(item.kind))) {
      blocked.add(key);
      continue;
    }
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export async function drainOfflineQueue(options?: {
  concurrency?: number;
  /** Max eligible actions to replay in this wave; omitted preserves manual full drain. */
  maxItems?: number;
  /** Auto-replay must not starve behind actions owned by another account. */
  userId?: string | null;
}): Promise<OfflineQueueSnapshot> {
  if (draining) return draining;

  draining = (async () => {
    const now = Date.now();
    const snapshot = await getOfflineQueueSnapshot();
    const groups = replayGroups(snapshot.items, options?.userId, now);
    const requestedLimit = Number(options?.maxItems);
    let remaining = options?.maxItems == null || !Number.isFinite(requestedLimit)
      ? snapshot.items.length
      : Math.max(1, Math.min(50, Math.floor(requestedLimit)));
    const wave: OfflineQueueItem[][] = [];
    for (const group of groups) {
      if (!remaining) break;
      wave.push(group.slice(0, remaining));
      remaining -= wave[wave.length - 1].length;
    }

    const concurrency = Math.max(
      1,
      Math.min(3, Number(options?.concurrency ?? 2)),
    );

    let cursor = 0;
    const workers = Array.from(
      { length: Math.min(concurrency, wave.length) },
      async () => {
        while (cursor < wave.length) {
          const group = wave[cursor++];
          for (const item of group) {
            await processOne(item);
            if (item.orderingKey && !hasOfflineRecoveryReceipt(item)) break;
          }
        }
      },
    );

    // Keep the drain lock until every worker settles, even if one local
    // persistence operation failed, so a new drain can't overlap a live one.
    const settled = await Promise.allSettled(workers);
    const failed = settled.find(result => result.status === 'rejected');
    if (failed?.status === 'rejected') throw failed.reason;
    return getOfflineQueueSnapshot();
  })();

  try {
    return await draining;
  } finally {
    draining = null;
  }
}

/*
 * SECURITY / CONFLICT POLICY:
 * Do not enqueue passwords, tokens, face embeddings, payment secrets,
 * role/admin mutations, grade releases, locked-grade changes, or other
 * high-impact server-authoritative writes. Those remain online-only.
 *
 * Each feature explicitly registers its own replay handler. This prevents
 * the shared queue from blindly replaying arbitrary Supabase mutations.
 */
