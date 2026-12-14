import { useBuklodAdCoverage } from '@/lib/buklodAdCoverageTelemetry';
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  AppState,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useFocusEffect, usePathname } from 'expo-router';
import {
  BannerAd,
  BannerAdSize,
  NativeAd,
  NativeAdEventType,
  NativeAdView,
  NativeAsset,
  NativeAssetType,
  NativeMediaView,
  TestIds,
} from 'react-native-google-mobile-ads';

import {
  getBuklodBannerUnitId,
  buklodAdsTestMode,
  type BuklodAdPlacement,
} from '@/lib/buklodAdUnits';
import { recordBuklodAdEvent, type BuklodAdDiagnosticPlacement } from '@/lib/buklodAdDiagnostics';
import {
  getBuklodPassiveAdRequestWaitMs,
  isBuklodPassiveAdAllowed,
  reserveBuklodPassiveAdRequest,
  canRetainBuklodLoadedNativeCreative,
  getBuklodAdSafetyRevision,
  subscribeBuklodAdSafety,
} from '@/lib/buklodGlobalAdController';
import { useBuklodAdViewportGate } from '@/lib/buklodAdViewport';
import { useBuklodCommunityInlineVisibility } from '@/hooks/useBuklodCommunityAdViewability';
import { useAds } from '@/providers/AdsProvider';
import { useNetwork } from '@/providers/NetworkProvider';
import { AD_SLOT_REMOUNT_COOLDOWN_MS } from '@/lib/buklodAdMonetizationPolicy';
import {
  preferBannerAfterNativeFailures,
  noteNativeRequestFailed,
  noteNativeRequestSucceeded,
} from '@/lib/buklodNativeAdRecovery';
import {
  getBuklodDashboardAdPreloadState, takeBuklodDashboardAdPreload,
  subscribeBuklodDashboardAdPreload, noteBuklodDashboardNativeAdOwned,
  releaseBuklodDashboardNativeAdOwned,
} from '@/components/BuklodDashboardAdWarmup';

type CommunityAdInventory = 'public' | 'org' | 'cluster';

type NativeSponsoredSurface =
  | 'wall'
  | 'home'
  | 'profile'
  | 'connect'
  | 'cluster_dashboard';

type Props = {
  slotId?: string;
  active?: boolean;
  prefetch?: boolean;
  inventory?: CommunityAdInventory;
  surface?: NativeSponsoredSurface;
  placementIdOverride?: string;
  bannerPlacementOverride?: BuklodAdPlacement;
  diagnosticName?: BuklodAdDiagnosticPlacement;
  firstView?: boolean;
};

// Weak mobile networks need a larger native-media opportunity; never flood
// retries to compensate for missing inventory.
// Avoid treating a slow but valid 3G response as a terminal no-fill.
// Requests remain single-flight and no-fill retries keep their shared cooldown.
const AD_LOAD_TIMEOUT_MS = 18_000;
const FIRST_VIEW_AD_LOAD_TIMEOUT_MS = 18_000;
const FEED_AD_CARD_HEIGHT = 392;
const AD_PENDING_SLOT_HEIGHT = 8;

function clean(value: string | undefined) {
  return String(value ?? '').trim();
}

export default function BuklodCommunityInlineAd({
  slotId,
  active = true,
  prefetch = false,
  inventory = 'public',
  surface = 'wall',
  placementIdOverride,
  bannerPlacementOverride,
  diagnosticName,
  firstView = false,
}: Props) {
  const { width } = useWindowDimensions();
  const pathname = usePathname();
  // Release of typing/form locks and remote flags must wake mounted ad slots.
  useSyncExternalStore(
    subscribeBuklodAdSafety,
    getBuklodAdSafetyRevision,
    getBuklodAdSafetyRevision,
  );
  const { ready, canRequestAds } = useAds();
  const { isConnected, isInternetReachable } = useNetwork();
  const adNetworkAvailable = isConnected && isInternetReachable !== false;
  // A frozen prior dashboard must not start NativeAd SDK work after tab blur.
  // Keep already loaded SDK inventory in memory for a fast, compliant re-entry.
  const [screenFocused, setScreenFocused] = useState(false);
  const screenFocusRef = useRef(false);
  useFocusEffect(useCallback(() => {
    screenFocusRef.current = true;
    setScreenFocused(true);
    return () => {
      screenFocusRef.current = false;
      setScreenFocused(false);
    };
  }, []));
  const { ref, eligible } = useBuklodAdViewportGate();
  const currentListVisibility = useBuklodCommunityInlineVisibility(slotId);
  // Feed rows use the list's live viewability state. First-view and other
  // sponsored surfaces keep their own viewport gate and must not depend on
  // the Community feed's visible-row registry.
  const currentlyVisible =
    surface !== 'wall' || firstView || !slotId || currentListVisibility;
  // A loaded NativeAd in a Wall row can mount on the list's already
  // verified 60%-visible/400ms callback. Waiting for a second independent
  // 400ms probe plus the shared 1200ms poll creates avoidable blank ads.
  // First-view and non-Wall surfaces still use their measured viewport gate.
  const canShowNativeCreative =
    screenFocused && (eligible || (surface === 'wall' && !firstView && Boolean(slotId) && currentListVisibility));

  const [nativeAd, setNativeAd] = useState<NativeAd | null>(null);
  const [nativeFailed, setNativeFailed] = useState(false);
  const [bannerLoaded, setBannerLoaded] = useState(false);
  const [bannerFailed, setBannerFailed] = useState(false);
  // Do not mount a fallback BannerAd until its shared request is accepted.
  const [bannerRequestReady, setBannerRequestReady] = useState(false);
  const [reservationTick, setReservationTick] = useState(0);

  const nativeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bannerTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nativeRequestStarted = useRef(false);
  const bannerRequestStarted = useRef(false);
  const nativeRendered = useRef(false);
  const bannerRendered = useRef(false);
  const bannerFailedAt = useRef(0);

  const diagnosticPlacement = diagnosticName ?? (
    surface === 'home'
      ? 'content_inline'
      : surface === 'profile'
        ? 'profile_banner'
        : surface === 'connect'
          ? 'messages_banner'
          : surface === 'cluster_dashboard'
            ? inventory === 'org' ? 'org_home_entry' : 'cluster_home_entry'
            : inventory === 'org'
              ? 'org_wall_feed'
              : inventory === 'cluster'
                ? 'cluster_wall_feed'
                : 'community_wall_feed'
  );

  const placementId = placementIdOverride ?? (
    surface === 'wall'
      ? inventory === 'org'
        ? 'org_wall_feed'
        : inventory === 'cluster'
          ? 'cluster_wall_feed'
          : 'public_wall_feed'
      : `${surface}_native_sponsored`
  );

  const bannerPlacement = bannerPlacementOverride ?? (
    surface === 'home'
      ? 'home'
      : surface === 'profile'
        ? 'profile'
        : surface === 'connect'
          ? 'messages'
          : surface === 'cluster_dashboard'
            ? (inventory === 'org' ? 'org' : 'cluster')
            : inventory === 'org'
              ? 'org_community'
              : inventory === 'cluster'
                ? 'cluster_community'
                : 'community'
  );

  const routeSafe = isBuklodPassiveAdAllowed({
    placement: bannerPlacement,
    placementId,
    pathname,
  });

  const nativeUnitId = useMemo(() => {
    if (buklodAdsTestMode) return TestIds.NATIVE;

    if (surface === 'profile') {
      return (
        clean(process.env.EXPO_PUBLIC_ADMOB_PROFILE_NATIVE_UNIT_ID) ||
        clean(process.env.EXPO_PUBLIC_ADMOB_COMMUNITY_NATIVE_UNIT_ID)
      );
    }
    if (surface === 'connect') {
      return (
        clean(process.env.EXPO_PUBLIC_ADMOB_CONNECT_NATIVE_UNIT_ID) ||
        clean(process.env.EXPO_PUBLIC_ADMOB_COMMUNITY_NATIVE_UNIT_ID)
      );
    }
    if (surface === 'home' || surface === 'cluster_dashboard') {
      return (
        clean(process.env.EXPO_PUBLIC_ADMOB_COMMUNITY_NATIVE_UNIT_ID)
      );
    }
    if (inventory === 'org') {
      return (
        clean(process.env.EXPO_PUBLIC_ADMOB_ORG_COMMUNITY_NATIVE_UNIT_ID) ||
        clean(process.env.EXPO_PUBLIC_ADMOB_COMMUNITY_NATIVE_UNIT_ID)
      );
    }

    if (inventory === 'cluster') {
      return (
        clean(process.env.EXPO_PUBLIC_ADMOB_CLUSTER_COMMUNITY_NATIVE_UNIT_ID) ||
        clean(process.env.EXPO_PUBLIC_ADMOB_COMMUNITY_NATIVE_UNIT_ID)
      );
    }

    return clean(process.env.EXPO_PUBLIC_ADMOB_COMMUNITY_NATIVE_UNIT_ID);
  }, [inventory, surface]);

  const bannerUnitId = getBuklodBannerUnitId(bannerPlacement);
  const sdkReady = ready && canRequestAds;
  const loadTimeoutMs = firstView ? FIRST_VIEW_AD_LOAD_TIMEOUT_MS : AD_LOAD_TIMEOUT_MS;
  const bannerFallbackTimeoutMs = 14_000;
  // Once the SDK has loaded a creative, a scroll past the viewport must not
  // destroy it and impose the global remount cooldown on an already-filled slot.
  // The initial request still requires an eligible viewport and live network.
  const hasLoadedCreative = Boolean(nativeAd || bannerLoaded);
  const canAttempt =
    active &&
    screenFocused &&
    routeSafe &&
    (eligible || hasLoadedCreative) &&
    sdkReady &&
    (adNetworkAvailable || hasLoadedCreative);
  // A typing/form lock temporarily hides ads; it must not destroy an already
  // reserved or loaded large NativeAd and force a two-minute refill cooldown.
  // Retention is NEVER permission to request or render while the lock is held.
  const mayRetainNative = canRetainBuklodLoadedNativeCreative({
    placement: bannerPlacement,
    placementId,
    pathname,
  });
  // Load one upcoming NativeAd through the SDK, without mounting its view
  // until the viewport gate is satisfied. Existing consent, cooldown, and
  // interaction safety locks remain mandatory for every request.
  const canPrefetchNative =
    active && screenFocused && routeSafe && sdkReady && adNetworkAvailable &&
    (firstView || (eligible || prefetch || nativeRequestStarted.current));
  const keepNativeLifecycle =
    canAttempt || canPrefetchNative ||
    (active && sdkReady && mayRetainNative &&
      (Boolean(nativeAd) || (nativeRequestStarted.current && !nativeFailed)));
  const canStartNativeRef = useRef(canPrefetchNative);
  canStartNativeRef.current = canPrefetchNative;

  const requestKey = slotId || 'community-wall-inline';
  useBuklodAdCoverage({ active, focused: screenFocused, placementId, routeSafe, ready,
    consent: canRequestAds, online: adNetworkAvailable, hasUnit: !!(nativeUnitId || bannerUnitId),
    visible: canShowNativeCreative, coolingDown: !nativeRequestStarted.current && !bannerRequestStarted.current && getBuklodPassiveAdRequestWaitMs(placementId, requestKey) > 0 });
  const adWidth = Math.max(280, Math.floor(width - 32));
  // A Banner unit can also supply a genuine 300x250 rich-media/video creative.
  // Keep Wall fallback small, but use a post-sized rectangle for new Home,
  // Profile, Connect and Cluster placements when Native inventory is absent.
  const usePostRectangle = surface !== 'wall';

  // Only genuinely lost retention eligibility (route, remote kill switch,
  // foreground, SDK, or unmount) disposes the native creative. A temporary
  // typing/form lock is display-blocking, not an ad-destruction signal.
  useEffect(() => {
    if (keepNativeLifecycle) return;
    nativeRequestStarted.current = false;
    bannerRequestStarted.current = false;
    nativeRendered.current = false;
    bannerRendered.current = false;
    setNativeAd(null);
    setBannerLoaded(false);
    setBannerFailed(false);
    setBannerRequestReady(false);
  }, [keepNativeLifecycle]);

  useEffect(() => {
    // The request may remain alive after a transient lock, but no NEW native
    // request may start while the normal consent/route/interaction gate fails.
    if (!screenFocusRef.current || !keepNativeLifecycle || !canStartNativeRef.current ||
        nativeRequestStarted.current || nativeFailed) return;

    if (!nativeUnitId) {
      // Missing or recently unhealthy Native inventory: try the existing
      // banner without first waiting through another NativeAd timeout.
      setNativeFailed(true);
      return;
    }

    // Reuse a native SDK object warmed on the previous dashboard.
    // Never create a duplicate request while that prewarm is still loading.
    if (firstView) {
      const preload = getBuklodDashboardAdPreloadState(placementId, nativeUnitId);
      if (preload === 'loading') {
        const unsub = subscribeBuklodDashboardAdPreload(placementId, () => setReservationTick(v => v + 1));
        if (getBuklodDashboardAdPreloadState(placementId, nativeUnitId) !== 'loading')
          setReservationTick(v => v + 1);
        return unsub;
      }
      if (preload === 'failed') {
        nativeRequestStarted.current = true; // shared reservation already used
        setNativeFailed(true); // sequential banner fallback after real no-fill
        return;
      }
      if (preload === 'ready') {
        const ad = takeBuklodDashboardAdPreload(placementId, nativeUnitId);
        if (ad) {
          nativeRequestStarted.current = true;
          const listener = ad.addAdEventListener(NativeAdEventType.IMPRESSION, () => {
            recordBuklodAdEvent(diagnosticPlacement, 'ad_impression', undefined,
              { route: pathname, placementId, adFormat: 'native' });
          });
          setNativeAd(ad);
          return () => {
            listener.remove();
            releaseBuklodDashboardNativeAdOwned(placementId);
            ad.destroy();
          };
        }
      }
    }
    // Consume an already reserved/loaded warm creative before applying the
    // circuit to NEW requests. Otherwise a healthy cached creative can be
    // stranded behind its own reservation when another placement fails.
    if (preferBannerAfterNativeFailures(placementId)) {
      setNativeFailed(true);
      return;
    }
    if (!reserveBuklodPassiveAdRequest(placementId, requestKey)) {
      // Recycled feed rows may remount within the shared cooldown. Preserve
      // the probe; never turn that normal rejection into a permanent failure.
      const waitMs = Math.max(
        1_000,
        getBuklodPassiveAdRequestWaitMs(placementId, requestKey),
      );
      const timer = setTimeout(
        () => setReservationTick(value => value + 1),
        waitMs + 25,
      );
      return () => clearTimeout(timer);
    }

    nativeRequestStarted.current = true;
    recordBuklodAdEvent(
      diagnosticPlacement,
      'ad_request',
      undefined,
      { route: pathname, placementId, adFormat: 'native' },
    );

    let cancelled = false;
    let timedOut = false;
    let createdAd: NativeAd | null = null;
    let registeredFirstViewOwner = false;
    let impressionSubscription: { remove: () => void } | null = null;

    nativeTimeoutRef.current = setTimeout(() => {
      if (!cancelled) {
        timedOut = true;
        noteNativeRequestFailed(placementId);
        recordBuklodAdEvent(
          diagnosticPlacement,
          'ad_failed',
          new Error('NATIVE_AD_LOAD_TIMEOUT'),
          { route: pathname, placementId, adFormat: 'native' },
        );
        setNativeFailed(true);
      }
    }, loadTimeoutMs);

    void NativeAd.createForAdRequest(nativeUnitId, {
      requestNonPersonalizedAdsOnly: false,
    })
      .then(ad => {
        createdAd = ad;

        if (cancelled || timedOut) {
          // The slot may already be rendering fallback inventory.
          ad.destroy();
          return;
        }

        if (nativeTimeoutRef.current) {
          clearTimeout(nativeTimeoutRef.current);
          nativeTimeoutRef.current = null;
        }

        impressionSubscription = ad.addAdEventListener(
          NativeAdEventType.IMPRESSION,
          () => {
            recordBuklodAdEvent(
              diagnosticPlacement,
              'ad_impression',
              undefined,
              { route: pathname, placementId, adFormat: 'native' },
            );
          },
        );

        noteNativeRequestSucceeded(placementId);
        recordBuklodAdEvent(
          diagnosticPlacement,
          'ad_loaded',
          undefined,
          { route: pathname, placementId, adFormat: 'native' },
        );
        if (firstView) {
          noteBuklodDashboardNativeAdOwned(placementId);
          registeredFirstViewOwner = true;
        }
        setNativeAd(ad);
      })
      .catch(error => {
        if (nativeTimeoutRef.current) {
          clearTimeout(nativeTimeoutRef.current);
          nativeTimeoutRef.current = null;
        }

        if (!cancelled && !timedOut) {
          noteNativeRequestFailed(placementId);
          recordBuklodAdEvent(
            diagnosticPlacement,
            'ad_failed',
            error,
            { route: pathname, placementId, adFormat: 'native' },
          );
          setNativeFailed(true);
        }
      });

    return () => {
      cancelled = true;
      if (nativeTimeoutRef.current) {
        clearTimeout(nativeTimeoutRef.current);
        nativeTimeoutRef.current = null;
      }
      impressionSubscription?.remove();
      if (registeredFirstViewOwner) releaseBuklodDashboardNativeAdOwned(placementId);
      createdAd?.destroy();
    };
  }, [
    keepNativeLifecycle,
    diagnosticPlacement,
    nativeFailed,
    nativeUnitId,
    firstView,
    // Route transitions between two allowed surfaces must not tear down a
    // successfully loaded SDK creative. keepNativeLifecycle already tracks
    // route safety and disposes on a genuinely forbidden destination.
    // The request-time pathname is intentionally captured for diagnostics.
    placementId,
    requestKey,
    reservationTick,
  ]);

  useEffect(() => {
    if (!nativeAd || nativeRendered.current || !canShowNativeCreative) return;
    nativeRendered.current = true;
    recordBuklodAdEvent(
      diagnosticPlacement,
      'ad_rendered',
      undefined,
      { route: pathname, placementId, adFormat: 'native' },
    );
  }, [diagnosticPlacement, nativeAd, canShowNativeCreative, pathname, placementId]);

  useEffect(() => {
    if (
      !canAttempt ||
      !currentlyVisible ||
      !nativeFailed ||
      !bannerUnitId ||
      bannerRequestStarted.current ||
      bannerFailed
    ) {
      return;
    }

    // When Native was never requested (no Native unit configured), the
    // banner still needs a shared reservation. Native->banner fallback reuses
    // its existing reservation rather than reserving the same slot twice.
    if (!nativeRequestStarted.current &&
        !reserveBuklodPassiveAdRequest(placementId, requestKey)) {
      const waitMs = Math.max(
        1_000,
        getBuklodPassiveAdRequestWaitMs(placementId, requestKey),
      );
      const timer = setTimeout(
        () => setReservationTick(value => value + 1),
        waitMs + 25,
      );
      return () => clearTimeout(timer);
    }

    bannerRequestStarted.current = true;
    setBannerRequestReady(true);
    recordBuklodAdEvent(
      diagnosticPlacement,
      'ad_request',
      undefined,
      { route: pathname, placementId, adFormat: 'banner' },
    );
  }, [
    bannerFailed,
    bannerUnitId,
    canAttempt,
    currentlyVisible,
    diagnosticPlacement,
    nativeFailed,
    pathname,
    placementId,
    requestKey,
    reservationTick,
  ]);


  // A visibility or reservation update can rerun the request gate while
  // the same SDK request is pending. Keep its original deadline intact.
  useEffect(() => {
    if (!bannerRequestReady || bannerLoaded || bannerFailed) return;
    bannerTimeoutRef.current = setTimeout(() => {
      recordBuklodAdEvent(
        diagnosticPlacement,
        'ad_failed',
        new Error('BANNER_AD_LOAD_TIMEOUT'),
        { route: pathname, placementId, adFormat: 'banner' },
      );
      bannerFailedAt.current = Date.now();
      setBannerFailed(true);
    }, bannerFallbackTimeoutMs);

    return () => {
      if (bannerTimeoutRef.current) {
        clearTimeout(bannerTimeoutRef.current);
        bannerTimeoutRef.current = null;
      }
    };
  }, [
    bannerRequestReady, bannerLoaded, bannerFailed, bannerFallbackTimeoutMs,
    diagnosticPlacement, pathname, placementId, requestKey, bannerUnitId,
  ]);

  const recoverFailedSlot = useCallback(() => {
    if (!screenFocused || !bannerFailed || !adNetworkAvailable || !currentlyVisible) return;
    if (
      Date.now() - bannerFailedAt.current < AD_SLOT_REMOUNT_COOLDOWN_MS ||
      getBuklodPassiveAdRequestWaitMs(placementId, requestKey) > 0
    ) return;

    nativeRequestStarted.current = false;
    bannerRequestStarted.current = false;
    nativeRendered.current = false;
    bannerRendered.current = false;
    setNativeAd(null);
    setNativeFailed(false);
    setBannerLoaded(false);
    setBannerFailed(false);
    setBannerRequestReady(false);
    setReservationTick(value => value + 1);
  }, [screenFocused, bannerFailed, adNetworkAvailable, currentlyVisible, placementId, requestKey]);

  useFocusEffect(useCallback(() => {
    recoverFailedSlot();
  }, [recoverFailedSlot]));

  useEffect(() => {
    // No per-slot AppState listener for a healthy/focused feed row.
    if (!screenFocused || !bannerFailed) return;
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') recoverFailedSlot();
    });
    return () => sub.remove();
  }, [screenFocused, bannerFailed, recoverFailedSlot]);

  useEffect(() => {
    if (!screenFocused || !bannerFailed || !adNetworkAvailable) return;
    const elapsed = Date.now() - bannerFailedAt.current;
    const waitMs = Math.max(
      Math.max(0, AD_SLOT_REMOUNT_COOLDOWN_MS - elapsed),
      getBuklodPassiveAdRequestWaitMs(placementId, requestKey),
    );
    const timer = setTimeout(recoverFailedSlot, waitMs + 25);
    return () => clearTimeout(timer);
  }, [screenFocused, bannerFailed, adNetworkAvailable, placementId, requestKey, recoverFailedSlot]);

  useEffect(() => {
    if (!bannerLoaded || bannerRendered.current) return;
    bannerRendered.current = true;
    recordBuklodAdEvent(
      diagnosticPlacement,
      'ad_rendered',
      undefined,
      { route: pathname, placementId, adFormat: 'banner' },
    );
  }, [bannerLoaded, diagnosticPlacement, pathname, placementId]);

  if (!active || !routeSafe) return null;
  const dashboardFirstView = firstView && (
    surface === 'home' || surface === 'profile' || surface === 'cluster_dashboard'
  );
  if (dashboardFirstView && (!sdkReady || (!nativeUnitId && !bannerUnitId))) return null;

  if ((!eligible && !hasLoadedCreative) ||
      !sdkReady || (!adNetworkAvailable && !hasLoadedCreative)) {
    return (
      <View
        ref={ref}
        collapsable={false}
        pointerEvents="none"
        style={styles.viewportProbe}
      />
    );
  }

  // NativeAdView and SDK impression tracking never run for an offscreen
  // prefetched creative; show the cached object only after a real viewport hit.
  if (nativeAd && !nativeFailed && canShowNativeCreative) {
    return (
      <View ref={ref} collapsable={false}>
        <NativeAdView nativeAd={nativeAd} style={styles.nativeShell}>
          <View style={styles.nativeHeader}>
            <Text style={styles.adBadge}>AD</Text>
            <NativeAsset assetType={NativeAssetType.HEADLINE}>
              <Text numberOfLines={2} style={styles.headline}>
                {nativeAd.headline}
              </Text>
            </NativeAsset>
          </View>
          <Text style={styles.label}>Sponsored</Text>
          <NativeMediaView style={styles.media} resizeMode="cover" />
          {!!nativeAd.body && (
            <NativeAsset assetType={NativeAssetType.BODY}>
              <Text numberOfLines={2} style={styles.body}>
                {nativeAd.body}
              </Text>
            </NativeAsset>
          )}
          {!!nativeAd.callToAction && (
            <NativeAsset assetType={NativeAssetType.CALL_TO_ACTION}>
              <Text style={styles.cta}>{nativeAd.callToAction}</Text>
            </NativeAsset>
          )}
        </NativeAdView>
      </View>
    );
  }

  if (!nativeFailed) {
    // Keep a compact measurable slot while the first NativeAd request is pending.
    return (
      <View
        ref={ref}
        collapsable={false}
        pointerEvents="none"
        style={styles.viewportProbe}
      />
    );
  }

  if (!bannerUnitId) return null;
  if (bannerFailed) {
    // The 2-minute quiet-period retry depends on actual list visibility.
    // Returning null makes the row zero-height and can prevent FlatList from
    // reporting it as visible ever again. Keep only an 8px invisible probe,
    // not a blank 392px sponsored card or a hidden SDK ad.
    return (
      <View
        ref={ref}
        collapsable={false}
        pointerEvents="none"
        style={styles.viewportProbe}
      />
    );
  }

  if (!bannerRequestReady) {
    // A shared cooldown may defer the sequential BannerAd fallback.
    return (
      <View
        ref={ref}
        collapsable={false}
        pointerEvents="none"
        style={styles.viewportProbe}
      />
    );
  }

  // A real SDK banner needs a format-sized surface even before onAdLoaded.
  // Rendering a 300x250 creative through an 8px clipped viewport could
  // suppress visibility/impression and leave an apparent blank placement.
  return (
    <View
      ref={ref}
      collapsable={false}
      style={bannerLoaded
        ? [styles.bannerShell, usePostRectangle ? styles.rectangleBannerShell : styles.compactBannerShell]
        : styles.pendingBannerShell}
      pointerEvents={bannerLoaded ? 'auto' : 'none'}
      importantForAccessibility={dashboardFirstView && !bannerLoaded ? 'no-hide-descendants' : 'auto'}
    >
      {bannerLoaded ? <Text style={styles.label}>Sponsored</Text> : null}
      <View style={usePostRectangle ? styles.rectangleArea : styles.bannerArea}>
        <BannerAd
          unitId={bannerUnitId}
          size={usePostRectangle
            ? BannerAdSize.MEDIUM_RECTANGLE
            : BannerAdSize.INLINE_ADAPTIVE_BANNER}
          {...(usePostRectangle ? {} : { width: adWidth, maxHeight: 100 })}
          onAdLoaded={() => {
            if (bannerTimeoutRef.current) {
              clearTimeout(bannerTimeoutRef.current);
              bannerTimeoutRef.current = null;
            }
            recordBuklodAdEvent(
              diagnosticPlacement,
              'ad_loaded',
              undefined,
              { route: pathname, placementId, adFormat: 'banner' },
            );
            setBannerLoaded(true);
          }}
          onAdImpression={() => {
            recordBuklodAdEvent(
              diagnosticPlacement,
              'ad_impression',
              undefined,
              { route: pathname, placementId, adFormat: 'banner' },
            );
          }}
          onAdFailedToLoad={error => {
            if (bannerTimeoutRef.current) {
              clearTimeout(bannerTimeoutRef.current);
              bannerTimeoutRef.current = null;
            }
            recordBuklodAdEvent(
              diagnosticPlacement,
              'ad_failed',
              error,
              { route: pathname, placementId, adFormat: 'banner' },
            );
            // Collapse every terminal fallback failure, including no-fill.
            // A single retry is allowed only after the shared quiet period.
            bannerFailedAt.current = Date.now();
            setBannerFailed(true);
          }}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  viewportProbe: {
    width: '100%',
    minHeight: AD_PENDING_SLOT_HEIGHT,
    marginVertical: 2,
    opacity: 0,
  },
  pendingBannerShell: {
    width: '100%',
    minHeight: AD_PENDING_SLOT_HEIGHT,
    marginVertical: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // The SDK BannerAd must not be clipped to an 8px surface while loading.
  // Reserve the actual requested format once its shared request is accepted;
  // terminal no-fill/timeout still collapses back to the compact probe.
  nativeShell: {
    width: '100%',
    height: FEED_AD_CARD_HEIGHT,
    marginTop: 10,
    marginBottom: 14,
    padding: 12,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#DDE4E0',
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  nativeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 3,
  },
  adBadge: {
    marginRight: 8,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    backgroundColor: '#E7A927',
    color: '#FFFFFF',
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '800',
  },
  headline: {
    flexShrink: 1,
    color: '#16251D',
    fontSize: 15,
    lineHeight: 19,
    fontWeight: '800',
  },
  label: {
    width: '100%',
    marginBottom: 6,
    color: '#7A857E',
    fontSize: 9,
    lineHeight: 12,
    fontWeight: '700',
    letterSpacing: 0.35,
  },
  media: {
    width: '100%',
    height: 200,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#EEF2EF',
  },
  body: {
    marginTop: 8,
    color: '#4D5B53',
    fontSize: 12,
    lineHeight: 17,
  },
  cta: {
    marginTop: 9,
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 9,
    overflow: 'hidden',
    textAlign: 'center',
    color: '#FFFFFF',
    backgroundColor: '#1F7A4D',
    fontSize: 12,
    fontWeight: '800',
  },
  bannerShell: {
    width: '100%',
    marginTop: 10,
    marginBottom: 14,
    paddingTop: 7,
    paddingBottom: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  compactBannerShell: {
    minHeight: AD_PENDING_SLOT_HEIGHT,
  },
  rectangleBannerShell: {
    minHeight: 300,
  },
  rectangleArea: {
    width: '100%',
    height: 250,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  bannerArea: {
    width: '100%',
    minHeight: 50,
    maxHeight: 100,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
