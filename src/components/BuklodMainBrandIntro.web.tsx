import React, { useEffect, useRef, useState } from 'react';
import { subscribeBuklodStartupRouteReady } from '@/lib/buklodStartupChrome';
import { GENESIS_IDENTITY, GENESIS_PALETTE, isGenesisPreviewBuild } from '@/features/season2/genesis/genesisContract';
import {
  Image,
  StyleSheet,
  Text,
  View,
} from 'react-native';

/*
 * BUKLOD_WEB_STARTUP_ANIMATION_R3
 *
 * Web-only startup intro.
 * The browser Web Animations API keeps logo/copy/fade motion on the browser
 * compositor instead of React Native's JS-driven animation loop while the app
 * is hydrating underneath.
 */
export default function BuklodMainBrandIntro({
  children,
}: {
  children: React.ReactNode;
}) {
  const genesisPreview = isGenesisPreviewBuild();
  const [visible, setVisible] = useState(() => {
    try {
      return window.sessionStorage.getItem('buklod.web.brand-intro.v2') !== 'shown';
    } catch {
      return true;
    }
  });

  const overlayRef = useRef<any>(null);
  const markRef = useRef<any>(null);
  const copyRef = useRef<any>(null);

  useEffect(() => {
    if (!visible) return;

    try {
      window.sessionStorage.setItem('buklod.web.brand-intro.v2', 'shown');
    } catch {
      // Session storage is optional.
    }

    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let raf = 0;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    const animations: any[] = [];
    let finished = false;
    let animationDone = false;
    let routeReady = !genesisPreview;
    let disposed = false;
    let revealing = false;

    const finish = () => {
      if (finished || disposed) return;
      finished = true;
      setVisible(false);
    };

    const revealWhenReady = () => {
      if (!animationDone || !routeReady || disposed || finished || revealing) return;
      revealing = true;
      const overlay = overlayRef.current;
      if (genesisPreview && overlay && typeof overlay.animate === 'function') {
        const fade = overlay.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: reducedMotion ? 100 : 180, fill: 'forwards', easing: 'ease-out',
        });
        animations.push(fade);
        fade.onfinish = finish;
      } else finish();
    };
    const completeAnimation = () => { animationDone = true; revealWhenReady(); };
    const unsubscribe = subscribeBuklodStartupRouteReady(() => { routeReady = true; revealWhenReady(); });
    const routeBackup = setTimeout(() => { routeReady = true; revealWhenReady(); }, 20000);

    raf = window.requestAnimationFrame(() => {
      const overlay = overlayRef.current;
      const mark = markRef.current;
      const copy = copyRef.current;

      if (
        !overlay ||
        !mark ||
        !copy ||
        typeof overlay.animate !== 'function' ||
        typeof mark.animate !== 'function' ||
        typeof copy.animate !== 'function'
      ) {
        if (genesisPreview) {
          if (mark?.style) mark.style.opacity = '1';
          if (copy?.style) copy.style.opacity = '1';
        }
        fallbackTimer = setTimeout(
          genesisPreview ? completeAnimation : finish,
          reducedMotion ? 220 : genesisPreview ? 1100 : 2550,
        );
        return;
      }

      if (reducedMotion && genesisPreview) {
        mark.style.opacity = '1';
        copy.style.opacity = '1';
        completeAnimation();
        return;
      }
      if (reducedMotion) {
        const fade = overlay.animate(
          [
            { opacity: 1 },
            { opacity: 0 },
          ],
          {
            duration: 220,
            easing: 'ease-out',
            fill: 'forwards',
          },
        );
        animations.push(fade);
        fade.onfinish = finish;
        return;
      }

      const markAnimation = mark.animate(
        [
          {
            opacity: genesisPreview ? 1 : 0,
            transform: 'scale(0.94)',
          },
          {
            opacity: 1,
            transform: 'scale(1)',
          },
        ],
        {
          duration: genesisPreview ? 400 : 560,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'forwards',
        },
      );

      const copyAnimation = copy.animate(
        [
          {
            opacity: 0,
          },
          {
            opacity: 1,
          },
        ],
        {
          delay: genesisPreview ? 0 : 140,
          duration: genesisPreview ? 400 : 520,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'forwards',
        },
      );

      const overlayAnimation = overlay.animate(
        [
          { opacity: 1, offset: 0 },
          { opacity: 1, offset: 0.82 },
          { opacity: genesisPreview ? 1 : 0, offset: 1 },
        ],
        {
          duration: genesisPreview ? 1100 : 2550,
          easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
          fill: 'forwards',
        },
      );

      animations.push(
        markAnimation,
        copyAnimation,
        overlayAnimation,
      );

      overlayAnimation.onfinish = genesisPreview ? completeAnimation : finish;
    });

    return () => {
      disposed = true;
      unsubscribe();
      clearTimeout(routeBackup);
      window.cancelAnimationFrame(raf);
      if (fallbackTimer) clearTimeout(fallbackTimer);

      for (const animation of animations) {
        try {
          animation.cancel();
        } catch {
          // Best-effort cleanup only.
        }
      }
    };
  }, [visible, genesisPreview]);

  return (
    <View style={styles.root}>
      {children}

      {visible ? (
        <View
          ref={overlayRef}
          pointerEvents={genesisPreview ? "auto" : "none"}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.overlay, genesisPreview && styles.genesisOverlay]}
        >
          <View style={styles.stage}>
            {genesisPreview ? (
              <>
                <View pointerEvents="none" style={styles.genesisOrbitOuter} />
                <View pointerEvents="none" style={styles.genesisOrbitInner} />
                <View pointerEvents="none" style={styles.genesisStarOne} />
                <View pointerEvents="none" style={styles.genesisStarTwo} />
              </>
            ) : null}
            <View
              ref={markRef}
              style={[styles.markInitial, genesisPreview && { opacity: 1 }]}
            >
              <Image
                source={genesisPreview ? require('../../assets/season2/genesis/genesis-green-b-transparent.png') : require('../../assets/release/buklod-main-canonical.png')}
                resizeMode="contain"
                style={styles.logo}
              />
            </View>

            <View
              ref={copyRef}
              style={styles.copyInitial}
            >
              {genesisPreview ? (
                <>
                  <Text style={styles.genesisTitle}>{GENESIS_IDENTITY.title}</Text>
                  <Text style={styles.genesisVerse}>{GENESIS_IDENTITY.verse} · SEASON 2</Text>
                </>
              ) : (
                <Text style={styles.tagline}>Your Daily Companion in Life</Text>
              )}
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 99999,
    backgroundColor: '#FFFDF7',
  },
  genesisOverlay: { backgroundColor: GENESIS_PALETTE.void },
  genesisOrbitOuter: { position: 'absolute', top: '24%', width: 390, height: 230, borderRadius: 230,
    borderWidth: 1, borderColor: 'rgba(243,211,153,0.29)', transform: [{ rotate: '-25deg' }] },
  genesisOrbitInner: { position: 'absolute', top: '28%', width: 310, height: 165, borderRadius: 190,
    borderWidth: 1, borderColor: 'rgba(101,216,204,0.25)', transform: [{ rotate: '23deg' }] },
  genesisStarOne: { position: 'absolute', top: '23%', left: '21%', width: 5, height: 5,
    borderRadius: 3, backgroundColor: GENESIS_PALETTE.star },
  genesisStarTwo: { position: 'absolute', top: '65%', right: '17%', width: 3, height: 3,
    borderRadius: 2, backgroundColor: GENESIS_PALETTE.goldLight },
  genesisTitle: { color: GENESIS_PALETTE.goldLight, fontSize: 17, fontWeight: '900',
    textAlign: 'center', letterSpacing: 0.2 },
  genesisVerse: { color: GENESIS_PALETTE.textOnDark, fontSize: 11, fontWeight: '700',
    textAlign: 'center', marginTop: 5, letterSpacing: 1.0 },
  stage: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markInitial: {
    opacity: 0,
  },
  logo: {
    width: 220,
    height: 220,
  },
  copyInitial: {
    position: 'absolute',
    top: '50%',
    marginTop: 123,
    left: 28,
    right: 28,
    alignItems: 'center',
    opacity: 0,
  },
  tagline: {
    color: '#5D6D63',
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '700',
    letterSpacing: 0.25,
    textAlign: 'center',
  },
});
