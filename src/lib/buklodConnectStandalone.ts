/**
 * Connect's native build target. Neither navigation nor a user preference may
 * enable standalone mode in the normal BUKLOD binary.
 */
export const isBuklodConnectStandalone =
  process.env.EXPO_PUBLIC_BUKLOD_APP_TARGET === 'connect';

export const BUKLOD_CONNECT_ROUTE = '/connect' as const;
export const BUKLOD_PTT_ROUTE = '/personal-home/ptt' as const;

// Explicit allowlist shared by the inbox, badge, bulk read and foreground push.
// Unknown and Main-only kinds must never appear in standalone Connect.
export const CONNECT_ALERT_KINDS = [
  'direct_message', 'connect_message', 'scope_message', 'community_message',
  'cluster_message', 'ptt_message', 'ptt_priority', 'ptt_sos',
  'missed_call', 'call_missed', 'direct_call_missed', 'scope_call_missed',
  'incoming_call', 'direct_call', 'scope_call', 'connect_call',
  'cluster_join_request', 'cluster_invite', 'cluster_join_result', 'cluster_home',
] as const;

export function isConnectStandaloneAlertKind(kind: unknown): boolean {
  return typeof kind === 'string' &&
    (CONNECT_ALERT_KINDS as readonly string[]).includes(kind.trim().toLowerCase());
}

export function isConnectStandaloneTransportKind(kind: unknown): boolean {
  return isConnectStandaloneAlertKind(kind) ||
    kind === 'ptt_incoming' || kind === 'ptt_duty' || kind === 'community_emergency';
}


export function isBuklodConnectAllowedPath(pathname: string): boolean {
  const path = String(pathname || '/');
  return path === '/' || path === '/admin/content-reports' ||
    /^\/connect(\/|$)/.test(path) ||
    /^\/personal-home\/ptt\/?$/.test(path) ||
    /^\/clusters\/?$/.test(path) ||
    /^\/clusters\/(?:create|scope-manage|settings|members-requests|members|join-requests|invitations|admins|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i.test(path) ||
    /^\/(office|post)\/[A-Za-z0-9-]+\/?$/.test(path) ||
    /^\/(login|register|forgot-password|onboarding|privacy|account|system|help|support|notifications|moderation|delete-account|settings)(\/|$)/.test(path) ||
    /^\/\(auth\)(\/|$)/.test(path);
}

export function isBuklodConnectPublicPath(pathname: string): boolean {
  const path = String(pathname || '/');
  return /^\/(login|register|forgot-password|privacy|help|support|delete-account)(\/|$)/.test(path)
    || /^\/\(auth\)(\/|$)/.test(path);
}

/** Independent binaries must never inherit Main's minimum APK version. */
export function shouldRequireBuklodNativeUpdate(config: {
  update_required?: boolean | null;
  features?: Record<string, boolean> | null;
} | null | undefined): boolean {
  if (!config) return false;
  return isBuklodConnectStandalone
    ? config.features?.connect_standalone_update_required === true
    : config.update_required === true;
}

/** Only route to the dedicated client surfaces; Main-only alerts stay in Alerts. */
export function connectStandaloneNotificationPath(path: string | null | undefined): string | null {
  if (!path) return null;
  if (!isBuklodConnectStandalone) return path;
  const pathname = path.split('?')[0];
  if (pathname === '/messages' || pathname === '/(tabs)/messages') return '/connect';
  // Approved cluster membership notices use the standalone details screen,
  // not Main's general-purpose scope workspace.
  if (pathname === '/scope') {
    const query = new URLSearchParams(path.split('?')[1] ?? '');
    const id = query.get('scopeId');
    if (id && /^[0-9a-f-]{36}$/i.test(id)) {
      if (query.get('section') === 'home') return '/clusters/' + encodeURIComponent(id);
      if (query.get('section') === 'connect') return '/connect/community/' + encodeURIComponent(id);
    }
  }
  return isBuklodConnectAllowedPath(pathname) ? path : null;
}
