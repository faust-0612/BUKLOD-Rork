import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useAuth } from '@/providers/AuthProvider';
import { useNetwork } from '@/providers/NetworkProvider';

import {
  BuklodScope,
  getMyBuklodScopes,
  setBuklodActiveScope,
} from '@/lib/buklodScope';
import {
  isMzbOrganizationScope,
  resolveMzbOrganizationScopeId,
} from '@/lib/buklodMzbOrganization';
import {
  supabase,
} from '@/lib/supabase';
import { withBuklodTimeout } from '@/lib/buklodAsyncTimeout';
import AsyncStorage
  from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

const BUKLOD_FRESH_LOGIN_PUBLIC_INTENT_KEY =
  'buklod.auth.fresh_login_public.v1';

function scopeCacheKey(userId: string) {
  return `buklod:scopes:v1:${userId}`;
}

/* BUKLOD_GLOBAL_BOOT_R20 */
const SCOPE_PRIMARY_TIMEOUT_MS = 6000;
const SCOPE_LOADING_WATCHDOG_MS = 7000;



type BuklodScopeContextValue = {
  scopes: BuklodScope[];
  activeScope: BuklodScope | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  selectScope: (scopeId: string) => Promise<void>;
  featureEnabled: (featureKey: string) => boolean;
};

const BuklodScopeContext =
  createContext<BuklodScopeContextValue | null>(
    null
  );

function pickActiveScope(
  rows: BuklodScope[]
): BuklodScope | null {
  return (
    rows.find(
      (scope) =>
        scope.is_active_scope &&
        scope.scope_type !== 'LOCAL'
      /* PATCH_169G_IGNORE_LOCAL_ACTIVE_SCOPE */
    ) ??
    rows.find(
      (scope) =>
        scope.scope_type === 'PUBLIC'
    ) ??
    rows[0] ??
    null
  );
}

export function BuklodScopeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user } =
    useAuth();
  const { online } =
    useNetwork();

  const [scopes, setScopes] =
    useState<BuklodScope[]>([]);

  const [
    activeScope,
    setActiveScope,
  ] =
    useState<BuklodScope | null>(
      null
    );

  const [loading, setLoading] =
    useState(true);
  const [resolvedOwner,setResolvedOwner] = useState<string | null>(null);

  const [error, setError] =
    useState<string | null>(null);

  const scopesRef = useRef(scopes);
  const activeScopeRef = useRef(activeScope);
  const currentAccountRef = useRef(user?.id);
  const scopeOwnerRef = useRef<string | undefined>(undefined);
  const refreshGeneration = useRef(0);
  const authorizedAt = useRef(0);
  const selectionGeneration = useRef(0);
  if (currentAccountRef.current !== user?.id) {
    currentAccountRef.current = user?.id;
    scopeOwnerRef.current = undefined;
    scopesRef.current = [];
    activeScopeRef.current = null;
    refreshGeneration.current += 1;
    authorizedAt.current = 0;
    selectionGeneration.current += 1;
  }

  const refresh =
    useCallback(async () => {
      const owner = user?.id;
      const generation = ++refreshGeneration.current;
      const isCurrent = () => currentAccountRef.current === owner && refreshGeneration.current === generation;
      if (!owner) {
        scopesRef.current = [];
        activeScopeRef.current = null;
        scopeOwnerRef.current = undefined;
        setScopes([]);
        setActiveScope(null);
        setError(null);
        setResolvedOwner(null);
        setLoading(false);
        return;
      }

      if (scopeOwnerRef.current !== owner) {
        scopesRef.current = [];
        activeScopeRef.current = null;
        setScopes([]);
        setActiveScope(null);
      }
      if (scopesRef.current.length === 0) {
        setLoading(true);
      }

      let loadedFromCache = false;

      try {
        const cachedRaw =
          await AsyncStorage.getItem(
            scopeCacheKey(user.id)
          );

        if (!isCurrent()) return;
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw) as {
            scopes?: BuklodScope[];
            authorizedAt?: number;
            activeScopeId?: string | null;
          };

          const age = Date.now() - Number(cached?.authorizedAt);
          if (Array.isArray(cached?.scopes) && cached.scopes.length && age >= 0 && age < 14 * 86400000) {
            authorizedAt.current = Number(cached.authorizedAt);
            loadedFromCache = true;

            if (scopesRef.current.length === 0) {
              scopesRef.current = cached.scopes;
              scopeOwnerRef.current = owner;
              setScopes(cached.scopes);
              /*
               * BUKLOD_WEB_PUBLIC_BOOT_FAST_R1
               *
               * Web always lands in canonical PUBLIC Community on boot.
               * Prefer cached PUBLIC immediately instead of restoring a stale
               * managed workspace and then waiting for another redirect.
               */
              const cachedBootScope =
                Platform.OS === 'web'
                  ? (
                      cached.scopes.find(
                        scope =>
                          scope.scope_type ===
                          'PUBLIC'
                      ) ??
                      cached.scopes.find(
                        scope =>
                          scope.scope_id ===
                          cached.activeScopeId
                      ) ??
                      pickActiveScope(cached.scopes)
                    )
                  : (
                      cached.scopes.find(
                        scope =>
                          scope.scope_id ===
                          cached.activeScopeId
                      ) ??
                      pickActiveScope(cached.scopes)
                    );

              activeScopeRef.current = cachedBootScope;
              setActiveScope(
                cachedBootScope
              );
              setLoading(false);
            }
          }
        }
      } catch {
        // Cached scopes are optional.
      }

      /*
       * BUKLOD_OFFLINE_RUNTIME_R1:
       * Scope cache is sufficient for startup. Do not begin the managed-scope
       * network waterfall until internet reachability is positively confirmed.
       */
      if (!isCurrent()) return;
      if (!online) {
        setError(null);
        setResolvedOwner(owner);
        setLoading(false);
        return;
      }

      /*
       * R20: secondary scope enrichment must never hold a loading
       * indicator forever if a browser/network request never settles.
       */
      const loadingWatchdog = setTimeout(() => {
        if (isCurrent()) { setResolvedOwner(owner); setLoading(false); }
      }, SCOPE_LOADING_WATCHDOG_MS);

      try {
        /*
         * PERF_MAIN_BOOT_R3
         *
         * Fresh login used to pay a network waterfall:
         * scopes -> hierarchy -> memberships -> managed scope details -> MZB org.
         *
         * Start independent requests together, then fetch all required scope
         * details in one bounded query. Cached scopes still release the shell
         * immediately before this background enrichment runs.
         */
        const [
          baseRows,
          membershipResult,
          mzbOrganizationScopeId,
        ] = await Promise.all([
          withBuklodTimeout(
            getMyBuklodScopes({ expectedUserId: owner }),
            SCOPE_PRIMARY_TIMEOUT_MS,
            'BUKLOD scopes'
          ),
          withBuklodTimeout<{
            data: any;
            error: any;
          }>(
            supabase
              .from('buklod_scope_memberships')
              .select('scope_id')
              .eq('user_id', user.id)
              .eq(
                'membership_status',
                'ACTIVE'
              ),
            4000,
            'Scope memberships'
          ).catch((error: any) => ({
            data: null,
            error: {
              message:
                String(
                  error?.message ??
                    error ??
                    'membership timeout'
                ),
            },
          })),
          withBuklodTimeout(
            resolveMzbOrganizationScopeId(),
            4000,
            'MZB organization scope'
          ).catch(() => null),
        ]);

        if (!isCurrent()) return;
        let rows = baseRows;

        const activeManagedMembershipRows =
          membershipResult?.data;
        const activeManagedMembershipError =
          membershipResult?.error;

        if (
          activeManagedMembershipError
        ) {
          console.warn(
            'BUKLOD active memberships:',
            activeManagedMembershipError
          );
        }

        const activeManagedScopeIds =
          activeManagedMembershipError
            ? []
            : Array.from(
                new Set(
                  (
                    activeManagedMembershipRows ??
                    []
                  )
                    .map(
                      (row: {
                        scope_id?: string | null;
                      }) =>
                        row.scope_id
                          ? String(
                              row.scope_id
                            )
                          : ''
                    )
                    .filter(Boolean)
                )
              );

        const activeManagedScopeIdSet =
          new Set(
            activeManagedScopeIds
          );

        const baseScopeIds =
          baseRows
            .map(
              scope =>
                scope.scope_id
            )
            .filter(Boolean);

        const detailIds =
          Array.from(
            new Set([
              ...baseScopeIds,
              ...activeManagedScopeIds,
            ])
          );

        let scopeDetailRows:
          any[] = [];

        if (detailIds.length > 0) {
          const scopeDetailResult =
            await withBuklodTimeout<{
              data: any;
              error: any;
            }>(
              supabase
                .from('buklod_scopes')
                .select(
                  'id,name,scope_type,status,visibility,geo_level,parent_scope_id'
                )
                .in(
                  'id',
                  detailIds
                ),
              4000,
              'Scope details'
            ).catch((error: any) => ({
              data: null,
              error: {
                message:
                  String(
                    error?.message ??
                      error ??
                      'scope details timeout'
                  ),
              },
            }));

          if (
            scopeDetailResult?.error
          ) {
            console.warn(
              'BUKLOD scope details:',
              scopeDetailResult.error
            );

            if (
              activeManagedScopeIds.length >
              0
            ) {
              throw scopeDetailResult.error;
            }
          } else {
            scopeDetailRows =
              scopeDetailResult?.data ??
              [];
          }
        }

        const detailById =
          new Map(
            scopeDetailRows
              .map(row => [
                String(row.id),
                row,
              ] as const)
          );

        rows =
          baseRows.map(scope => {
            const detail =
              detailById.get(
                scope.scope_id
              );

            return {
              ...scope,
              parent_scope_id:
                detail?.parent_scope_id
                  ? String(
                      detail.parent_scope_id
                    )
                  : scope.parent_scope_id ??
                    null,
              membership_status:
                activeManagedScopeIdSet.has(
                  scope.scope_id
                )
                  ? 'ACTIVE'
                  : scope.membership_status,
            };
          });

        const existingScopeIds =
          new Set(
            rows.map(
              scope =>
                scope.scope_id
            )
          );

        for (
          const managed of
          scopeDetailRows
        ) {
          const scopeId =
            String(managed.id);

          if (
            !activeManagedScopeIdSet.has(
              scopeId
            ) ||
            existingScopeIds.has(
              scopeId
            ) ||
            ![
              'ORGANIZATION',
              'CLUSTER',
            ].includes(
              String(
                managed.scope_type
              )
            ) ||
            ![
              'ACTIVE',
              'RESTRICTED',
            ].includes(
              String(
                managed.status
              )
            )
          ) {
            continue;
          }

          rows.push({
            scope_id:
              scopeId,
            scope_type:
              managed
                .scope_type as
                BuklodScope[
                  'scope_type'
                ],
            name:
              String(
                managed.name ??
                  'BUKLOD'
              ),
            scope_status:
              managed.status ??
              null,
            visibility:
              managed.visibility ??
              null,
            geo_level:
              managed.geo_level ??
              null,
            parent_scope_id:
              managed
                .parent_scope_id
                ? String(
                    managed
                      .parent_scope_id
                  )
                : null,
            membership_status:
              'ACTIVE',
            role_keys: [],
            is_admin: false,
            is_active_scope:
              false,
            feature_keys: [],
          } as BuklodScope);

          existingScopeIds.add(
            scopeId
          );
        }

        /*
         * PATCH_171K_R3_FRESH_AUTH_PUBLIC_SCOPE
         *
         * A real login action sets this intent BEFORE Supabase emits
         * SIGNED_IN. Therefore the first scope refresh after login
         * ignores any stale persisted Cluster/Organization active scope
         * and immediately presents PUBLIC locally.
         *
         * App reopen has no fresh-login intent, so its existing root
         * route remains global/personal Connect.
         */
        const freshLoginPublicIntent =
          await AsyncStorage.getItem(
            BUKLOD_FRESH_LOGIN_PUBLIC_INTENT_KEY
          );

        if (!isCurrent()) return;
        const freshPublicScope =
          freshLoginPublicIntent ===
            '1'
            ? (
                rows.find(
                  scope =>
                    scope.scope_type ===
                    'PUBLIC'
                ) ??
                null
              )
            : null;

        rows = rows.map(scope => ({
          ...scope,
          is_mzb_organization: isMzbOrganizationScope(
            {
              scope_id: scope.scope_id,
              scope_type: scope.scope_type,
            },
            mzbOrganizationScopeId
          ),
        }));

        /* R3: publish fetched scopes to the synchronous ref before any immediate selectScope call. */
        scopeOwnerRef.current = owner;
        scopesRef.current = rows;
        setScopes(rows);

        const currentId =
          activeScopeRef.current?.scope_id ??
          null;
        const keptScope =
          currentId
            ? rows.find(
                scope =>
                  scope.scope_id ===
                  currentId
              ) ??
              null
            : null;

        const webBootPublicScope =
          Platform.OS === 'web' &&
          !activeScopeRef.current
            ? (
                rows.find(
                  scope =>
                    scope.scope_type ===
                    'PUBLIC'
                ) ??
                null
              )
            : null;

        const nextActive =
          freshPublicScope ??
          webBootPublicScope ??
          keptScope ??
          pickActiveScope(rows);

        activeScopeRef.current = nextActive;
        setActiveScope(
          nextActive
        );

        if (freshPublicScope) {
          await AsyncStorage.removeItem(
            BUKLOD_FRESH_LOGIN_PUBLIC_INTENT_KEY
          );

          /*
           * Persist Public without blocking Home navigation.
           */
          void setBuklodActiveScope(
            freshPublicScope.scope_id
          ).catch(error => {
            console.warn(
              'BUKLOD fresh-login Public scope persistence:',
              error
            );
          });
        }
        else {
          if (
            freshLoginPublicIntent ===
            '1'
          ) {
            await AsyncStorage.removeItem(
              BUKLOD_FRESH_LOGIN_PUBLIC_INTENT_KEY
            );
          }
        }
        if (!isCurrent()) return;
        setError(null);

        authorizedAt.current = Date.now();
        void AsyncStorage.setItem(
          scopeCacheKey(user.id),
          JSON.stringify({
            authorizedAt: authorizedAt.current,
            scopes: rows,
            activeScopeId:
              nextActive?.scope_id ??
              null,
          }),
        ).catch(() => undefined);
      } catch (nextError: any) {
        if (!isCurrent()) return;
        console.warn(
          'BUKLOD scope load:',
          nextError
        );

        if (
          scopesRef.current.length === 0 &&
          !activeScopeRef.current &&
          !loadedFromCache
        ) {
          setScopes([]);
          setActiveScope(null);
          setError(
            String(
              nextError?.message ??
              nextError
            )
          );
        } else {
          setError(null);
        }
      } finally {
        clearTimeout(loadingWatchdog);
        if (isCurrent()) { setResolvedOwner(owner); setLoading(false); }
      }
    }, [user?.id, online]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const selectScope =
    useCallback(
      async (scopeId: string) => {
        const owner = user?.id;
        const generation = ++selectionGeneration.current;
        const assertCurrent = () => {
          if (!owner || currentAccountRef.current !== owner || selectionGeneration.current !== generation) {
            throw new Error('Workspace selection changed. Please reopen the workspace.');
          }
        };
        assertCurrent();
        let target = scopeOwnerRef.current === owner
          ? scopesRef.current.find(scope => scope.scope_id === scopeId)
          : undefined;

        // A directory/join/invite may have fresher membership than the boot snapshot.
        // Only the authenticated server scope list can restore a missing scope.
        if (!target) {
          if (!online) {
            throw new Error('Connect to the internet to refresh workspace access.');
          }
          const freshRows = await withBuklodTimeout(
            getMyBuklodScopes({ fresh: true, expectedUserId: owner }),
            SCOPE_PRIMARY_TIMEOUT_MS,
            'Workspace access'
          );
          assertCurrent();
          target = freshRows.find(scope => scope.scope_id === scopeId);
          if (!target) {
            throw new Error('Scope is not available to this account.');
          }
          if (target.scope_type === 'CLUSTER' &&
              (target.membership_status !== 'ACTIVE' ||
               !['ACTIVE', 'RESTRICTED'].includes(String(target.scope_status)))) {
            throw new Error('Your Cluster membership or workspace is not active.');
          }
          if (target.scope_type !== 'SYSTEM' && target.scope_type !== 'LOCAL') {
            // Cancel any older boot refresh that could replace this fresh selection.
            refreshGeneration.current += 1;
    authorizedAt.current = 0;
            const previous = scopeOwnerRef.current === owner ? scopesRef.current : [];
            const previousById = new Map(previous.map(scope => [scope.scope_id, scope]));
            const rows = freshRows.map(scope => ({
              ...scope,
              parent_scope_id: scope.parent_scope_id ?? previousById.get(scope.scope_id)?.parent_scope_id ?? null,
              is_mzb_organization: previousById.get(scope.scope_id)?.is_mzb_organization,
            }));
            target = rows.find(scope => scope.scope_id === scopeId)!;
            scopeOwnerRef.current = owner;
            scopesRef.current = rows;
            setScopes(rows);
            setError(null);
            setLoading(false);
          }
        }

        if (
          target.scope_type ===
            'SYSTEM'
        ) {
          throw new Error(
            'SYSTEM is not a community scope.'
          );
        }

        /* PATCH_169G_BLOCK_LOCAL_SELECT
         * LOCAL is geography metadata/filtering only.
         * It must never become a separate app dashboard.
         */
        if (
          target.scope_type ===
            'LOCAL'
        ) {
          throw new Error(
            'Location is a Public Community feed filter, not a dashboard.'
          );
        }

        assertCurrent();
        if (target.scope_type === 'CLUSTER' &&
            (target.membership_status !== 'ACTIVE' ||
             !['ACTIVE', 'RESTRICTED'].includes(String(target.scope_status)))) {
          throw new Error('Your Cluster membership or workspace is not active.');
        }
        const selected = { ...target, is_active_scope: true };
        activeScopeRef.current = selected;
        setActiveScope(selected);
        scopesRef.current = scopesRef.current.map(scope => ({
          ...scope,
          is_active_scope: scope.scope_id === scopeId,
        }));
        setScopes(scopesRef.current);

        if (user?.id) {
          void AsyncStorage.setItem(
            scopeCacheKey(user.id),
            JSON.stringify({
              authorizedAt: authorizedAt.current,
              scopes: scopesRef.current.map(scope => ({
                ...scope,
                is_active_scope:
                  scope.scope_id ===
                  scopeId,
              })),
              activeScopeId: scopeId,
            }),
          ).catch(() => undefined);
        }

        /*
         * PERF: update local scope immediately for navigation;
         * persist active scope without blocking UI transitions.
         */
        if (online) {
          void setBuklodActiveScope(
            scopeId
          ).catch((error) => {
            console.warn(
              'BUKLOD scope persistence:',
              error
            );
          });
        }
      },
      [user?.id, online]
    );

  // Never expose the previous owner's render state while the new account's
  // asynchronous scope refresh is still loading.
  const scopeOwnerMatches = Boolean(user?.id && scopeOwnerRef.current === user.id);
  const featureEnabled =
    useCallback(
      (featureKey: string) =>
        Boolean(
          scopeOwnerMatches && activeScope
            ?.feature_keys
            ?.includes(
              featureKey
            )
        ),
      [activeScope, scopeOwnerMatches]
    );

  const value =
    useMemo<BuklodScopeContextValue>(
      () => ({
        scopes: scopeOwnerMatches ? scopes : [],
        activeScope: scopeOwnerMatches ? activeScope : null,
        loading: Boolean(user?.id) && (loading || (!scopeOwnerMatches && resolvedOwner !== user?.id)),
        error: scopeOwnerMatches || resolvedOwner === user?.id ? error : null,
        refresh,
        selectScope,
        featureEnabled,
      }),
      [
        scopes,
        activeScope,
        loading,
        error,
        refresh,
        selectScope,
        featureEnabled,
        scopeOwnerMatches,
        resolvedOwner,
        user?.id,
      ]
    );

  return (
    <BuklodScopeContext.Provider
      value={value}
    >
      {children}
    </BuklodScopeContext.Provider>
  );
}

export function useBuklodScope() {
  const value =
    useContext(
      BuklodScopeContext
    );

  if (!value) {
    throw new Error(
      'useBuklodScope must be used inside BuklodScopeProvider'
    );
  }

  return value;
}
