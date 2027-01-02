/**
 * Measured Community network quality.
 * Online/offline from NetInfo is not enough: a connected 3G or a timed-out
 * read is degraded and must not be treated as a healthy feed.
 */

export type BuklodNetworkQuality = 'offline' | 'degraded' | 'normal';

export type NetInfoQualityHint = {
  isConnected?: boolean | null;
  isInternetReachable?: boolean | null;
  type?: string | null;
  cellularGeneration?: string | null;
};

const SAMPLE_LIMIT = 8;
const SAMPLE_WINDOW_MS = 60_000;
const DEGRADED_LATENCY_MS = 2_500;

const samples: Array<{ at: number; ms: number; ok: boolean }> = [];
const listeners = new Set<() => void>();

let hint: NetInfoQualityHint = {};

function emit() {
  listeners.forEach(listener => {
    try {
      listener();
    } catch {
      // Quality listeners are observational.
    }
  });
}

export function subscribeNetworkQuality(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function noteNetInfoHint(next: NetInfoQualityHint) {
  hint = {
    isConnected: next.isConnected ?? null,
    isInternetReachable: next.isInternetReachable ?? null,
    type: next.type ?? null,
    cellularGeneration: next.cellularGeneration ?? null,
  };
  emit();
}

export function noteMeasuredRead(elapsedMs: number, ok: boolean, now = Date.now()) {
  const ms = Math.max(0, Number(elapsedMs) || 0);
  samples.push({ at: now, ms, ok });
  while (samples.length > SAMPLE_LIMIT) samples.shift();
  emit();
}

export function classifyNetworkQuality(now = Date.now()): BuklodNetworkQuality {
  if (hint.isConnected === false || hint.isInternetReachable === false) {
    return 'offline';
  }

  const generation = String(hint.cellularGeneration ?? '').trim().toLowerCase();
  if (generation === '2g' || generation === '3g') {
    return 'degraded';
  }

  const recent = samples.filter(sample => now - sample.at <= SAMPLE_WINDOW_MS);
  if (recent.some(sample => !sample.ok || sample.ms >= DEGRADED_LATENCY_MS)) {
    return 'degraded';
  }

  return 'normal';
}

export function communityFirstPageLimit(quality: BuklodNetworkQuality) {
  return quality === 'normal' ? 12 : 8;
}

export function communityPhotoPrefetchBudget(quality: BuklodNetworkQuality) {
  if (quality === 'offline') {
    return { concurrency: 0, burst: 0 };
  }

  if (quality === 'degraded') {
    return { concurrency: 1, burst: 2 };
  }

  return { concurrency: 1, burst: 3 };
}

export function communityMediaResignDelayMs(
  attempt: number,
  randomUnit = Math.random(),
) {
  const exponent = Math.min(5, Math.max(0, Math.floor(attempt) || 0));
  const base = 800 * 2 ** exponent;
  const unit = Math.max(0, Math.min(0.999, Number(randomUnit) || 0));
  return Math.min(15_000, base + Math.floor(unit * 350));
}

export function resetNetworkQualityForTests() {
  samples.splice(0, samples.length);
  hint = {};
  emit();
}

export const COMMUNITY_DEGRADED_LATENCY_MS = DEGRADED_LATENCY_MS;

export const NO_NETWORK = 'No network';

// A slow sample, cellular generation or an initial null reachability probe
// cannot establish that the device is offline.
export function hasOfflineEvidence() {
  return hint.isConnected === false || hint.isInternetReachable === false;
}

const transportCode = /^(?:ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ENETDOWN|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_NETWORK|NETWORK_ERROR|0)$/i;
const disconnected = /\b(?:UnknownHostException|Unable to resolve host|No address associated with hostname|Network is unreachable|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ENETDOWN|not connected to the internet|internet connection appears to be offline)\b/i;
const ambiguous = /(?:network request failed|failed to fetch|fetch failed|network connection was lost|networkerror when attempting to fetch resource|offline — no saved data yet)/i;
const actionable = /\b(?:auth(?:entication|orization)? failed|unauthori[sz]ed|forbidden|access denied|permission|invalid (?:login|credentials|token)|password|JWT|session expired|invalid session|token expired|OTP|RLS|policy violation|row.level security|rate limit|service unavailable|server error|bad gateway|payment|funding|withdrawal|payout|balance|ledger|fraud|security|invalid[ _]grant|[45]\d\d|corrupt|disk full|data loss|PGRST\w+|HTTP(?:\/[\d.]+)?\s*[45]\d\d)\b|certificate|SSLHandshake|CertPath|trust anchor|TLS error/i;

export function isConnectivityFailure(error: unknown, offline = hasOfflineEvidence()): boolean {
  let signal = false;
  let current = error;
  // Preserve HTTP status and Supabase error codes, including wrapped causes.
  for (let depth = 0; current && depth < 4; depth++) {
    const e = current as {
      message?: unknown; name?: unknown; code?: unknown; error_code?: unknown; status?: unknown;
      statusCode?: unknown; status_code?: unknown; response?: {status?: unknown}; cause?: unknown;
    };
    const code = String(e.code ?? e.error_code ?? '').trim();
    const text = typeof current === 'string' ? current : String(e.name ?? '') + ' ' + String(e.message ?? '');
    if ([e.status,e.statusCode,e.status_code,e.response?.status].some(s => Number(s) >= 300) ||
        (code && !transportCode.test(code)) || actionable.test(text)) return false;
    signal ||= disconnected.test(text) || disconnected.test(code) ||
      (offline && (ambiguous.test(text) || /^(ERR_NETWORK|NETWORK_ERROR)$/i.test(code)));
    current = e.cause;
  }
  return signal;
}

export function requestFailureMessage(error: unknown, fallback: string) {
  if (isConnectivityFailure(error)) return NO_NETWORK;
  const text = typeof error === 'string' ? error : (error as {message?: unknown} | null)?.message;
  // Do not display a raw transport trace when stronger evidence indicates a real fault.
  return typeof text === 'string' && text && text !== NO_NETWORK && !disconnected.test(text) ? text : fallback;
}

// A transport signature alone is insufficient to silence an operational alert.
// Keep only counts and a timestamp. A third failure or one still recurring
// after a minute resumes the ordinary incident path, including its deduplication.
export function offlineFailureWindow() {
  let first: number | null = null;
  let count = 0;
  function reset() { first = null; count = 0; }
  function defer(error: unknown, offline = hasOfflineEvidence(), now = Date.now()) {
    if (!offline || !isConnectivityFailure(error, offline)) { reset(); return false; }
    if (first === null || now < first) { first = now; count = 0; }
    count++;
    return count < 3 && now - first < 60_000;
  }
  return {defer,reset};
}

// Keep sensitive routes and real render faults on the normal recovery path.
export function offlineRouteFailure(route: string, error: unknown) {
  return hasOfflineEvidence() &&
    /^\/?(?:\(tabs\)\/)?(?:hub|home|buklod|community|faith\/bible-(?:month|events)|events\/mzb-anniversary|bible|learn|word|daily-reading)\/?$/i.test(route) &&
    isConnectivityFailure(error);
}

export function transientOfflineQueue(items: ReadonlyArray<{
  kind: string; createdAt: number; attempts: number; maxAttempts: number; lastError: string|null;
}>, offline: boolean, now = Date.now()) {
  return offline && items.length > 0 && items.every(item =>
    /^(?:community|wall|faith|bible|comment|chat|connect)[._-]/i.test(item.kind) &&
    !/security|auth|payment|money|wallet|points|claim|payout|ledger|financial|grade|exam|submission/i.test(item.kind) &&
    item.attempts > 0 && item.attempts < Math.min(3,item.maxAttempts) &&
    now >= item.createdAt && now - item.createdAt < 5 * 60_000 &&
    isConnectivityFailure(item.lastError, true));
}
