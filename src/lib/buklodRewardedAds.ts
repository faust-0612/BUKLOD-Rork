import {
  AdEventType,
  RewardedAd,
  RewardedAdEventType,
  TestIds,
  type RewardedAdReward,
} from 'react-native-google-mobile-ads';

import {
  initializeBuklodAds,
} from '@/lib/buklodAds';
import {
  buklodAdsTestMode,
} from '@/lib/buklodAdUnits';

import { recordBuklodAdEvent } from '@/lib/buklodAdDiagnostics';
import { getBuklodGlobalAdSafetySnapshot } from '@/lib/buklodGlobalAdController';

function recordRewarded(event: 'ad_request' | 'ad_loaded' | 'ad_failed' | 'ad_rendered' | 'ad_dismissed', error?: unknown) {
  recordBuklodAdEvent('rewarded_optional', event, error, { route: getBuklodGlobalAdSafetySnapshot().pathname, adFormat: 'rewarded' });
}

/**
 * Rewarded ads are strictly opt-in. This module never grants Circle Points,
 * cash, revenue-share credit, Bayanihan value, or any other transferable /
 * redeemable value. A caller may attach only an explicit non-cash in-app
 * benefit after EARNED_REWARD fires.
 */

export type BuklodRewardedAdResult = {
  shown: boolean;
  earned: boolean;
  reward: RewardedAdReward | null;
};

const LOAD_TIMEOUT_MS = 20_000;
const LOAD_FAILURE_BACKOFF_MS = 60_000;
let retryAfter = 0;
const SHOW_FAILSAFE_TIMEOUT_MS = 5 * 60 * 1000;

function clean(value: string | undefined) {
  return String(value ?? '').trim();
}

function getBuklodRewardedUnitId(): string | null {
  if (buklodAdsTestMode) {
    return TestIds.REWARDED;
  }

  return (
    clean(
      process.env.EXPO_PUBLIC_ADMOB_REWARDED_UNIT_ID,
    ) || null
  );
}

let warmedAd: RewardedAd | null = null;
let warmedLoaded = false;
let loadingPromise: Promise<boolean> | null = null;
let showing = false;

function clearWarmedAd(ad?: RewardedAd) {
  if (ad && warmedAd !== ad) return;
  warmedAd = null;
  warmedLoaded = false;
  loadingPromise = null;
}

async function prepareRewardedAd(): Promise<boolean> {
  const ready = await initializeBuklodAds();
  if (!ready) return false;

  const unitId = getBuklodRewardedUnitId();
  if (!unitId) return false;

  if (warmedAd && warmedLoaded) return true;
  if (loadingPromise) return loadingPromise;
  if (Date.now() < retryAfter) return false;

  const ad = RewardedAd.createForAdRequest(unitId, {
    requestNonPersonalizedAdsOnly: false,
  });

  recordRewarded('ad_request');
  warmedAd = ad;
  warmedLoaded = false;

  loadingPromise = new Promise<boolean>((resolve) => {
    let settled = false;
    let unsubscribeLoaded = () => {};
    let unsubscribeError = () => {};

    const finishLoad = (loaded: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      unsubscribeLoaded();
      unsubscribeError();

      if (loaded && warmedAd === ad) {
        warmedLoaded = true;
        loadingPromise = null;
        resolve(true);
        return;
      }

      clearWarmedAd(ad);
      resolve(false);
    };

    unsubscribeLoaded = ad.addAdEventListener(
      RewardedAdEventType.LOADED,
      () => { recordRewarded('ad_loaded'); finishLoad(true); },
    );

    unsubscribeError = ad.addAdEventListener(
      AdEventType.ERROR,
      (error) => {
        recordRewarded('ad_failed', error);
        retryAfter = Date.now() + LOAD_FAILURE_BACKOFF_MS;
        console.warn('BUKLOD rewarded load:', error);
        finishLoad(false);
      },
    );

    const timeout = setTimeout(
      () => {
        recordRewarded('ad_failed', new Error('REWARDED_AD_LOAD_TIMEOUT'));
        retryAfter = Date.now() + LOAD_FAILURE_BACKOFF_MS;
        finishLoad(false);
      },
      LOAD_TIMEOUT_MS,
    );

    // Defer SDK invocation until loadingPromise is assigned, even if load throws synchronously.
    void Promise.resolve().then(() => ad.load()).catch(error => {
      if (settled) return;
      recordRewarded('ad_failed', error);
      retryAfter = Date.now() + LOAD_FAILURE_BACKOFF_MS;
      finishLoad(false);
    });
  });

  return loadingPromise;
}

export function warmBuklodRewardedAd() {
  void prepareRewardedAd().catch(error => {
    recordRewarded('ad_failed', error);
    retryAfter = Date.now() + LOAD_FAILURE_BACKOFF_MS;
    clearWarmedAd();
  });
}

export async function showBuklodRewardedAd(
  onEarnedNonCashBenefit?: (
    reward: RewardedAdReward,
  ) => void | Promise<void>,
): Promise<BuklodRewardedAdResult> {
  if (showing) {
    return {
      shown: false,
      earned: false,
      reward: null,
    };
  }

  const startSafety = getBuklodGlobalAdSafetySnapshot();
  if (!startSafety.foreground || startSafety.interactionLocked || startSafety.fullScreenReserved || startSafety.remoteFeatures.ads_all === false || startSafety.remoteFeatures.ads_rewarded === false) {
    return { shown: false, earned: false, reward: null };
  }
  showing = true; // Reserve before the first await to prevent double-tap races.
  let ready = false;
  try { ready = await prepareRewardedAd(); } catch (error) {
    recordRewarded('ad_failed', error);
    retryAfter = Date.now() + LOAD_FAILURE_BACKOFF_MS;
    clearWarmedAd();
  }

  const currentSafety = getBuklodGlobalAdSafetySnapshot();
  if (!ready || !warmedAd || !warmedLoaded || !currentSafety.foreground || currentSafety.interactionLocked || currentSafety.fullScreenReserved || currentSafety.pathname !== startSafety.pathname || currentSafety.remoteFeatures.ads_all === false || currentSafety.remoteFeatures.ads_rewarded === false) {
    showing = false;
    return {
      shown: false,
      earned: false,
      reward: null,
    };
  }

  const ad = warmedAd;
  let earnedReward: RewardedAdReward | null = null;
  let earnedHandled = false;
  return await new Promise<BuklodRewardedAdResult>((resolve) => {
    let settled = false;

    const finish = (shown: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      unsubscribeOpened();
      unsubscribeEarned();
      unsubscribeClosed();
      unsubscribeError();
      showing = false;
      clearWarmedAd(ad);
      warmBuklodRewardedAd();
      resolve({
        shown,
        earned: Boolean(earnedReward),
        reward: earnedReward,
      });
    };

    const unsubscribeOpened = ad.addAdEventListener(AdEventType.OPENED, () => recordRewarded('ad_rendered'));
    const unsubscribeEarned = ad.addAdEventListener(
      RewardedAdEventType.EARNED_REWARD,
      (reward) => {
        earnedReward = reward;
        if (!earnedHandled && onEarnedNonCashBenefit) {
          earnedHandled = true;
          void Promise.resolve(
            onEarnedNonCashBenefit(reward),
          ).catch((error) => {
            console.warn(
              'BUKLOD rewarded benefit callback:',
              error,
            );
          });
        }
      },
    );

    const unsubscribeClosed = ad.addAdEventListener(
      AdEventType.CLOSED,
      () => { recordRewarded('ad_dismissed'); finish(true); },
    );

    const unsubscribeError = ad.addAdEventListener(
      AdEventType.ERROR,
      (error) => {
        recordRewarded('ad_failed', error);
        retryAfter = Date.now() + LOAD_FAILURE_BACKOFF_MS;
        console.warn('BUKLOD rewarded ad:', error);
        finish(false);
      },
    );

    const timeout = setTimeout(
      () => { recordRewarded('ad_failed', new Error('REWARDED_AD_SHOW_TIMEOUT')); retryAfter = Date.now() + LOAD_FAILURE_BACKOFF_MS; finish(false); },
      SHOW_FAILSAFE_TIMEOUT_MS,
    );

    void Promise.resolve().then(() => ad.show()).catch((error) => {
      if (settled) return;
      recordRewarded('ad_failed', error);
      retryAfter = Date.now() + LOAD_FAILURE_BACKOFF_MS;
      console.warn('BUKLOD rewarded show:', error);
      finish(false);
    });
  }).catch(error => {
    // A synchronous SDK listener-registration failure must not leave the button locked.
    showing = false;
    clearWarmedAd(ad);
    retryAfter = Date.now() + LOAD_FAILURE_BACKOFF_MS;
    recordRewarded('ad_failed', error);
    return { shown: false, earned: false, reward: null };
  });
}
