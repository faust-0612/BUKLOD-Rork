import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Redirect } from 'expo-router';
import { isGenesisPreviewBuild } from '@/features/season2/genesis/genesisContract';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import {
  useBuklodScope,
} from '@/providers/BuklodScopeProvider';
import { useCompliance } from '@/providers/ComplianceProvider';
import { colors } from '@/lib/theme';
import { useRuntimeConfig } from '@/providers/RuntimeConfigProvider';

export default function Index() {
  const { session, loading, profile, membershipState } = useAuth();
  const { loading: complianceLoading, requiresAcceptance } = useCompliance();
  const { loading: runtimeLoading, config } = useRuntimeConfig();

  /*
   * BUKLOD_PUBLIC_BOOT_R21
   *
   * A fresh app/web boot with an existing session is PERSONAL/GLOBAL.
   * Never restore a stale Organization/Cluster/Mission Worker workspace as
   * the automatic landing context. Reset to PUBLIC first, then open Community Wall.
   * Managed workspaces remain available only when the user explicitly opens
   * them again from the scope/workspace controls.
   */
  const {
    activeScope,
    scopes,
    selectScope,
    loading: scopeLoading,
  } = useBuklodScope();

  const accountId = session?.user?.id ?? null;
  const [readyAccountId, setReadyAccountId] = useState<string | null>(null);
  const bootReady = accountId !== null && readyAccountId === accountId;
  const setBootReady = useCallback((ready: boolean) => {
    setReadyAccountId(ready ? accountId : null);
  }, [accountId]);
  const publicResetInFlight = useRef<{ accountId: string } | null>(null);

  /*
   * BUKLOD_BOOT_READY_WATCHDOG_R1
   *
   * Public-scope reset is best-effort. Never leave the index spinner
   * waiting forever if activeScope never flips to PUBLIC (failed
   * selectScope, scope refresh race, or in-flight guard skip).
   */
  useEffect(() => {
    if (bootReady || !accountId) {
      return;
    }

    const watchdog = setTimeout(() => {
      console.warn(
        'BUKLOD boot: releasing index spinner after Public reset watchdog.'
      );
      if (publicResetInFlight.current?.accountId === accountId) publicResetInFlight.current = null;
      setBootReady(true);
    }, 4000);

    return () => clearTimeout(watchdog);
  }, [accountId, bootReady, setBootReady]);

  useEffect(() => {
    if (
      !accountId ||
      (loading && !profile)
    ) {
      publicResetInFlight.current = null;
      setBootReady(false);
      return;
    }

    if (
      activeScope?.scope_type ===
      'PUBLIC'
    ) {
      publicResetInFlight.current = null;
      setBootReady(true);
      return;
    }

    const publicScope =
      scopes.find(
        scope =>
          scope.scope_type ===
          'PUBLIC'
      );

    if (publicScope) {
      if (publicResetInFlight.current?.accountId !== accountId) {
        const reset = { accountId };
        publicResetInFlight.current = reset;

        /*
         * PERF_STARTUP_R1: selectScope updates local activeScope
         * immediately; do not hold the index spinner for persistence.
         * A failed persist or refresh race must not trap bootReady.
         */
        void selectScope(
          publicScope.scope_id
        )
          .catch(error => {
            console.warn(
              'BUKLOD boot Public scope reset:',
              error
            );
          })
          .finally(() => {
            if (publicResetInFlight.current === reset) publicResetInFlight.current = null;
          });
      }

      // Genesis must observe the local PUBLIC selection before leaving index.
      if (!isGenesisPreviewBuild()) setBootReady(true);
      return;
    }

    if (!scopeLoading) {
      /*
       * Defensive fallback for accounts where PUBLIC scope could not be
       * loaded. Do not hold the whole app forever.
       */
      setBootReady(true);
    }
  }, [
    accountId,
    setBootReady,
    loading,
    profile,
    scopeLoading,
    activeScope?.scope_id,
    activeScope?.scope_type,
    scopes,
    selectScope,
  ]);

  if (loading && !session) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white }}>
        <ActivityIndicator color={colors.green} />
      </View>
    );
  }

  if (!session) return <Redirect href="/(auth)/login" />;
  if (config?.maintenance_mode) return <Redirect href="/system/maintenance" />;
  if (config?.update_required) return <Redirect href="/system/update-required" />;
  if (config?.pilot_access_required && !config?.pilot_access_granted) return <Redirect href="/system/pilot-access" />;
  if (requiresAcceptance) return <Redirect href="/privacy/consent" />;

  /*
   * BUKLOD_LEGACY_VERIFICATION_REMOVAL_R22
   * Account/admin verification is no longer an application-wide gate.
   * A valid signed-in BUKLOD account enters the normal app immediately.
   * Organization/Cluster membership and feature-specific permissions remain
   * enforced only where those features actually require them.
   */

  if (isGenesisPreviewBuild() && !profile && !loading && membershipState !== 'loading') {
    return <Redirect href="/onboarding" />;
  }

  if (!bootReady || (isGenesisPreviewBuild() && (
    (!profile && (loading || membershipState === 'loading')) ||
    complianceLoading || (runtimeLoading && !config)
  ))) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor:
            colors.white,
        }}
      >
        <ActivityIndicator
          color={colors.green}
        />
      </View>
    );
  }

  if (isGenesisPreviewBuild()) return <Redirect href="/(tabs)/hub" />;
  return <Redirect href="/(tabs)/buklod" />;
}
