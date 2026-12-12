import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';

import { useBuklodScope } from '@/providers/BuklodScopeProvider';
import {
  getCachedMzbCanonicalScopeId,
  resolveScopeContextSync,
  syncScopeSelection,
  type ScopeResolution,
} from '@/lib/buklodScopeRoute';
import {
  resolveMzbOrganizationScopeId,
} from '@/lib/buklodMzbOrganization';

type UseResolvedScopeOptions = {
  routeScopeId?: string | null;
  mzbOnly?: boolean;
  requireMembership?: boolean;
  syncActiveScope?: boolean;
};

export function useResolvedScope(
  options: UseResolvedScopeOptions = {}
): ScopeResolution & {
  refresh: () => Promise<void>;
} {
  const {
    routeScopeId = null,
    mzbOnly = false,
    requireMembership = true,
    syncActiveScope = true,
  } = options;

  const {
    scopes,
    activeScope,
    loading,
    error,
    selectScope,
    resolveScope,
    refresh,
  } = useBuklodScope();

  const [
    mzbCanonicalScopeId,
    setMzbCanonicalScopeId,
  ] = useState<string | null>(
    getCachedMzbCanonicalScopeId()
  );

  useEffect(() => {
    if (!mzbOnly) {
      return;
    }

    let active = true;

    void resolveMzbOrganizationScopeId()
      .then((scopeId) => {
        if (active) {
          setMzbCanonicalScopeId(scopeId);
        }
      })
      .catch(() => {
        if (active) {
          setMzbCanonicalScopeId(null);
        }
      });

    return () => {
      active = false;
    };
  }, [mzbOnly, scopes.length]);

  const resolution = useMemo(
    () =>
      resolveScopeContextSync({
        routeScopeId,
        activeScope,
        scopes,
        scopesLoading: loading,
        scopesError: error,
        mzbOnly,
        requireMembership,
        mzbCanonicalScopeId,
      }),
    [
      routeScopeId,
      activeScope,
      scopes,
      loading,
      error,
      mzbOnly,
      requireMembership,
      mzbCanonicalScopeId,
    ]
  );

  const [recoveryState, setRecoveryState] = useState<{ id: string; state: 'checking' | 'done' | 'error'; message?: string } | null>(null);
  const missingId = routeScopeId && resolution.access === 'not_found' ? routeScopeId : null;
  useEffect(() => {
    if (!missingId) return;
    let active = true;
    setRecoveryState({ id: missingId, state: 'checking' });
    void resolveScope(missingId).then(() => {
      if (active) setRecoveryState({ id: missingId, state: 'done' });
    }).catch((error: unknown) => {
      if (active) setRecoveryState({ id: missingId, state: 'error', message: error instanceof Error ? error.message : 'Could not verify workspace access.' });
    });
    return () => { active = false; };
  }, [missingId, resolveScope]);

  useLayoutEffect(() => {
    if (
      !syncActiveScope ||
      resolution.access !== 'authorized' ||
      !resolution.scope
    ) {
      return;
    }

    void syncScopeSelection(
      selectScope,
      resolution.scope.scope_id,
      activeScope?.scope_id
    );
  }, [
    syncActiveScope,
    resolution.access,
    resolution.scope?.scope_id,
    activeScope?.scope_id,
    selectScope,
  ]);

  const retry = useCallback(async () => {
    if (missingId) {
      setRecoveryState({ id: missingId, state: 'checking' });
      try {
        await resolveScope(missingId);
        setRecoveryState({ id: missingId, state: 'done' });
      } catch (error) {
        setRecoveryState({ id: missingId, state: 'error', message: error instanceof Error ? error.message : 'Could not verify workspace access.' });
      }
    } else await refresh();
  }, [missingId, resolveScope, refresh]);
  if (missingId && (recoveryState?.id !== missingId || recoveryState.state === 'checking')) {
    return { ...resolution, access: 'loading', message: undefined, refresh: retry };
  }
  if (missingId && recoveryState?.id === missingId && recoveryState.state === 'error') {
    return { ...resolution, access: 'error', message: recoveryState.message, refresh: retry };
  }
  return { ...resolution, refresh: retry };
}
