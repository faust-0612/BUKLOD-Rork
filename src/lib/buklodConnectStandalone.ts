/**
 * Connect's native build target. Neither navigation nor a user preference may
 * enable standalone mode in the normal BUKLOD binary.
 */
export const isBuklodConnectStandalone =
  process.env.EXPO_PUBLIC_BUKLOD_APP_TARGET === 'connect';

export const BUKLOD_CONNECT_ROUTE = '/connect' as const;
export const BUKLOD_PTT_ROUTE = '/personal-home/ptt' as const;

export function isBuklodConnectAllowedPath(pathname: string): boolean {
  const path = String(pathname || '/');
  return path === '/' || path === '/admin/content-reports' ||
    /^\/connect(\/|$)/.test(path) ||
    /^\/personal-home\/ptt\/?$/.test(path) ||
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
  return isBuklodConnectAllowedPath(pathname) ? path : null;
}
