import { AppState } from 'react-native';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import { accessRevoked, getOfflineCache, offlineReadOnce, removeOfflineCache, setOfflineCache } from '@/lib/offlineCache';
import { useAuth } from '@/providers/AuthProvider';
import { useNetwork } from '@/providers/NetworkProvider';

type Options<T> = {
  cacheKey: string;
  enabled?: boolean;
  fetcher: () => Promise<T>;
  merge?: (cached: T, fresh: T) => T;
  refreshIntervalMs?: number;
};

export function useBuklodOfflineCache<T>({
  cacheKey,
  enabled = true,
  fetcher,
  merge,
  refreshIntervalMs,
}: Options<T>) {
  const { online } = useNetwork();

  const owner = useAuth().user?.id;
  const identity = enabled && owner && cacheKey ? JSON.stringify([owner, cacheKey]) : '';
  const [result, setResult] = useState<{ identity: string; data: T | null; cached: boolean }>();
  const [refreshing, setRefreshing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sequence = useRef(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const mergeRef = useRef(merge);
  mergeRef.current = merge;

  const load = useCallback(async (manual: boolean) => {
    const id = ++sequence.current;
    const key = 'screen:' + cacheKey;
    const current = () => sequence.current === id;
    setError(null);
    setRefreshing(manual);
    setSyncing(false);
    if (!identity || !owner) return;
    const cached = await getOfflineCache<T>(key, { userId: owner });
    if (!current()) return;
    if (cached) setResult({ identity, data: cached.data, cached: true });
    if (!online || (!manual && cached && Date.now() - cached.storedAt < 60_000)) {
      if (!cached) {
        setError('Offline — no saved data yet.');
        setResult({ identity, data: null, cached: false });
      }
      setRefreshing(false);
      return;
    }
    setSyncing(true);
    try {
      const fresh = await offlineReadOnce(owner, key, fetcherRef.current);
      if (!current()) return;
      const next = cached && mergeRef.current ? mergeRef.current(cached.data, fresh) : fresh;
      setResult({ identity, data: next, cached: false });
      await setOfflineCache(key, next, { userId: owner, ttlMs: 30 * 60_000 }).catch(() => undefined);
    } catch (err) {
      if (!current()) return;
      const denied = accessRevoked(err);
      if (denied) void removeOfflineCache(key, owner).catch(() => undefined);
      if (!cached || denied) setResult({ identity, data: null, cached: false });
      if (manual || !cached || denied) setError(err instanceof Error ? err.message : 'Could not refresh.');
    } finally {
      if (current()) { setRefreshing(false); setSyncing(false); }
    }
  }, [cacheKey, identity, online, owner]);

  const refresh = useCallback(async () => {
    if (identity && online) await load(true);
  }, [identity, online, load]);
  const hydrate = useCallback(() => load(false), [load]);
  useEffect(() => {
    void hydrate();
    return () => { sequence.current++; };
  }, [hydrate]);
  const visible = identity && result?.identity === identity ? result : null;
  const data = visible?.data ?? null;
  const fromCache = !!visible?.cached;
  const loading = !!identity && !visible;

  useEffect(() => {
    if (!enabled || !online || !refreshIntervalMs) {
      return;
    }

    let foreground = AppState.currentState == null || AppState.currentState === 'active';
    let skipped = false;
    let inFlight = false;
    const refreshPoll = async () => {
      if (inFlight) return;
      inFlight = true;
      try { await refresh(); } finally { inFlight = false; }
    };
    const timer = setInterval(() => {
      if (!foreground) { skipped = true; return; }
      void refreshPoll();
    }, refreshIntervalMs);
    const stateSubscription = AppState.addEventListener('change', state => {
      foreground = state === 'active';
      if (foreground && skipped) { skipped = false; void refreshPoll(); }
    });
    return () => { clearInterval(timer); stateSubscription.remove(); };
  }, [enabled, online, refresh, refreshIntervalMs]);

  return {
    data,
    loading,
    refreshing,
    syncing,
    error,
    fromCache,
    online,
    refresh,
    hydrate,
  };
}
