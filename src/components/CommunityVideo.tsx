import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { Image as ExpoImage } from 'expo-image';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { resolveFullscreenVideoSwipe, type FullscreenVideoSwipeDirection } from '@/lib/buklodFullscreenVideoSwipe';
import { usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  setVideoCacheSizeAsync,
  VideoView,
  useVideoPlayer,
  type VideoPlayer,
} from 'expo-video';
import {
  getCommunityVideoHandoffPlayer,
  retainCommunityVideoHandoffPlayer,
} from '@/lib/communityVideoHandoff';

import BuklodImaVideo, {
  isBuklodImaNativeAvailable,
} from '@/components/BuklodImaVideo';

import {
  buildBuklodImaAdTagUrl,
  shouldUseBuklodImaForVideo,
} from '@/lib/buklodVideoMonetization';

import {
  recordBuklodAdEvent,
} from '@/lib/buklodAdDiagnostics';
import {
  classifyNetworkQuality,
  subscribeNetworkQuality,
} from '@/lib/buklodNetworkQuality';
import { recordCommunityFeedMetric } from '@/lib/communityFeedTelemetry';
import { communityVideoFrameHeight } from '@/lib/communityMediaPresentation';
import {
  beginCommunityVideoPosterGeneration,
  getCommunityVideoPoster,
  publishCommunityVideoPoster,
  releaseCommunityVideoPosterGeneration,
  subscribeCommunityVideoPoster,
} from '@/lib/communityVideoPosterCache';
import {
  COMMUNITY_VIDEO_CACHE_BUDGET_BYTES,
  decideCommunityVideoErrorRecovery,
  shouldMountCommunityVideoPlayer,
} from '@/lib/communityVideoPlayback';
import {
  isBuklodPassiveVideoSlotAdmitted,
  registerBuklodPassiveVideoSlot,
  subscribeBuklodPassiveVideoSlots,
} from '@/lib/buklodPassiveVideoBudget';

type Props = {
  uri: string;
  /** Author-selected original video audio level, separate from music. */
  audioVolume?: number;
  /** Stable post identity across rotations of short-lived signed URLs. */
  playbackKey?: string;
  height?: number;
  autoPlay?: boolean;
  expectedDurationSeconds?: number;
  fullscreen?: boolean;
  edgeToEdge?: boolean;
  active?: boolean;
  /** Preserve an already mounted Expo decoder while a scroll temporarily pauses playback. */
  retainPaused?: boolean;
  /** Only the next near-viewport clip is prebuffered without autoplay. */
  preload?: boolean;
  /** Native Wall-to-fullscreen player transfer; never used by IMA ad playback. */
  handoffEnabled?: boolean;
  /** Reuse the Wall network subscription instead of allocating one per player. */
  degradedNetwork?: boolean;
  /** Detach the Wall's VideoView before Android fullscreen mounts the same player. */
  suspendedForFullscreen?: boolean;
  controlsBottomInset?: number;
  onOpenFullscreen?: () => void;
  onFullscreenSwipe?: (direction: FullscreenVideoSwipeDirection) => void;
  onPlaybackError?: () => void;
  onRequestPlay?: () => void;
  preserveAspectRatio?: boolean;
  /** Keep a fixed Wall/story frame height while fitting the complete source inside it. */
  fitFrame?: boolean;
  /** Optional server-generated poster; first-frame posters are cached in memory. */
  posterUri?: string | null;
  /** Cached first-frame source for an immediate transition from poster to playback. */
  posterSource?: any;
  /** Best-effort persistence callback for a frame from an already-mounted player. */
  onPosterGenerated?: (thumbnail: unknown) => void | Promise<unknown>;
};

let communityVideoCacheConfigured = false;

function configureCommunityVideoCacheBudget() {
  if (
    communityVideoCacheConfigured ||
    Platform.OS === 'web' ||
    typeof setVideoCacheSizeAsync !== 'function'
  ) {
    return;
  }
  communityVideoCacheConfigured = true;
  // SDK 57 default is 1 GB. 256 MB keeps replay of ordinary wall clips
  // without retaining every long upload. The call is a no-op when a player
  // already exists; the OS may still evict the LRU.
  try {
    void Promise.resolve(
      setVideoCacheSizeAsync(COMMUNITY_VIDEO_CACHE_BUDGET_BYTES),
    ).catch(() => {
      communityVideoCacheConfigured = false;
    });
  } catch {
    communityVideoCacheConfigured = false;
  }
}

configureCommunityVideoCacheBudget();

function useCommunityNetworkDegraded() {
  const [degraded, setDegraded] = useState(() => {
    const quality = classifyNetworkQuality();
    return quality === 'degraded' || quality === 'offline';
  });

  useEffect(() => {
    return subscribeNetworkQuality(() => {
      const quality = classifyNetworkQuality();
      setDegraded(quality === 'degraded' || quality === 'offline');
    });
  }, []);

  return degraded;
}

export function CommunityVideo(props: Props) {
  const degraded = useCommunityNetworkDegraded();
  const [playIntent, setPlayIntent] = useState(false);
  const [recentlyActive, setRecentlyActive] = useState(props.active !== false);
  const [poster, setPoster] = useState<any>(() =>
    props.posterUri ? { uri: props.posterUri } : getCommunityVideoPoster(props.uri),
  );

  useEffect(() => {
    setPoster(props.posterUri ? { uri: props.posterUri } : getCommunityVideoPoster(props.uri));
    return subscribeCommunityVideoPoster(props.uri, next => {
      if (!props.posterUri) setPoster(next);
    });
  }, [props.uri, props.posterUri]);

  useEffect(() => {
    if (props.active === false) setPlayIntent(false);
  }, [props.active]);

  useEffect(() => {
    if (props.active !== false) {
      setRecentlyActive(true);
      return;
    }
    // Keep a recently visible decoder briefly paused for scroll-backs.
    const timer = setTimeout(() => setRecentlyActive(false), 1_400);
    return () => clearTimeout(timer);
  }, [props.active, props.uri]);

  const imaEligible =
    !props.fullscreen &&
    Platform.OS === 'android' &&
    isBuklodImaNativeAvailable() &&
    shouldUseBuklodImaForVideo(props.expectedDurationSeconds);
  const active = props.active !== false;
  const lastActiveUriRef = useRef<string|null>(null);
  useEffect(()=>{
    if(active && !props.suspendedForFullscreen)lastActiveUriRef.current=props.uri;
    else if(!props.retainPaused || props.suspendedForFullscreen || lastActiveUriRef.current!==props.uri)
      lastActiveUriRef.current=null;
  },[active,props.uri,props.retainPaused,props.suspendedForFullscreen]);
  // The native IMA lifecycle remains untouched: never warm-load or bypass ads.
  const retainPaused = !active && !imaEligible && props.retainPaused===true &&
    lastActiveUriRef.current===props.uri && !props.suspendedForFullscreen;
  // Active playback is NEVER budget-gated. Only passive Android preloads
  // and paused 1.4s warm decoders compete for one shared offscreen slot.
  const passiveSlotRef = useRef<object>({});
  const passiveRequested =
    Platform.OS === 'android' && !active && !imaEligible && !retainPaused &&
    (recentlyActive || (props.preload === true && !degraded));
  const passivePriority = recentlyActive ? 'warm' : 'preload';
  const passiveSnapshot = useCallback(
    () => isBuklodPassiveVideoSlotAdmitted(passiveSlotRef.current),
    [],
  );
  const passiveAllowed = useSyncExternalStore(
    subscribeBuklodPassiveVideoSlots,
    passiveSnapshot,
    () => false,
  );
  useEffect(() => {
    if (!passiveRequested) return;
    return registerBuklodPassiveVideoSlot(
      passiveSlotRef.current,
      passivePriority,
    );
  }, [passiveRequested, passivePriority, props.uri]);

  const mountPlayer = shouldMountCommunityVideoPlayer({
    active,
    fullscreen: Boolean(props.fullscreen),
    degraded,
    playIntent,
    preload: !imaEligible && !degraded && props.preload === true &&
      (active || Platform.OS !== 'android' || passiveAllowed),
    keepWarm: !imaEligible && recentlyActive &&
      (active || Platform.OS !== 'android' || passiveAllowed),
  });

  const requestPlay = () => {
    setPlayIntent(true);
    props.onRequestPlay?.();
  };

  if ((!mountPlayer && !retainPaused) || props.suspendedForFullscreen) {
    return (
      <InactiveCommunityVideo
        {...props}
        poster={poster}
        onRequestPlay={requestPlay}
      />
    );
  }

  // In-stream advertising retains its own native lifecycle: never
  // silently prebuffer eligible content with a separate expo player.
  if (imaEligible && active) {
    return (
      <ImaCommunityVideo
        {...props}
      />
    );
  }

  return (
    <ExpoCommunityVideo
      {...props}
      retainPaused={retainPaused}
      degradedNetwork={degraded}
      posterSource={poster}
    />
  );
}


/** Pan-to-page without sacrificing play/pause taps or native IMA ad click paths. */
function VideoTapSurface({
  fullscreen,onFullscreenSwipe,accessibilityLabel,onPress,disabled=false,
}:{
  fullscreen:boolean;
  onFullscreenSwipe?: (direction:FullscreenVideoSwipeDirection)=>void;
  accessibilityLabel:string;
  onPress:()=>void;
  disabled?:boolean;
}) {
  const gesture=useMemo(()=>Gesture.Pan()
    .enabled(fullscreen && Boolean(onFullscreenSwipe))
    .maxPointers(1)
    .activeOffsetY([-16,16])
    .failOffsetX([-44,44])
    .runOnJS(true)
    .onEnd(event=>{
      const direction=resolveFullscreenVideoSwipe(event.translationX,event.translationY);
      if(direction)onFullscreenSwipe?.(direction);
    }),[fullscreen,onFullscreenSwipe]);
  const tap=<Pressable
    accessibilityRole="button"
    accessibilityLabel={accessibilityLabel}
    disabled={disabled}
    onPress={onPress}
    style={styles.tapLayer}
  />;
  return fullscreen&&onFullscreenSwipe
    ? <GestureDetector gesture={gesture}>{tap}</GestureDetector>
    : tap;
}

function InactiveCommunityVideo({
  height = 380,
  autoPlay = false,
  poster,
  expectedDurationSeconds,
  fullscreen = false,
  edgeToEdge = false,
  preserveAspectRatio = true,
  controlsBottomInset = 0,
  onOpenFullscreen,
  onFullscreenSwipe,
  onRequestPlay,
}: Props & { poster?: any }) {
  const knownDuration =
    Number(expectedDurationSeconds ?? 0) || 0;
  // Fullscreen swipe targets and tappable feed posters aren't manual-play cards.
  const showManualPlay = !autoPlay && !fullscreen && !onOpenFullscreen;

  return (
    <View
      style={[
        styles.wrap,
        edgeToEdge && styles.edgeToEdgeWrap,
        fullscreen && styles.fullscreenWrap,
        { height },
      ]}
    >
      <View style={styles.inactiveVideo}>
        {poster ? (
          <>
            <ExpoImage
              source={poster}
              style={StyleSheet.absoluteFill}
              contentFit={preserveAspectRatio ? 'contain' : 'cover'}
              cachePolicy="memory-disk"
              transition={120}
            />
            <View style={styles.posterScrim} />
          </>
        ) : null}
        {showManualPlay ? (
          <MaterialCommunityIcons
            name={poster ? 'play' : 'play-circle-outline'}
            size={poster ? 32 : 58}
            color="#FFFFFF"
            style={poster ? styles.posterPlayBadge : undefined}
          />
        ) : null}
        {!poster && showManualPlay ? (
          <>
            <Text style={styles.inactiveLabel}>
              Video · I-tap para i-play
            </Text>
            <Text style={styles.inactiveHint}>
              Data saver sa mahinang signal
            </Text>
          </>
        ) : null}
      </View>

      <VideoTapSurface
        fullscreen={fullscreen}
        onFullscreenSwipe={onFullscreenSwipe}
        accessibilityLabel={onOpenFullscreen ? 'Open video full screen' : 'Play video'}
        disabled={!onRequestPlay && !onOpenFullscreen}
        onPress={() => {
          if (onOpenFullscreen) { onOpenFullscreen(); return; }
          onRequestPlay?.();
        }}
      />

      {knownDuration > 0 ? (
        <View
          pointerEvents="none"
          style={[
            styles.timeChip,
            { bottom: controlsBottomInset + 64 },
          ]}
        >
          <Text style={styles.durationText}>
            {formatDuration(knownDuration)}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function ImaCommunityVideo({
  uri,
  height = 380,
  autoPlay = false,
  expectedDurationSeconds,
  fullscreen = false,
  edgeToEdge = false,
  active = true,
  onOpenFullscreen,
  onPlaybackError,
  preserveAspectRatio = true,
}: Props) {
  const pathname = usePathname();
  const adTagUrl =
    buildBuklodImaAdTagUrl(
      expectedDurationSeconds,
    );

  useEffect(() => {
    recordCommunityFeedMetric({
      stage: 'video_player',
      elapsedMs: 0,
      status: 'ok',
      player: 'google-ima',
    });
  }, [uri]);

  const companionHeight = 90;

  return (
    <View
      style={[
        styles.wrap,
        edgeToEdge && styles.edgeToEdgeWrap,
        fullscreen && styles.fullscreenWrap,
        {
          height:
            height +
            companionHeight,
        },
      ]}
    >
      <BuklodImaVideo
        contentUrl={uri}
        adTagUrl={adTagUrl}
        autoPlay={autoPlay}
        active={active}
        contentFit={fullscreen || preserveAspectRatio ? 'contain' : 'cover'}
        showCompanion
        style={styles.video}
        onPlaybackError={() => {
          onPlaybackError?.();
        }}
        onAdEvent={(event) => {
          const type =
            String(
              event.nativeEvent?.type ?? '',
            ).toUpperCase();

          const context = {
            route: pathname,
            provider:
              'GOOGLE_IMA' as const,
            placementId:
              'wall_video_instream',
          };

          if (type === 'LOADED') {
            recordBuklodAdEvent(
              'video_instream',
              'ad_loaded',
              undefined,
              context,
            );
          } else if (
            type === 'IMPRESSION'
          ) {
            recordBuklodAdEvent(
              'video_instream',
              'ad_impression',
              undefined,
              context,
            );
          } else if (
            type === 'STARTED'
          ) {
            recordBuklodAdEvent(
              'video_instream',
              'ad_rendered',
              undefined,
              context,
            );
          } else if (
            type === 'CLICKED'
          ) {
            recordBuklodAdEvent(
              'video_instream',
              'ad_opened',
              undefined,
              context,
            );
          } else if (
            type === 'AD_ERROR'
          ) {
            recordBuklodAdEvent(
              'video_instream',
              'ad_failed',
              event.nativeEvent?.message,
              context,
            );
          }
        }}
      />

      {onOpenFullscreen &&
      !fullscreen ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open video full screen"
          onPress={onOpenFullscreen}
          style={[
            styles.fullscreenButton,
            {
              bottom:
                companionHeight + 10,
            },
          ]}
        >
          <MaterialCommunityIcons
            name="fullscreen"
            size={24}
            color="#FFFFFF"
          />
        </Pressable>
      ) : null}

      {Number(
        expectedDurationSeconds ?? 0,
      ) > 0 ? (
        <View
          pointerEvents="none"
          style={styles.durationChip}
        >
          <Text
            style={styles.durationText}
          >
            {formatDuration(
              Number(
                expectedDurationSeconds,
              ),
            )}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const playbackTimeByUri = new Map<string, number>();

function communityVideoSource(uri: string) {
  // Same source shape as perf/community-video-fb-like-r1 @ 93259ff.
  // expo-video keeps a valid http(s) file in its cache instead of
  // downloading it again the next time this player is mounted.
  if (/^https?:\/\//i.test(uri)) {
    return {
      uri,
      useCaching: true,
      ...(uri.split('?')[0].split('#')[0].toLowerCase().endsWith('.m3u8') ? { contentType: 'hls' as const } : {}),
    };
  }

  return uri;
}
let sessionSoundOn = false;
const sessionSoundListeners = new Set<() => void>();

function setSessionSound(on: boolean) {
  if (sessionSoundOn === on) return;
  sessionSoundOn = on;
  sessionSoundListeners.forEach((listener) => listener());
}

export function enableCommunityVideoSound() {
  setSessionSound(true);
}

function useSessionSound() {
  const [on, setOn] = useState(sessionSoundOn);

  useEffect(() => {
    const sync = () => setOn(sessionSoundOn);
    sessionSoundListeners.add(sync);
    return () => {
      sessionSoundListeners.delete(sync);
    };
  }, []);

  return on;
}

function configureCommunityPlayer(instance: VideoPlayer, fullscreen: boolean) {
  instance.loop = !fullscreen;
  instance.muted = fullscreen ? false : !sessionSoundOn;
  instance.timeUpdateEventInterval = fullscreen ? 0.25 : 1;
  if (Platform.OS === 'android') {
    instance.bufferOptions = {
      minBufferForPlayback: 0.75,
      preferredForwardBufferDuration: 12,
      prioritizeTimeOverSizeThreshold: true,
    };
  }
  // Preserve audio coexistence with PTT and other sounds.
  instance.audioMixingMode = 'mixWithOthers';
}

function StandardExpoCommunityVideo(props: Props) {
  const source = useMemo(() => communityVideoSource(props.uri), [props.uri]);
  const player = useVideoPlayer(source, instance => {
    configureCommunityPlayer(instance, Boolean(props.fullscreen));
  });
  return <ExpoCommunityVideoPlayback {...props} player={player} />;
}

function HandoffExpoCommunityVideo(props: Props) {
  const identity = `post:${props.playbackKey}`;
  const source = useMemo(() => communityVideoSource(props.uri), [props.uri]);
  const player = useMemo(
    () => getCommunityVideoHandoffPlayer(identity, props.uri, source),
    [identity, props.uri, source],
  );
  useEffect(
    () => retainCommunityVideoHandoffPlayer(identity, props.uri, player),
    [identity, props.uri, player],
  );
  return <ExpoCommunityVideoPlayback {...props} player={player} />;
}

function ExpoCommunityVideo(props: Props) {
  if (Platform.OS === 'android' && props.handoffEnabled && props.playbackKey) {
    return <HandoffExpoCommunityVideo {...props} />;
  }
  return <StandardExpoCommunityVideo {...props} />;
}

function ExpoCommunityVideoPlayback({
  player,
  uri,
  playbackKey,
  height = 380,
  audioVolume = 1,
  autoPlay = false,
  expectedDurationSeconds,
  fullscreen = false,
  edgeToEdge = false,
  active = true,
  retainPaused = false,
  preload = false,
  controlsBottomInset = 0,
  onOpenFullscreen,
  onFullscreenSwipe,
  onPlaybackError,
  preserveAspectRatio = true,
  fitFrame = false,
  posterUri,
  posterSource,
  degradedNetwork = false,
  onPosterGenerated,
}: Props & { player: VideoPlayer }) {
  const soundOn = useSessionSound();
  const viewerSafeInsets = useSafeAreaInsets();
  const playbackIdentity = playbackKey ? `post:${playbackKey}` : uri;
  const userPausedRef = useRef(false);
  const activeRef = useRef(active);
  const autoPlayRef = useRef(autoPlay);
  activeRef.current = active;
  autoPlayRef.current = autoPlay;
  const barWidthRef = useRef(1);
  const [videoAspectRatio, setVideoAspectRatio] = useState<number | null>(null);
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [hasStartedPlayback, setHasStartedPlayback] = useState(() =>
    Number(player.currentTime || 0) > 0.1,
  );
  // Only a decoded frame displayed by this particular VideoView clears its poster.
  const [firstFrameRendered, setFirstFrameRendered] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(
    Number(expectedDurationSeconds ?? 0) || 0,
  );
  const [showCenter, setShowCenter] = useState(false);
  // Keep portrait video fully visible by default; optionally fill the frame
  // without restarting the native player or creating another video download.
  const [fillFrame, setFillFrame] = useState(false);
  const [playerStatus, setPlayerStatus] = useState<
    'idle' | 'loading' | 'readyToPlay' | 'error'
  >('idle');
  const [autoRecovering, setAutoRecovering] = useState(false);
  const [showDelayedLoading, setShowDelayedLoading] = useState(false);
  const playerStatusRef = useRef('idle');
  const recoveryDeadlineRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const replayAttemptsRef = useRef(0);
  const replayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryNotBeforeRef = useRef(0);
  const errorReportedRef = useRef(false);
  const playbackErrorHandlerRef = useRef(onPlaybackError);
  playbackErrorHandlerRef.current = onPlaybackError;
  const centerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readyStartedAtRef = useRef(Date.now());
  const readyReportedRef = useRef(false);
  const resumeAppliedRef = useRef(false);
  const playingRef = useRef(false);
  const posterTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    readyStartedAtRef.current = Date.now();
    readyReportedRef.current = false;
    resumeAppliedRef.current = false;
    playingRef.current = false;
    if (posterTimerRef.current) {
      clearTimeout(posterTimerRef.current);
      posterTimerRef.current = null;
    }
    setVideoAspectRatio(null);
    setHasStartedPlayback(false);
    setFirstFrameRendered(false);
    setAutoRecovering(false);
    setPlayerStatus('idle');
    playerStatusRef.current = 'idle';
    replayAttemptsRef.current = 0;
    retryNotBeforeRef.current = 0;
    errorReportedRef.current = false;
    if (replayTimerRef.current) {
      clearTimeout(replayTimerRef.current);
      replayTimerRef.current = null;
    }
    if (recoveryDeadlineRef.current) {
      clearTimeout(recoveryDeadlineRef.current);
      recoveryDeadlineRef.current = null;
    }
    return () => {
      if (replayTimerRef.current) {
        clearTimeout(replayTimerRef.current);
        replayTimerRef.current = null;
      }
      if (recoveryDeadlineRef.current) {
        clearTimeout(recoveryDeadlineRef.current);
        recoveryDeadlineRef.current = null;
      }
      if (posterTimerRef.current) {
        clearTimeout(posterTimerRef.current);
        posterTimerRef.current = null;
      }
    };
  }, [uri]);

  // The one admitted near-viewport decoder may capture an old video's
  // first frame before the next swipe. Never launch a second native player.
  useEffect(() => {
    if (Platform.OS === 'web' || active || !preload || posterSource || posterUri ||
        playerStatus !== 'readyToPlay') return;
    const timer = setTimeout(() => {
      if (!beginCommunityVideoPosterGeneration(uri)) return;
      void Promise.resolve()
        .then(() => player.generateThumbnailsAsync(0.1, { maxWidth: 480, maxHeight: 480 }))
        .then(thumbnails => {
          if (thumbnails?.[0]) publishCommunityVideoPoster(uri, thumbnails[0]);
        })
        .catch(() => undefined)
        .finally(() => releaseCommunityVideoPosterGeneration(uri));
    }, 350);
    return () => clearTimeout(timer);
  }, [active, preload, uri, posterUri, posterSource, player, playerStatus]);

  // Do not show a buffering alert for every ordinary, sub-second startup.
  useEffect(() => {
    if (!active || (playerStatus !== 'loading' && !autoRecovering)) {
      setShowDelayedLoading(false);
      return;
    }
    const timer = setTimeout(() => setShowDelayedLoading(true), 950);
    return () => clearTimeout(timer);
  }, [active, playerStatus, autoRecovering]);

  // Native player ownership lives above this view. On fullscreen handoff this
  // reuses the same paused player (and its already-buffered bytes), not a download.
  useEffect(() => {
    configureCommunityPlayer(player, fullscreen);
  }, [player, fullscreen]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    // Never pre-download whole videos. Require a little more safety margin on
    // degraded connections while keeping the forward buffer time bounded.
    player.bufferOptions = degradedNetwork
      ? {
          minBufferForPlayback: 2.5,
          preferredForwardBufferDuration: 20,
          prioritizeTimeOverSizeThreshold: true,
        }
      : {
          minBufferForPlayback: 0.75,
          preferredForwardBufferDuration: 12,
          prioritizeTimeOverSizeThreshold: true,
        };
  }, [player, degradedNetwork]);

  useEffect(() => {
    const muted = fullscreen ? false : !soundOn;
    try {
      player.loop = !fullscreen;
      player.muted = muted;
      player.volume = Math.max(0,Math.min(1,Number(audioVolume)));
      player.audioMixingMode = 'mixWithOthers';
    } catch {
      // Player can already be released while the feed row recycles.
    }
  }, [fullscreen, player, soundOn, audioVolume]);

  useEffect(() => {
    const subscription = player.addListener(
      'statusChange',
      (event: { status?: string }) => {
        const nextStatus = event?.status;
        if (nextStatus) playerStatusRef.current = nextStatus;
        if (
          nextStatus === 'loading' ||
          nextStatus === 'readyToPlay' ||
          nextStatus === 'error' ||
          nextStatus === 'idle'
        ) {
          setPlayerStatus(nextStatus);
        }

        if (nextStatus === 'error') {
          if (!readyReportedRef.current) {
            readyReportedRef.current = true;
            recordCommunityFeedMetric({
              stage: 'video_player',
              elapsedMs: Date.now() - readyStartedAtRef.current,
              status: 'error',
              player: 'expo-video',
            });
          }
          // Try the SAME URI once; it may be a transient decoder/buffer
          // failure and its already-cached ranges must not be discarded.
          const action = decideCommunityVideoErrorRecovery({
            active: activeRef.current,
            replayAttempts: replayAttemptsRef.current,
            retryNotBefore: retryNotBeforeRef.current,
            now: Date.now(),
            reported: errorReportedRef.current,
          });
          if (action === 'replay') {
            replayAttemptsRef.current = 1;
            retryNotBeforeRef.current = Date.now() + 2_500;
            setAutoRecovering(true);
            if (replayTimerRef.current) clearTimeout(replayTimerRef.current);
            if (recoveryDeadlineRef.current) clearTimeout(recoveryDeadlineRef.current);
            replayTimerRef.current = setTimeout(() => {
              replayTimerRef.current = null;
              if (!activeRef.current) return;
              try {
                player.replay();
              } catch {
                if (!errorReportedRef.current) {
                  errorReportedRef.current = true;
                  setAutoRecovering(false);
                  playbackErrorHandlerRef.current?.();
                }
              }
            }, 350);
            // expo-video may remain in error without emitting a second event.
            // This timeout guarantees one terminal recovery callback.
            recoveryDeadlineRef.current = setTimeout(() => {
              recoveryDeadlineRef.current = null;
              if (!activeRef.current || errorReportedRef.current ||
                  playerStatusRef.current === 'readyToPlay') return;
              errorReportedRef.current = true;
              setAutoRecovering(false);
              playbackErrorHandlerRef.current?.();
            }, 2_650);
            return;
          }
          // The recovery attempt itself may emit repeated error events.
          // Refresh signed access only after the bounded local retry fails.
          if (action === 'refresh') {
            errorReportedRef.current = true;
            setAutoRecovering(false);
            playbackErrorHandlerRef.current?.();
          }
          return;
        }

        if (nextStatus === 'readyToPlay') {
          setAutoRecovering(false);
          retryNotBeforeRef.current = 0;
          if (recoveryDeadlineRef.current) {
            clearTimeout(recoveryDeadlineRef.current);
            recoveryDeadlineRef.current = null;
          }
          if (replayTimerRef.current) {
            clearTimeout(replayTimerRef.current);
            replayTimerRef.current = null;
          }
          if (!readyReportedRef.current) {
            readyReportedRef.current = true;
            recordCommunityFeedMetric({
              stage: 'video_player',
              elapsedMs: Date.now() - readyStartedAtRef.current,
              status: 'ok',
              player: 'expo-video',
            });
          }
          const activeTrack = (player.availableVideoTracks ?? []).find(track =>
            Number(track?.size?.width) > 0 && Number(track?.size?.height) > 0
          );
          if (activeTrack) {
            const ratio = Number(activeTrack.size.width) / Number(activeTrack.size.height);
            if (Number.isFinite(ratio) && ratio > 0) setVideoAspectRatio(ratio);
          }
          const known = Number(player.duration || 0);
          if (known > 0) setDuration(known);

          // Resume only on initial media readiness. Seeking again after
          // every rebuffer causes backward jumps and unnecessary downloads.
          if (!resumeAppliedRef.current) {
            resumeAppliedRef.current = true;
            const saved = playbackTimeByUri.get(playbackIdentity) ?? 0;
            if (saved > 0.35 && (known <= 0 || saved < known - 0.4)) {
              try {
                player.currentTime = saved;
              } catch {
                // Initial seek is best effort; never block playback.
              }
            }
          }

          if (
            activeRef.current &&
            autoPlayRef.current &&
            !userPausedRef.current
          ) {
            try {
              player.play();
            } catch {
              // A released player can reject play during recycle.
            }
          }
        }
      },
    );

    const videoTrackSub = player.addListener(
      'videoTrackChange',
      (event: { videoTrack?: { size?: { width?: number; height?: number } } | null }) => {
        const width = Number(event.videoTrack?.size?.width ?? 0);
        const height = Number(event.videoTrack?.size?.height ?? 0);
        const ratio = width > 0 && height > 0 ? width / height : 0;
        if (Number.isFinite(ratio) && ratio > 0) setVideoAspectRatio(ratio);
      },
    );

    const playingSub = player.addListener(
      'playingChange',
      (event: { isPlaying?: boolean }) => {
        const isPlaying = Boolean(event?.isPlaying);
        playingRef.current = isPlaying;
        setPlaying(isPlaying);
        if (!isPlaying && posterTimerRef.current) {
          clearTimeout(posterTimerRef.current);
          posterTimerRef.current = null;
        }
        if (isPlaying && Platform.OS !== 'web' && !posterUri &&
            !getCommunityVideoPoster(uri) && !posterTimerRef.current) {
          // First decoded frame wins. Thumbnail extraction must never compete
          // with startup/visible playback or an offscreen cached video.
          posterTimerRef.current = setTimeout(() => {
            posterTimerRef.current = null;
            if (!activeRef.current || !playingRef.current ||
                getCommunityVideoPoster(uri) ||
                !beginCommunityVideoPosterGeneration(uri)) return;
            void Promise.resolve()
              .then(() => player.generateThumbnailsAsync(0.1, { maxWidth: 720, maxHeight: 720 }))
              .then(thumbnails => {
                const first = thumbnails?.[0];
                if (first) {
                  publishCommunityVideoPoster(uri, first);
                  void Promise.resolve()
                    .then(() => onPosterGenerated?.(first))
                    .catch(() => undefined);
                }
              })
              .catch(() => undefined)
              .finally(() => releaseCommunityVideoPosterGeneration(uri));
          }, 1500);
        }
        if (isPlaying) {
          setHasStartedPlayback(true);
          setAutoRecovering(false);
          if (recoveryDeadlineRef.current) {
            clearTimeout(recoveryDeadlineRef.current);
            recoveryDeadlineRef.current = null;
          }
        }
      },
    );

    const timeSub = player.addListener(
      'timeUpdate',
      (event: { currentTime?: number }) => {
        if(!activeRef.current)return;
        const next = Number(event?.currentTime ?? 0);
        playbackTimeByUri.set(playbackIdentity, next);
        // Keep the in-memory resume map bounded even across signed-URL churn.
        if (playbackTimeByUri.size > 120) {
          const oldest = playbackTimeByUri.keys().next().value;
          if (oldest) playbackTimeByUri.delete(oldest);
        }
        setCurrentTime(next);
        const known = Number(player.duration || 0);
        if (known > 0) setDuration(known);
      },
    );

    return () => {
      subscription.remove();
      videoTrackSub.remove();
      playingSub.remove();
      timeSub.remove();
      if (replayTimerRef.current) {
        clearTimeout(replayTimerRef.current);
        replayTimerRef.current = null;
      }
      if (recoveryDeadlineRef.current) {
        clearTimeout(recoveryDeadlineRef.current);
        recoveryDeadlineRef.current = null;
      }
      if (posterTimerRef.current) {
        clearTimeout(posterTimerRef.current);
        posterTimerRef.current = null;
      }
    };
  }, [player, uri, playbackIdentity]);

  useEffect(() => {
    if (!active) {
      if(!retainPaused)userPausedRef.current = false;
      if (posterTimerRef.current) {
        clearTimeout(posterTimerRef.current);
        posterTimerRef.current = null;
      }
      try {
        // Store the precise native position even with the slower inline clock.
        const pausedAt=Number(player.currentTime||0);
        if(pausedAt>0){
          playbackTimeByUri.set(playbackIdentity,pausedAt);
          if(playbackTimeByUri.size>120){
            const oldest=playbackTimeByUri.keys().next().value;
            if(oldest)playbackTimeByUri.delete(oldest);
          }
        }
        player.pause();
      } catch {
        // Released player.
      }
      return;
    }

    if (autoPlay && !userPausedRef.current) {
      try {
        player.play();
      } catch {
        // Autoplay can fail before the source is ready.
      }
    }
  }, [active, autoPlay, player, retainPaused, playbackIdentity]);

  useEffect(() => {
    return () => {
      if (centerTimerRef.current) {
        clearTimeout(centerTimerRef.current);
      }
    };
  }, []);

  function flashCenter(willPlay: boolean) {
    setShowCenter(true);
    if (centerTimerRef.current) {
      clearTimeout(centerTimerRef.current);
    }
    if (willPlay) {
      centerTimerRef.current = setTimeout(() => {
        setShowCenter(false);
      }, fullscreen ? 2600 : 700);
    }
  }

  function retryPlayback() {
    // A manual tap always does useful work, even after the automatic replay
    // limit was reached or a previous URL-renewal request failed.
    userPausedRef.current = false;
    errorReportedRef.current = false;
    replayAttemptsRef.current = 1;
    retryNotBeforeRef.current = Date.now() + 1_500;
    setAutoRecovering(true);
    setPlayerStatus('loading');
    if (recoveryDeadlineRef.current) clearTimeout(recoveryDeadlineRef.current);
    try {
      player.replay();
    } catch {
      errorReportedRef.current = true;
      setAutoRecovering(false);
      setPlayerStatus('error');
      playbackErrorHandlerRef.current?.();
      return;
    }
    recoveryDeadlineRef.current = setTimeout(() => {
      recoveryDeadlineRef.current = null;
      if (!activeRef.current || errorReportedRef.current ||
          playerStatusRef.current === 'readyToPlay') return;
      errorReportedRef.current = true;
      setAutoRecovering(false);
      setPlayerStatus('error');
      playbackErrorHandlerRef.current?.();
    }, 2_650);
  }

  function openInlineFullscreen() {
    // Preserve seamless playback from the inline player when the viewer mounts.
    if (!onOpenFullscreen || fullscreen) return;
    try {
      playbackTimeByUri.set(
        playbackIdentity,
        Number(player.currentTime || currentTime || 0),
      );
      player.pause();
    } catch {
      // The fullscreen viewer can still open and retry this same URI.
    }
    onOpenFullscreen();
  }

  function togglePlayback() {
    if (playing) {
      userPausedRef.current = true;
      try {
        player.pause();
      } catch {
        // Ignore.
      }
      flashCenter(false);
      return;
    }

    userPausedRef.current = false;
    try {
      player.play();
    } catch {
      // Ignore.
    }
    flashCenter(true);
  }

  function seekTo(locationX: number) {
    const known = Number(player.duration || duration || 0);
    if (known <= 0) return;
    const ratio = Math.min(
      1,
      Math.max(0, locationX / Math.max(barWidthRef.current, 1)),
    );
    const next = ratio * known;
    try {
      player.currentTime = next;
    } catch {
      return;
    }
    playbackTimeByUri.set(playbackIdentity, next);
    setCurrentTime(next);
  }

  const knownDuration = Math.max(
    duration,
    Number(expectedDurationSeconds ?? 0) || 0,
  );
  const progress =
    knownDuration > 0
      ? Math.min(1, Math.max(0, currentTime / knownDuration))
      : 0;
  // Do not confuse automatic initialization with a manual Play state.
  // Never display a center play badge over a clip that is still preparing.
  const centerVisible = firstFrameRendered && playerStatus !== 'error' &&
    (showCenter || (!playing && (userPausedRef.current ||
      (!autoPlay && active && !fullscreen && !onOpenFullscreen))));
  const chromeVisible = !fullscreen || !playing || showCenter;
  const frameHeight = !fullscreen && preserveAspectRatio && !fitFrame && videoAspectRatio && measuredWidth > 0
    ? communityVideoFrameHeight(measuredWidth, videoAspectRatio, height)
    : height;
  const clock = formatDuration(
    fullscreen
      ? currentTime
      : Math.max(0, knownDuration - currentTime),
  );

  return (
    <View
      style={[
        styles.wrap,
        edgeToEdge && styles.edgeToEdgeWrap,
        fullscreen && styles.fullscreenWrap,
        { height: frameHeight },
      ]}
      onLayout={event => {
        const nextWidth = Number(event.nativeEvent.layout.width ?? 0);
        if (nextWidth > 0 && Math.abs(nextWidth - measuredWidth) > 0.5) setMeasuredWidth(nextWidth);
      }}
    >
      <VideoView
        // Native playback controls are disabled. Route the Android touch to
        // our overlay so the video surface cannot swallow fullscreen taps.
        pointerEvents="none"
        player={player}
        style={styles.video}
        nativeControls={false}
        surfaceType="textureView"
        contentFit={fullscreen || (preserveAspectRatio && !fillFrame) ? 'contain' : 'cover'}
        onFirstFrameRender={() => {
          setFirstFrameRendered(true);
          setHasStartedPlayback(true);
        }}
        allowsPictureInPicture={false}
      />

      {/* Keep the Android video surface covered until its actual first decoded frame.
          The poster sits above this fallback; neither exposes a black texture flash. */}
      {!firstFrameRendered ? (
        <View pointerEvents="none" style={styles.firstFrameFallback} />
      ) : null}

      {(posterSource || posterUri) && !firstFrameRendered ? (
        <ExpoImage
          source={posterSource || { uri: posterUri! }}
          style={StyleSheet.absoluteFillObject}
          contentFit={fullscreen || (preserveAspectRatio && !fillFrame) ? 'contain' : 'cover'}
          cachePolicy="memory-disk"
          transition={120}
          pointerEvents="none"
        />
      ) : null}

      {showDelayedLoading ? (
        <View pointerEvents="none" style={[
          styles.bufferChip,
          fullscreen && { top: Math.max(viewerSafeInsets.top + 16, 68) },
        ]}>
          <Text style={styles.durationText}>
            {hasStartedPlayback ? 'Reconnecting…' : 'Preparing video…'}
          </Text>
        </View>
      ) : null}

      <VideoTapSurface
        fullscreen={fullscreen}
        onFullscreenSwipe={onFullscreenSwipe}
        accessibilityLabel={
          onOpenFullscreen && !fullscreen ? 'Open video full screen'
            : playing ? 'Pause video' : 'Play video'
        }
        onPress={onOpenFullscreen && !fullscreen ? openInlineFullscreen : togglePlayback}
      />

      {playerStatus === 'error' && !autoRecovering ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Retry video"
          onPress={retryPlayback}
          style={[
            styles.retryButton,
            fullscreen && { top: '42%' },
          ]}
        >
          <Text style={styles.retryText}>Retry video</Text>
        </Pressable>
      ) : null}

      {!fullscreen && (onOpenFullscreen || preserveAspectRatio) ? (
        <View pointerEvents="box-none" style={styles.videoFrameActions}>
          {preserveAspectRatio ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={fillFrame ? 'Fit full video inside frame' : 'Fill video frame, cropping edges'}
              onPress={() => setFillFrame(current => !current)}
              style={styles.fitChoice}
            >
              <MaterialCommunityIcons name={fillFrame ? 'arrow-collapse' : 'arrow-expand'} size={15} color="#FFFFFF" />
              <Text style={styles.fitChoiceText}>{fillFrame ? 'Fit' : 'Fill'}</Text>
            </Pressable>
          ) : null}
          {onOpenFullscreen ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open video full screen"
              onPress={openInlineFullscreen}
              style={styles.fitChoice}
            >
              <Text style={styles.fitChoiceText}>Full screen</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {centerVisible ? (
        <View pointerEvents="none" style={styles.centerButton}>
          <MaterialCommunityIcons
            name={playing ? 'pause' : 'play'}
            size={34}
            color="#FFFFFF"
          />
        </View>
      ) : null}

      {fullscreen && knownDuration > 0 ? (
        <View
          pointerEvents="none"
          style={styles.fullscreenDurationChip}
        >
          <Text style={styles.durationText}>
            {formatDuration(knownDuration)}
          </Text>
        </View>
      ) : null}

      {!fullscreen && chromeVisible && knownDuration > 0 ? (
        <View
          pointerEvents="none"
          style={[
            styles.timeChip,
            { bottom: controlsBottomInset + 64 },
          ]}
        >
          <Text style={styles.durationText}>
            {clock}
          </Text>
        </View>
      ) : null}

      {fullscreen ? null : (
      <View
        pointerEvents="box-none"
        style={[
          styles.bottomChrome,
          { bottom: controlsBottomInset },
        ]}
      >
        {chromeVisible ? (
          <View style={styles.cornerRow}>
            <View />

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                soundOn ? 'Turn sound off' : 'Turn sound on'
              }
              onPress={() => setSessionSound(!soundOn)}
              style={styles.roundButton}
            >
              <MaterialCommunityIcons
                name={soundOn ? 'volume-high' : 'volume-off'}
                size={20}
                color="#FFFFFF"
              />
            </Pressable>
          </View>
        ) : (
          <View />
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Seek video"
          onPress={(event) => {
            seekTo(event.nativeEvent.locationX);
          }}
          onLayout={(event) => {
            barWidthRef.current = event.nativeEvent.layout.width;
          }}
          style={styles.seekHit}
        >
          <View style={styles.seekTrack}>
            <View
              style={[
                styles.seekFill,
                { width: `${Math.round(progress * 1000) / 10}%` },
              ]}
            />
          </View>
        </Pressable>
      </View>
      )}
    </View>
  );
}

function formatDuration(
  seconds: number,
) {
  const total =
    Math.max(
      0,
      Math.round(
        Number(seconds) || 0,
      ),
    );

  const minutes =
    Math.floor(total / 60);

  const rest =
    total % 60;

  return `${minutes}:${String(
    rest,
  ).padStart(2, '0')}`;
}

const styles =
  StyleSheet.create({
    wrap: {
      width: '100%',
      borderRadius: 14,
      overflow: 'hidden',
      backgroundColor: '#111',
      marginTop: 12,
    },

    edgeToEdgeWrap: {
      marginTop: 0,
      borderRadius: 0,
    },

    fullscreenWrap: {
      marginTop: 0,
      borderRadius: 0,
    },

    video: {
      width: '100%',
      height: '100%',
    },

    videoFrameActions: {
      position: 'absolute',
      top: 10,
      right: 10,
      zIndex: 3,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    fitChoice: {
      minHeight: 42,
      paddingHorizontal: 9,
      flexDirection: 'row',
      gap: 5,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(0,0,0,0.60)',
    },
    fitChoiceText: {
      color: '#FFFFFF',
      fontWeight: '800',
      fontSize: 11,
    },

    firstFrameFallback: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: '#172822',
    },
    inactiveVideo: {
      width: '100%',
      height: '100%',
      backgroundColor: '#172822',
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 28,
    },
    posterScrim: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: 'rgba(0,0,0,0.22)',
    },
    posterPlayBadge: {
      width: 68,
      height: 68,
      borderRadius: 34,
      textAlign: 'center',
      textAlignVertical: 'center',
      overflow: 'hidden',
      backgroundColor: 'rgba(0,0,0,0.62)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.72)',
    },
    inactiveLabel: {
      color: '#FFFFFF',
      fontSize: 15,
      fontWeight: '700',
      marginTop: 8,
      textAlign: 'center',
    },
    inactiveHint: {
      color: '#B7D0CD',
      fontSize: 12,
      marginTop: 4,
      textAlign: 'center',
    },

    tapLayer: {
      ...StyleSheet.absoluteFillObject,
      zIndex: 1,
    },

    centerButton: {
      position: 'absolute',
      left: '50%',
      marginLeft: -32,
      top: '42%',
      width: 64,
      height: 64,
      borderRadius: 32,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(0,0,0,0.45)',
    },

    bottomChrome: {
      position: 'absolute',
      left: 0,
      right: 0,
    },

    seekHit: {
      height: 18,
      justifyContent: 'flex-end',
    },

    seekTrack: {
      height: 3,
      backgroundColor: 'rgba(255,255,255,0.35)',
    },

    seekFill: {
      height: 3,
      backgroundColor: '#FFFFFF',
    },

    cornerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 8,
      paddingBottom: 6,
    },

    roundButton: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(0,0,0,0.55)',
    },

    timeChip: {
      position: 'absolute',
      left: 10,
      borderRadius: 8,
      backgroundColor: 'rgba(0,0,0,0.68)',
      paddingHorizontal: 7,
      paddingVertical: 4,
    },

    fullscreenButton: {
      position: 'absolute',
      right: 10,
      bottom: 10,
      width: 42,
      height: 42,
      borderRadius: 21,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(0,0,0,0.62)',
    },

    fullscreenDurationChip: {
      position: 'absolute',
      left: 12,
      top: 56,
      borderRadius: 8,
      backgroundColor: 'rgba(0,0,0,0.68)',
      paddingHorizontal: 7,
      paddingVertical: 4,
    },

    durationChip: {
      position: 'absolute',
      right: 10,
      top: 10,
      borderRadius: 8,
      backgroundColor:
        'rgba(0,0,0,0.68)',
      paddingHorizontal: 7,
      paddingVertical: 4,
    },

    durationText: {
      color: '#FFFFFF',
      fontSize: 11,
      fontWeight: '800',
    },

    retryButton: {
      position: 'absolute',
      top: '43%',
      alignSelf: 'center',
      zIndex: 4,
      minHeight: 44,
      paddingHorizontal: 18,
      borderRadius: 24,
      backgroundColor: 'rgba(0,0,0,0.82)',
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.45)',
    },
    retryText: {
      color: '#FFFFFF',
      fontSize: 14,
      fontWeight: '700',
    },
    bufferChip: {
      position: 'absolute',
      left: 10,
      top: 10,
      borderRadius: 8,
      backgroundColor: 'rgba(0,0,0,0.68)',
      paddingHorizontal: 7,
      paddingVertical: 4,
    },
  });
