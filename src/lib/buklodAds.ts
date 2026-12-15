import {
  AdEventType,
  AdsConsent,
  InterstitialAd,
} from 'react-native-google-mobile-ads';

import {
  initializeBuklodAds as initializeBuklodAdsSdk,
} from '@/lib/adMob';
import {
  getBuklodAdDiagnosticsSummary,
  recordBuklodAdEvent,
} from '@/lib/buklodAdDiagnostics';
import {
  buklodAdsTestMode,
  getBuklodInterstitialUnitId,
} from '@/lib/buklodAdUnits';
import {
  isBuklodAdLightPassActive,
} from '@/lib/buklodAdLightPass';
import {
  canWarmBuklodFullScreenAd,
  finishBuklodFullScreenAd,
  getBuklodGlobalAdSafetySnapshot,
  reserveBuklodFullScreenAd,
  type BuklodNaturalInterstitialReason,
} from '@/lib/buklodGlobalAdController';

export async function initializeBuklodAds(): Promise<boolean> {
  try {
    const state = await initializeBuklodAdsSdk();
    return state.ready && state.canRequestAds;
  } catch (error) {
    console.warn('BUKLOD Ads initialization:', error);
    return false;
  }
}

export async function getBuklodAdsDiagnostics() {
  let consent: Awaited<ReturnType<typeof AdsConsent.getConsentInfo>> | null =
    null;

  try {
    consent = await AdsConsent.getConsentInfo();
  } catch {
    consent = null;
  }

  return {
    testMode: buklodAdsTestMode,
    canRequestAds: consent?.canRequestAds ?? false,
    consentStatus: consent?.status ?? null,
    interstitialConfigured: Boolean(getBuklodInterstitialUnitId()),
    fill: getBuklodAdDiagnosticsSummary(),
    safety: getBuklodGlobalAdSafetySnapshot(),
  };
}

let interstitial: InterstitialAd | null = null;
let interstitialLoaded = false;
let listenerCleanup: (() => void)[] = [];
let loadTimer: ReturnType<typeof setTimeout> | null = null;
let nextLoadAt = 0;
const INTERSTITIAL_LOAD_TIMEOUT_MS = 20_000;
const INTERSTITIAL_FAILURE_BACKOFF_MS = 60_000;

function cleanupInterstitialListeners() {
  if (loadTimer) clearTimeout(loadTimer);
  loadTimer = null;
  listenerCleanup.forEach(fn => {
    try {
      fn();
    } catch {}
  });
  listenerCleanup = [];
}

async function prepareInterstitial(
  placementId = 'interstitial_generic',
) {
  if (!canWarmBuklodFullScreenAd(placementId)) return;

  const ready = await initializeBuklodAds();
  if (!ready) return;

  const unitId = getBuklodInterstitialUnitId();
  if (!unitId || interstitial || Date.now() < nextLoadAt || !canWarmBuklodFullScreenAd(placementId)) return;

  const ad = InterstitialAd.createForAdRequest(unitId);
  interstitial = ad;
  const route = getBuklodGlobalAdSafetySnapshot().pathname;
  recordBuklodAdEvent(
    'interstitial',
    'ad_request',
    undefined,
    { route, adFormat: 'interstitial' },
  );

  listenerCleanup.push(
    interstitial.addAdEventListener(AdEventType.LOADED, () => {
      if (interstitial !== ad) return;
      if (loadTimer) clearTimeout(loadTimer);
      loadTimer = null;
      interstitialLoaded = true;
      recordBuklodAdEvent(
        'interstitial',
        'ad_loaded',
        undefined,
        { route, adFormat: 'interstitial' },
      );
    }),
  );
  listenerCleanup.push(
    interstitial.addAdEventListener(AdEventType.CLOSED, () => {
      if (interstitial !== ad) return;
      recordBuklodAdEvent(
        'interstitial',
        'ad_dismissed',
        undefined,
        { route, adFormat: 'interstitial' },
      );
      interstitialLoaded = false;
      cleanupInterstitialListeners();
      interstitial = null;
    }),
  );
  listenerCleanup.push(
    interstitial.addAdEventListener(AdEventType.ERROR, error => {
      if (interstitial !== ad) return;
      nextLoadAt = Date.now() + INTERSTITIAL_FAILURE_BACKOFF_MS;
      recordBuklodAdEvent(
        'interstitial',
        'ad_failed',
        error,
        { route, adFormat: 'interstitial' },
      );
      interstitialLoaded = false;
      cleanupInterstitialListeners();
      interstitial = null;
    }),
  );

  listenerCleanup.push(
    interstitial.addAdEventListener(AdEventType.OPENED, () => {
      // OPENED proves the interstitial was actually presented. AdMob
      // impression/revenue callbacks are separate; do not invent impressions.
      interstitialLoaded = false;
      recordBuklodAdEvent(
        'interstitial',
        'ad_rendered',
        undefined,
        { route, adFormat: 'interstitial' },
      );
    }),
  );
  loadTimer = setTimeout(() => {
    if (interstitial !== ad || interstitialLoaded) return;
    nextLoadAt = Date.now() + INTERSTITIAL_FAILURE_BACKOFF_MS;
    recordBuklodAdEvent('interstitial', 'ad_failed', new Error('INTERSTITIAL_AD_LOAD_TIMEOUT'), { route, adFormat: 'interstitial' });
    cleanupInterstitialListeners();
    interstitial = null;
  }, INTERSTITIAL_LOAD_TIMEOUT_MS);
  ad.load();
}

export function warmBuklodInterstitial(
  placementId = 'interstitial_generic',
) {
  if (canWarmBuklodFullScreenAd(placementId)) {
    void prepareInterstitial(placementId).catch(error => {
      // Preload must never raise an unhandled rejection during navigation
      // or app resume. A fresh eligible route can retry the next request.
      recordBuklodAdEvent('interstitial', 'ad_failed', error, {
        route: getBuklodGlobalAdSafetySnapshot().pathname,
        adFormat: 'interstitial',
      });
      nextLoadAt = Date.now() + INTERSTITIAL_FAILURE_BACKOFF_MS;
      interstitialLoaded = false;
      cleanupInterstitialListeners();
      interstitial = null;
    });
  }
}

type EntryBreakGuard = { canStart: () => boolean; onStart: () => void };

// Android resolves show() on dispatch. Wait for the creative to close
// before navigating, without trapping a user when the SDK loses a callback.
function showEntryBreak(ad: InterstitialAd): Promise<boolean> {
  return new Promise(resolve => {
    let done = false;
    let opened = false;
    const off: Array<() => void> = [];
    let timer: ReturnType<typeof setTimeout>;
    const finish = (shown: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      for (const unsubscribe of off) { try { unsubscribe(); } catch {} }
      if (interstitial === ad) {
        cleanupInterstitialListeners();
        interstitial = null;
        if (!shown) nextLoadAt = Date.now() + INTERSTITIAL_FAILURE_BACKOFF_MS;
      }
      resolve(shown);
    };
    timer = setTimeout(() => finish(false), 2500);
    try {
      off.push(ad.addAdEventListener(AdEventType.OPENED, () => {
        if (done || opened) return;
        opened = true;
        clearTimeout(timer);
        timer = setTimeout(() => finish(true), 120000);
      }));
      off.push(ad.addAdEventListener(AdEventType.CLOSED, () => finish(opened)));
      off.push(ad.addAdEventListener(AdEventType.ERROR, () => finish(opened)));
      void ad.show().catch(() => finish(opened));
    } catch {
      finish(opened);
    }
  });
}

export async function maybeShowBuklodInterstitial(
  reason: BuklodNaturalInterstitialReason,
  placementId = `interstitial_${reason}`,
  entry?: EntryBreakGuard,
): Promise<boolean> {
  if (entry && !entry.canStart()) return false;
  try {
    if (await isBuklodAdLightPassActive()) return false;
  } catch (error) {
    // A failed local benefit lookup must not accidentally ignore an active
    // ad-light pass that a user has already earned.
    console.warn('BUKLOD Ad-Light pass check:', error);
    return false;
  }

  if (entry && !entry.canStart()) return false;
  const reserved = await reserveBuklodFullScreenAd(reason, placementId);
  if (!reserved) {
    if (!entry && canWarmBuklodFullScreenAd(placementId)) {
      warmBuklodInterstitial(placementId);
    }
    return false;
  }

  try {
    // Entry transitions use only a previously loaded creative; never wait
    // for a network ad or show after the destination has opened.
    if (!entry) await prepareInterstitial(placementId);
  } catch (error) {
    nextLoadAt = Date.now() + INTERSTITIAL_FAILURE_BACKOFF_MS;
    interstitialLoaded = false;
    cleanupInterstitialListeners();
    interstitial = null;
    await finishBuklodFullScreenAd(false);
    recordBuklodAdEvent('interstitial', 'ad_failed', error, { route: getBuklodGlobalAdSafetySnapshot().pathname, adFormat: 'interstitial' });
    return false;
  }

  if (!interstitial || !interstitialLoaded ||
      !canWarmBuklodFullScreenAd(placementId) ||
      (entry && !entry.canStart())) {
    // Never display a late SDK response over an exam, chat draft, SOS or
    // another protected route. A later natural break may reuse the preload.
    await finishBuklodFullScreenAd(false);
    return false;
  }

  try {
    // Mark the creative consumed before calling the native bridge.
    interstitialLoaded = false;
    entry?.onStart();
    if (entry) {
      const shown = await showEntryBreak(interstitial);
      // Cadence remains locked until persistence finishes. Navigation need not wait.
      void finishBuklodFullScreenAd(shown);
      return shown;
    }
    await interstitial.show();
    await finishBuklodFullScreenAd(true);
    return true;
  } catch (error) {
    await finishBuklodFullScreenAd(false);
    recordBuklodAdEvent(
      'interstitial',
      'ad_failed',
      error,
      { route: getBuklodGlobalAdSafetySnapshot().pathname, adFormat: 'interstitial' },
    );
    nextLoadAt = Date.now() + INTERSTITIAL_FAILURE_BACKOFF_MS;
    // A consumed/stale SDK instance cannot be reused for another successful
    // action. Clear it, otherwise the app can stay permanently ad-empty.
    interstitialLoaded = false;
    cleanupInterstitialListeners();
    interstitial = null;
    console.warn('BUKLOD interstitial:', error);
    return false;
  }
}

// Explicit Home content-to-content break. Never attach to route effects,
// startup, examinations, forms, calls, or arbitrary button taps.
const HOME_ENTRY_CONTENT = new Set(['/bible', '/kabihasnang-ligaw', '/faith/hymns', '/personal-home/music']);
const ENTRY_PLACEMENT = 'interstitial_home_content_entry';
const ENTRY_DECISION_MS = 250;

export function maybeShowBuklodEntryInterstitial(
  targetPath: string,
  stillCurrent: () => boolean,
): Promise<boolean> {
  if (!HOME_ENTRY_CONTENT.has(targetPath)) return Promise.resolve(false);
  const safe = () => {
    const state = getBuklodGlobalAdSafetySnapshot();
    return stillCurrent() && state.pathname === '/hub' &&
      Object.keys(state.remoteFeatures).length > 0 &&
      canWarmBuklodFullScreenAd('interstitial_generic') &&
      canWarmBuklodFullScreenAd(ENTRY_PLACEMENT);
  };
  if (!safe()) return Promise.resolve(false);
  return new Promise<boolean>(resolve => {
    let settled = false;
    const finish = (shown: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(shown);
    };
    // Fail open if local cadence/benefit checks take too long. A timed-out
    // decision cannot subsequently display an ad over the destination.
    const timer = setTimeout(() => finish(false), ENTRY_DECISION_MS);
    void maybeShowBuklodInterstitial('focus_app_entry', ENTRY_PLACEMENT, {
      canStart: () => !settled && safe(),
      onStart: () => clearTimeout(timer),
    }).then(finish, () => finish(false));
  });
}
