import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  PendingActionDeferredError,
  flushPendingActions,
  hasReplayablePendingActions,
  listPendingActions,
  registerPendingActionHandler,
  subscribePendingActions,
  type BuklodPendingAction,
} from '@/lib/buklodOfflineSync';
import { hydrateCommunityMediaUrlCache } from '@/lib/buklodMediaUrl';
import { supabase } from '@/lib/supabase';
import { useNetwork } from '@/providers/NetworkProvider';
import { useAuth } from '@/providers/AuthProvider';

type OfflineSyncValue = {
  online: boolean;
  syncing: boolean;
  pendingCount: number;
  pendingActions: BuklodPendingAction[];
  flushNow: (options?: { maxItems?: number }) => Promise<void>;
};

const BuklodOfflineSyncContext =
  createContext<OfflineSyncValue>({
    online: false,
    syncing: false,
    pendingCount: 0,
    pendingActions: [],
    flushNow: async () => {},
  });

async function requireOriginalAccount(action: BuklodPendingAction) {
  // Supabase's server validation is still authoritative. Never send an
  // organization draft using the credentials of a different account.
  try {
    const { data, error } = await supabase.auth.getUser();
    if (!error && action.ownerUserId && data.user?.id === action.ownerUserId) return;
  } catch { /* An unavailable identity must not start a mutation. */ }
  throw new PendingActionDeferredError();
}

function registerDefaultPendingHandlers() {
  registerPendingActionHandler(
    'org_upsert_record',
    async (action) => {
      await requireOriginalAccount(action);
      const payload = action.payload;
      const { error } = await (supabase as any).rpc(
        'buklod_org_upsert_record_v1',
        {
          _scope_id: payload._scope_id,
          _module_key: payload._module_key,
          _record_id: payload._record_id ?? null,
          _title: payload._title,
          _body: payload._body ?? null,
          _status: payload._status,
          _is_pinned: payload._is_pinned,
          _starts_at: payload._starts_at ?? null,
          _ends_at: payload._ends_at ?? null,
          _payload: payload._payload ?? {},
        },
      );

      if (error) {
        throw error;
      }
    },
  );

  registerPendingActionHandler(
    'org_delete_record',
    async (action) => {
      await requireOriginalAccount(action);
      const payload = action.payload;
      const { error } = await (supabase as any).rpc(
        'buklod_org_delete_record_v1',
        {
          _scope_id: payload._scope_id,
          _record_id: payload._record_id,
        },
      );

      if (error) {
        throw error;
      }
    },
  );
}

let handlersRegistered = false;

export function BuklodOfflineSyncProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { online } = useNetwork();
  const { user } = useAuth();
  const ownerUserId = user?.id ?? null;
  const activeOwner = useRef(ownerUserId);
  activeOwner.current = ownerUserId;

  const [snapshot, setSnapshot] = useState<{
    ownerUserId: string | null;
    actions: BuklodPendingAction[];
  }>({ ownerUserId: null, actions: [] });
  const pendingActions = useMemo(() =>
    snapshot.ownerUserId === ownerUserId ? snapshot.actions : [],
  [snapshot, ownerUserId]);
  const pendingCount = pendingActions.filter(item => item.status !== 'synced').length;
  const [syncing, setSyncing] = useState(false);

  const reloadPending = useCallback(async () => {
    const actions = await listPendingActions(ownerUserId);
    if (activeOwner.current !== ownerUserId) return;
    setSnapshot({ ownerUserId, actions });
  }, [ownerUserId]);

  const flushNow = useCallback(async (options?: { maxItems?: number }) => {
    if (!online || !ownerUserId ||
        !(await hasReplayablePendingActions(ownerUserId)) ||
        activeOwner.current !== ownerUserId) {
      return;
    }

    setSyncing(true);
    try {
      await flushPendingActions({ ownerUserId, maxItems: options?.maxItems });
      await reloadPending();
    } finally {
      setSyncing(false);
    }
  }, [online, reloadPending, ownerUserId]);

  useEffect(() => {
    if (!handlersRegistered) {
      registerDefaultPendingHandlers();
      handlersRegistered = true;
    }

    void hydrateCommunityMediaUrlCache();
  }, []);

  useEffect(() => {
    // A temporary local-storage failure must not erase the known snapshot.
    void reloadPending().catch(() => undefined);
    return subscribePendingActions(() => {
      void reloadPending().catch(() => undefined);
    });
  }, [reloadPending]);

  const value = useMemo(
    () => ({
      online,
      syncing,
      pendingCount,
      pendingActions,
      flushNow,
    }),
    [online, syncing, pendingCount, pendingActions, flushNow],
  );

  return (
    <BuklodOfflineSyncContext.Provider value={value}>
      {children}
    </BuklodOfflineSyncContext.Provider>
  );
}

export function useBuklodOfflineSync() {
  return useContext(BuklodOfflineSyncContext);
}

