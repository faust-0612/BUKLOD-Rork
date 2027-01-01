/**
 * BUKLOD = Offline-First + Online-Synchronized.
 * Local data powers the interface; internet keeps it current.
 *
 * Central cache + pending-action queue using existing AsyncStorage.
 * No new native dependencies.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import { SCALE_LIMITS } from '@/lib/performanceScale';
import { peekCommunityMediaUrl } from '@/lib/buklodMediaUrl';

const CACHE_PREFIX = '@buklod/offline/cache/v1/';
const PENDING_KEY = '@buklod/offline/pending/v1';
const MAX_PENDING_ACTIONS = 500;
const META_KEY = '@buklod/offline/meta/v1';

export type BuklodSyncStatus =
  | 'saved_offline'
  | 'waiting_to_sync'
  | 'syncing'
  | 'synced'
  | 'failed_to_sync';

export type BuklodPendingActionType =
  | 'org_upsert_record'
  | 'org_delete_record'
  | 'community_post_draft';

export type BuklodPendingAction = {
  id: string;
  type: BuklodPendingActionType;
  /** Older records without an owner remain preserved but cannot auto-replay. */
  ownerUserId?: string;
  scopeKey: string;
  label: string;
  payload: Record<string, unknown>;
  status: BuklodSyncStatus;
  createdAt: string;
  updatedAt: string;
  retryCount: number;
  lastError?: string;
};

type CacheEnvelope<T> = {
  v: 1;
  updatedAt: string;
  data: T;
};

type CacheMeta = Record<
  string,
  {
    updatedAt: string;
    source: 'cache' | 'network';
  }
>;

type PendingListener = () => void;

const pendingListeners = new Set<PendingListener>();

type PendingHandler = (
  action: BuklodPendingAction,
) => Promise<void>;

const pendingHandlers = new Map<
  BuklodPendingActionType,
  PendingHandler
>();

export class PendingActionDeferredError extends Error {
  constructor() {
    super('Waiting for the original account.');
    this.name = 'PendingActionDeferredError';
  }
}


let flushInFlight: Promise<void> | null = null;
let pendingMutationChain: Promise<unknown> = Promise.resolve();

// AsyncStorage has no atomic read-modify-write operation. Without serializing
// mutations, simultaneous offline saves or a save racing with flush can
// overwrite another pending action before it ever reaches the backend.
function queuePendingMutation<T>(mutation: () => Promise<T>): Promise<T> {
  const task = pendingMutationChain.then(mutation, mutation);
  pendingMutationChain = task.then(
    () => undefined,
    () => undefined,
  );
  return task;
}

const memoryCache = new Map<string, unknown>();

function notifyPendingListeners() {
  for (const listener of pendingListeners) {
    try {
      listener();
    } catch {
      // ignore listener failures
    }
  }
}

function cacheStorageKey(cacheKey: string) {
  return `${CACHE_PREFIX}${cacheKey}`;
}

function createActionId() {
  return `pending_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function buklodSyncStatusLabel(
  status: BuklodSyncStatus,
): string {
  switch (status) {
    case 'saved_offline':
      return 'Saved Offline';
    case 'waiting_to_sync':
      return 'Waiting to Sync';
    case 'syncing':
      return 'Syncing…';
    case 'synced':
      return 'Synced';
    case 'failed_to_sync':
      return 'Failed to Sync';
    default:
      return 'Unknown';
  }
}

export function readOfflineCacheSync<T>(
  cacheKey: string,
): T | null {
  if (!cacheKey) {
    return null;
  }

  const hit = memoryCache.get(cacheKey);
  return hit === undefined ? null : (hit as T);
}

export async function readOfflineCache<T>(
  cacheKey: string,
): Promise<T | null> {
  const memoryHit = readOfflineCacheSync<T>(cacheKey);
  if (memoryHit != null) {
    return memoryHit;
  }

  try {
    const raw = await AsyncStorage.getItem(
      cacheStorageKey(cacheKey),
    );
    if (!raw) {
      return null;
    }

    const envelope = JSON.parse(raw) as CacheEnvelope<T>;
    if (!envelope || envelope.v !== 1) {
      return null;
    }

    const data = envelope.data ?? null;
    if (data != null) {
      memoryCache.set(cacheKey, data);
    }

    return data;
  } catch {
    return null;
  }
}

export async function writeOfflineCache<T>(
  cacheKey: string,
  data: T,
  source: 'cache' | 'network' = 'network',
): Promise<void> {
  const envelope: CacheEnvelope<T> = {
    v: 1,
    updatedAt: new Date().toISOString(),
    data,
  };

  memoryCache.set(cacheKey, data);

  await AsyncStorage.setItem(
    cacheStorageKey(cacheKey),
    JSON.stringify(envelope),
  );

  try {
    const raw = await AsyncStorage.getItem(META_KEY);
    const meta = raw
      ? (JSON.parse(raw) as CacheMeta)
      : {};

    meta[cacheKey] = {
      updatedAt: envelope.updatedAt,
      source,
    };

    await AsyncStorage.setItem(
      META_KEY,
      JSON.stringify(meta),
    );
  } catch {
    // meta is optional
  }
}

export async function readCacheUpdatedAt(
  cacheKey: string,
): Promise<string | null> {
  try {
    const raw = await AsyncStorage.getItem(META_KEY);
    if (!raw) {
      return null;
    }

    const meta = JSON.parse(raw) as CacheMeta;
    return meta[cacheKey]?.updatedAt ?? null;
  } catch {
    return null;
  }
}

export function keepStableCommunityMedia<
  T extends {
    id?: string | number;
    media_path?: string | null;
    media_url?: string | null;
    media_items?: any[];
  },
>(previous: T[], next: T[]): T[] {
  const prevById = new Map(
    previous.map(row => [String(row.id ?? ''), row]),
  );

  return next.map(row => {
    const old = prevById.get(String(row.id ?? ''));
    const path = String(row.media_path ?? old?.media_path ?? '').trim();
    const stableUrl =
      peekCommunityMediaUrl(
        path,
        old?.media_url || row.media_url || null,
      );

    const oldItems = Array.isArray(old?.media_items)
      ? old.media_items
      : [];
    const nextItems = Array.isArray(row.media_items)
      ? row.media_items
      : oldItems;

    const mediaItems = nextItems.map((item: any, index: number) => {
      const itemPath = String(
        item?.media_path ?? oldItems[index]?.media_path ?? '',
      ).trim();
      return {
        ...oldItems[index],
        ...item,
        media_path: itemPath || item?.media_path,
        media_url:
          peekCommunityMediaUrl(
            itemPath,
            oldItems[index]?.media_url || item?.media_url || null,
          ),
      };
    });

    return {
      ...old,
      ...row,
      media_path: path || row.media_path,
      media_url: stableUrl,
      media_items: mediaItems,
    };
  });
}

export function mergeCommunityFeedPosts<T extends { id?: string | number }>(
  cached: T[],
  fresh: T[],
): T[] {
  const byId = new Map<string, T>();

  for (const row of cached) {
    if (row?.id != null) {
      byId.set(String(row.id), row);
    }
  }

  for (const row of fresh) {
    if (row?.id != null) {
      byId.set(String(row.id), row);
    }
  }

  const merged = Array.from(byId.values());

  merged.sort((a, b) => {
    const aTime = Date.parse(
      String((a as { created_at?: string }).created_at ?? ''),
    );
    const bTime = Date.parse(
      String((b as { created_at?: string }).created_at ?? ''),
    );

    if (Number.isFinite(aTime) && Number.isFinite(bTime)) {
      return bTime - aTime;
    }

    return 0;
  });

  return merged.slice(
    0,
    SCALE_LIMITS.offlineCommunityCachePosts,
  );
}

async function readPendingActions(): Promise<BuklodPendingAction[]> {
  const raw = await AsyncStorage.getItem(PENDING_KEY);
  if (raw == null) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.some(row =>
    !row || typeof row.id !== 'string' || typeof row.type !== 'string'
  )) {
    throw new Error('Pending action storage is invalid; unsent records preserved.');
  }
  return parsed as BuklodPendingAction[];
}

async function writePendingActions(
  actions: BuklodPendingAction[],
) {
  await AsyncStorage.setItem(
    PENDING_KEY,
    JSON.stringify(actions),
  );
  notifyPendingListeners();
}

export function subscribePendingActions(
  listener: PendingListener,
) {
  pendingListeners.add(listener);
  return () => {
    pendingListeners.delete(listener);
  };
}

export async function listPendingActions(userId: string | null): Promise<BuklodPendingAction[]> {
  if (!userId) return [];
  return (await readPendingActions()).filter(item => item.ownerUserId === userId);
}

export async function countUnsyncedPendingActions(userId: string | null): Promise<number> {
  const actions = await listPendingActions(userId);
  // Interrupted 'syncing' actions are still pending; their unresolved server
  // status does not authorize blind replay or falsely mark them synced.
  return actions.filter(item => item.status !== 'synced').length;
}

export function registerPendingActionHandler(
  type: BuklodPendingActionType,
  handler: PendingHandler,
) {
  pendingHandlers.set(type, handler);
}

export async function enqueuePendingAction(input: {
  type: BuklodPendingActionType;
  ownerUserId: string;
  scopeKey: string;
  label: string;
  payload: Record<string, unknown>;
  status?: BuklodSyncStatus;
}): Promise<BuklodPendingAction> {
  if (!input.ownerUserId?.trim()) throw new Error('Sign in before saving an offline record.');
  return queuePendingMutation(async () => {
    const now = new Date().toISOString();
    const action: BuklodPendingAction = {
      id: createActionId(),
      type: input.type,
      ownerUserId: input.ownerUserId,
      scopeKey: input.scopeKey,
      label: input.label,
      payload: input.payload,
      status: input.status ?? 'saved_offline',
      createdAt: now,
      updatedAt: now,
      retryCount: 0,
    };

    const actions = await readPendingActions();
    if (actions.length >= MAX_PENDING_ACTIONS) {
      throw new Error('Offline queue is full; sync or review pending records before saving another.');
    }
    actions.push(action);
    await writePendingActions(actions);
    return action;
  });
}

async function updatePendingAction(
  id: string,
  ownerUserId: string,
  patch: Partial<BuklodPendingAction>,
) {
  return queuePendingMutation(async () => {
    const actions = await readPendingActions();
    const index = actions.findIndex(item => item.id === id && item.ownerUserId === ownerUserId);
    if (index < 0) return false;
    actions[index] = {
      ...actions[index],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    await writePendingActions(actions);
    return true;
  });
}

export async function removePendingAction(id: string, ownerUserId: string) {
  await queuePendingMutation(async () => {
    const actions = await readPendingActions();
    const remaining = actions.filter(item => item.id !== id || item.ownerUserId !== ownerUserId);
    if (remaining.length !== actions.length) await writePendingActions(remaining);
  });
}

/**
 * A permanently failed action remains saved for the user, but automatic
 * reconnect/periodic work must not replay or rewrite it indefinitely.
 */
export async function hasReplayablePendingActions(ownerUserId: string | null): Promise<boolean> {
  const actions = await listPendingActions(ownerUserId);
  return actions.some(action =>
    action.status !== 'synced' &&
    action.status !== 'syncing' &&
    action.retryCount < SCALE_LIMITS.offlineSyncMaxRetries &&
    pendingHandlers.has(action.type)
  );
}

export async function flushPendingActions(options: {
  ownerUserId: string;
  onlyType?: BuklodPendingActionType;
  /** Limit automatic reconnect replay without dropping later saved actions. */
  maxItems?: number;
}): Promise<{
  processed: number;
  failed: number;
}> {
  if (!options.ownerUserId) return { processed: 0, failed: 0 };
  if (flushInFlight) {
    await flushInFlight;
    return { processed: 0, failed: 0 };
  }

  let processed = 0;
  let failed = 0;
  let attempted = 0;
  const requestedLimit = Number(options?.maxItems);
  const maxItems = options?.maxItems == null || !Number.isFinite(requestedLimit)
    ? Number.POSITIVE_INFINITY
    : Math.max(1, Math.min(50, Math.floor(requestedLimit)));

  flushInFlight = (async () => {
    const actions = await listPendingActions(options.ownerUserId);

    for (const action of actions) {
      if (options?.onlyType && action.type !== options.onlyType) {
        continue;
      }

      if (
        action.status === 'synced' ||
        action.status === 'syncing'
      ) {
        continue;
      }

      if (
        action.retryCount >=
        SCALE_LIMITS.offlineSyncMaxRetries
      ) {
        // Never emit an unchanged failed action every two minutes.
        if (action.status !== 'failed_to_sync') {
          await updatePendingAction(action.id, options.ownerUserId, {
            status: 'failed_to_sync',
          });
        }
        failed += 1;
        continue;
      }

      const handler = pendingHandlers.get(action.type);
      if (!handler) {
        continue;
      }

      // A wave limit counts only actual eligible actions. Unknown or
      // failed actions must not starve newer work.
      if (attempted >= maxItems) break;
      attempted += 1;
      const started = await updatePendingAction(action.id, options.ownerUserId, {
        status: 'syncing',
      });
      if (!started) continue;

      try {
        await handler(action);
        await removePendingAction(action.id, options.ownerUserId);
        processed += 1;
      } catch (error: unknown) {
        if (error instanceof PendingActionDeferredError) {
          await updatePendingAction(action.id, options.ownerUserId, {
            status: 'waiting_to_sync',
          });
          break;
        }
        const message =
          error instanceof Error
            ? error.message
            : String(error);

        // A create has no stable server record id. If its response was lost
        // or local acknowledgement failed, blindly repeating it can create a
        // duplicate. Preserve for review instead of claiming completion.
        const ambiguousCreate = action.type === 'org_upsert_record' && !action.payload._record_id;
        const nextRetry = ambiguousCreate
          ? SCALE_LIMITS.offlineSyncMaxRetries
          : action.retryCount + 1;
        await updatePendingAction(action.id, options.ownerUserId, {
          status:
            nextRetry >= SCALE_LIMITS.offlineSyncMaxRetries
              ? 'failed_to_sync'
              : 'waiting_to_sync',
          retryCount: nextRetry,
          lastError: ambiguousCreate
            ? 'Creation not confirmed. Review server records before retrying. ' + message
            : message,
        });
        failed += 1;
      }
    }
  })();

  try {
    await flushInFlight;
  } finally {
    flushInFlight = null;
  }

  return { processed, failed };
}

export function communityFeedCacheKey(
  userId: string,
  locationScopeId: string | null,
) {
  return `community_feed:${userId}:${locationScopeId ?? 'all'}`;
}

export function scopeHomeCacheKey(scopeId: string) {
  return `scope_home:${scopeId}`;
}

export function orgMembersCacheKey(
  scopeId: string,
  action: string,
) {
  return `org_members:${scopeId}:${action}`;
}

export function orgAdminRecordsCacheKey(
  scopeId: string,
  moduleKey: string,
  ownerUserId: string,
) {
  return `org_admin_records:${ownerUserId}:${scopeId}:${moduleKey}`;
}

export function attendanceReportCacheKey(
  scopeId: string,
  dateFrom: string,
  dateTo: string,
  eventId: string = 'all',
  eventTitle: string = '',
) {
  const seriesKey = eventTitle.trim()
    ? `series:${eventTitle.trim().toLowerCase()}`
    : eventId;

  return `attendance_report:${scopeId}:${dateFrom}:${dateTo}:${seriesKey}`;
}

export function adminAttendancePlatformStatsCacheKey() {
  return 'admin_attendance_platform_stats';
}

export function adminFocusAppPlatformStatsCacheKey() {
  return 'admin_focus_app_platform_stats';
}

export function adminAttendanceScopeAdoptionCacheKey() {
  return 'admin_attendance_scope_adoption';
}

export function adminDashboardStatsCacheKey() {
  return 'admin_dashboard_stats';
}

export function adminFocusAppPaymentsCacheKey(status: string) {
  return `admin_focus_app_payments:${status}`;
}
