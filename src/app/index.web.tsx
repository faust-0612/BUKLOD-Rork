import { useCallback, useEffect, useRef, useState } from 'react';
import { Redirect } from 'expo-router';
import { isGenesisPreviewBuild } from '@/features/season2/genesis/genesisContract';
import { ActivityIndicator, View } from 'react-native';

import { colors } from '@/lib/theme';
import { useAuth } from '@/providers/AuthProvider';
import { useBuklodScope } from '@/providers/BuklodScopeProvider';
import { useCompliance } from '@/providers/ComplianceProvider';
import { useRuntimeConfig } from '@/providers/RuntimeConfigProvider';

/* BUKLOD_CITY_WEB_HOME_R1
 * Web only: preserve every existing boot/security/compliance gate, reset fresh
 * sessions to PUBLIC, then enter /city. Native index.tsx remains unchanged and
 * continues to enter Community Wall.
 */
export default function IndexWeb() {
  const { session, loading, profile } = useAuth();
  const { loading: complianceLoading, requiresAcceptance } = useCompliance();
  const { loading: runtimeLoading, config } = useRuntimeConfig();
  const { activeScope, scopes, selectScope, loading: scopeLoading } = useBuklodScope();
  const accountId = session?.user?.id ?? null;
  const [readyAccountId, setReadyAccountId] = useState<string | null>(null);
  const bootReady = accountId !== null && readyAccountId === accountId;
  const setBootReady = useCallback((ready: boolean) => {
    setReadyAccountId(ready ? accountId : null);
  }, [accountId]);
  const publicResetInFlight = useRef<{ accountId: string } | null>(null);

  /*
   * BUKLOD_BOOT_READY_WATCHDOG_R1
   * Mirror native index: never trap /city behind Public reset forever.
   */
  useEffect(() => {
    if (bootReady || !accountId) {
      return;
    }

    const watchdog = setTimeout(() => {
      console.warn(
        'BUKLOD City web boot: releasing index spinner after Public reset watchdog.'
      );
      if (publicResetInFlight.current?.accountId === accountId) publicResetInFlight.current = null;
      setBootReady(true);
    }, 4000);

    return () => clearTimeout(watchdog);
  }, [accountId, bootReady, setBootReady]);

  useEffect(() => {
    if (!accountId || (loading && !profile)) {
      publicResetInFlight.current = null;
      setBootReady(false);
      return;
    }

    if (activeScope?.scope_type === 'PUBLIC') {
      publicResetInFlight.current = null;
      setBootReady(true);
      return;
    }

    const publicScope = scopes.find(scope => scope.scope_type === 'PUBLIC');
    if (publicScope) {
      if (publicResetInFlight.current?.accountId !== accountId) {
        const reset = { accountId };
        publicResetInFlight.current = reset;
        /*
         * PERF_STARTUP_R1: selectScope updates local activeScope immediately.
         * Do not hold the City entry spinner for persistence.
         */
        void selectScope(publicScope.scope_id)
          .catch(error => console.warn('BUKLOD City web boot Public scope reset:', error))
          .finally(() => {
            if (publicResetInFlight.current === reset) publicResetInFlight.current = null;
          });
      }
      if (!isGenesisPreviewBuild()) setBootReady(true);
      return;
    }

    if (!scopeLoading) setBootReady(true);
  }, [accountId, setBootReady, loading, profile, scopeLoading, activeScope?.scope_id, activeScope?.scope_type, scopes, selectScope]);

  if ((loading && !session) || (complianceLoading && !session) || (runtimeLoading && !config)) {
    return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white }}><ActivityIndicator color={colors.green} /></View>;
  }

  if (!session) return <Redirect href="/(auth)/login" />;
  if (config?.maintenance_mode) return <Redirect href="/system/maintenance" />;
  // Native version cutoffs do not block the latest public web deployment.
  if (config?.pilot_access_required && !config?.pilot_access_granted) return <Redirect href="/system/pilot-access" />;
  if (requiresAcceptance) return <Redirect href="/privacy/consent" />;

  if (!bootReady || (isGenesisPreviewBuild() && (complianceLoading || (runtimeLoading && !config)))) {
    return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white }}><ActivityIndicator color={colors.green} /></View>;
  }

  return <Redirect href="/city" />;
}
