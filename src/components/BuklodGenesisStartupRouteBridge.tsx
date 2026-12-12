import { useEffect } from 'react';
import { usePathname } from 'expo-router';
import { Platform } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import { useBuklodScope } from '@/providers/BuklodScopeProvider';
import { useCompliance } from '@/providers/ComplianceProvider';
import { useRuntimeConfig } from '@/providers/RuntimeConfigProvider';
import { isGenesisPreviewBuild } from '@/features/season2/genesis/genesisContract';
import { markBuklodStartupRouteReady } from '@/lib/buklodStartupChrome';

/** Visual handoff only; never redirects or bypasses an access guard. */
export default function BuklodGenesisStartupRouteBridge() {
  const path = usePathname();
  const { session, loading, profile, membershipState } = useAuth();
  const { activeScope, loading: scopeLoading } = useBuklodScope();
  const { loading: complianceLoading, requiresAcceptance } = useCompliance();
  const { loading: runtimeLoading, config } = useRuntimeConfig();
  const authenticated = Boolean(session);
  const policyRoute = config?.maintenance_mode ? '/system/maintenance'
    : Platform.OS !== 'web' && config?.update_required ? '/system/update-required'
    : config?.pilot_access_required && !config?.pilot_access_granted ? '/system/pilot-access'
    : requiresAcceptance ? '/privacy/consent' : null;
  const waiting = !path || path === '/' || path === '/index' ||
    (authenticated && (path === '/login' || path === '/(auth)/login')) ||
    (!authenticated && loading) ||
    (authenticated && !policyRoute && (
      (!profile && (loading || membershipState === 'loading')) ||
      complianceLoading || (runtimeLoading && !config) ||
      (scopeLoading && !activeScope)
    )) ||
    (authenticated && Boolean(policyRoute) && path !== policyRoute &&
      !(Platform.OS !== 'web' && config?.update_required));
  useEffect(() => {
    if (!isGenesisPreviewBuild() || waiting) return;
    // Let committed navigation and synchronous guards finish their next paint.
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(markBuklodStartupRouteReady);
    });
    return () => { cancelAnimationFrame(first); if (second) cancelAnimationFrame(second); };
  }, [path, waiting]);
  return null;
}
