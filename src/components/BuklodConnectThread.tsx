/* PATCH_186J_R2_SINGLE_SHARED_POST_PHOTO */
/* PATCH_185A_R5_DIRECT_THREAD_LOADING_SAFE: existing direct guard retained */
/* PATCH_180A_R7_EXACT_CHAT_BODY_MOJIBAKE */
﻿import { ensureBuklodStreamVideoClient } from '@/lib/buklodStreamVideoClient';
import {
  buildBuklodPersonalCallId,
  formatBuklodCallStartError,
} from '@/lib/buklodStreamCall';
import {
  restoreActiveNonPttCallIfAny,
} from '@/lib/buklodActiveNonPttCall';
import { repairMojibakeText } from '@/lib/repairMojibakeText';
import { resolvePersonDisplayName } from '@/lib/buklodPersonDisplay';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useConnectComposerKeyboardInset } from '@/lib/useConnectComposerKeyboardInset';
import {
  isBuklodScopedWorkspacePath,
  normalizeBuklodPathname,
  useBuklodPersistentNavOccupiedHeight,
} from '@/lib/buklodSafeArea';
import BuklodScopeCallLauncher from '@/components/BuklodScopeCallLauncher';
import { withBuklodTimeout } from '@/lib/buklodAsyncTimeout';
import { isLocationWallShare } from '@/lib/connectLocationRooms';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  ActivityIndicator,
  Alert,
  AppState,
  FlatList,
  Modal,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

import {
  MaterialCommunityIcons,
} from '@expo/vector-icons';

import {
  router,
  useFocusEffect,
  usePathname,
} from 'expo-router';

import {
  Image as ExpoImage,
} from 'expo-image';
import * as Clipboard from 'expo-clipboard';
import { supabase } from '@/lib/supabase';
import { notifyConnectRead } from '@/lib/connectReadSync';
import { latestVisibleConnectReadReceipt } from '@/lib/connectReadReceiptIdentity.mjs';
import { requestConnectReadReceipt,queueConnectReadReceipt } from '@/lib/connectReadReceipt';
import { makeConnectLocalId, connectServerId, insertConnectMessage, type ConnectSendReceipt } from '@/lib/connectSendReceipt';
import { readConnectTextOutbox, getConnectTextOutboxRow, storeConnectTextOutbox, runConnectTextOutboxDrain, focusConnectOutboxRoom, subscribeConnectOutboxReceipt, type ConnectTextOutboxRow } from '@/lib/connectTextOutbox';
import { notifyConnectInboxChanged } from '@/lib/connectInboxSignal';
import { stageConnectMedia, queuedMediaPreview, sendConnectQueuedMessage, removeConnectQueuedMessage } from '@/lib/connectQueuedMedia';
import { isBuklodConnectStandalone } from '@/lib/buklodConnectStandalone';
import { connectOutboxFailure, connectOutboxRetryDelay } from '@/lib/connectOutboxRetry.mjs';
import { connectCachedPhotoKey } from '@/lib/connectCachedPhoto.mjs';
import { playBuklodCue, setBuklodActiveMessageThread } from '@/lib/buklodSounds';
import { getOfflineCache, setOfflineCache } from '@/lib/offlineCache';
import { useNetwork } from '@/providers/NetworkProvider';

import {
  useAuth,
} from '@/providers/AuthProvider';

import {
  type ConnectThemeRoles,
} from '@/lib/connectTheme';
import {
  ConnectThemeProvider,
  useConnectTheme,
} from '@/providers/ConnectThemeProvider';
import {
  ChatBackgroundProvider,
} from '@/providers/ChatBackgroundProvider';
import { ConnectComposer } from '@/components/connect/ConnectComposer';
import { ConnectComposerPicker } from '@/components/connect/ConnectComposerPicker';
import BuklodContentReportSheet from '@/components/BuklodContentReportSheet';
import ConnectSafetyMenu from '@/components/connect/ConnectSafetyMenu';
import { readConnectSafety, type ConnectSafetyState } from '@/lib/connectSafety';
import { ConnectMessageActionSheet, type ConnectMessageActionAnchor } from '@/components/connect/ConnectMessageActionSheet';
import { ConnectMessageBubble } from '@/components/connect/ConnectMessageBubble';
import { ConnectPressable } from '@/components/connect/ConnectPressable';
import { ConnectThreadBackground } from '@/components/connect/ConnectThreadBackground';
import { ConnectThemeSelectorButton } from '@/components/connect/ConnectThemeSelector';
import { ConnectThreadHeader } from '@/components/connect/ConnectThreadHeader';
import { ConnectThreadLibrary } from '@/components/connect/ConnectThreadLibrary';
import { HIBLA, hiblaCalendarDay, hiblaDayHeading } from '@/lib/connectHibla';
import {
  type ConnectPickedFile,
  encodeConnectAlbumBody,
  formatConnectBytes,
  formatConnectTimestamp,
  getConnectMessageImagePaths,
  isConnectStoragePath,
  openConnectAttachment,
  parseConnectAlbumBody,
  pickConnectFile,
  pickConnectPhotos,
  uploadConnectFile,
} from '@/lib/buklodConnect';
import {
  setConnectMessageReaction,
} from '@/lib/buklodConnectSetReaction';
import {
  CONNECT_MESSAGE_REACTIONS,
  CONNECT_MESSAGE_REACTION_KEYS,
  emptyConnectMessageReactionCounts,
  type ConnectMessageReactionKey,
} from '@/lib/buklodConnectMessageReactions';
import {
  CONNECT_GIF_CATALOG,
  downloadConnectCatalogGif,
} from '@/lib/buklodConnectGifCatalog';
import {
  buildConnectReplyBody,
  CONNECT_DELETED_BODY,
  getConnectForwardText,
  getConnectMessageCopyText,
  getConnectMessagePreview,
  isConnectDeletedMessage,
  clearHiddenConnectMessageIds,
  loadHiddenConnectMessageIds,
  parseConnectReplyBody,
  saveHiddenConnectMessageIds,
} from '@/lib/connectMessageActions';
import {
  fetchDirectConnectHistoryPage,
  fetchScopeConnectHistoryPage,
} from '@/lib/buklodConnectMessageHistory';
import {
  CONNECT_LOAD_OLDER_PX,
  CONNECT_NEAR_BOTTOM_PX,
  connectBubbleGrouping,
  connectPhotoSlots,
  connectScrollAction,
  connectFollowingLatest,
  connectOlderPrependScrollOffset,
  connectSignedUrlNeedsRefresh,
  connectThreadSessionKey,
  connectComposerDockBottom,
  mergeConnectServerMessages,
  readersForMessageWindow,
  roomCursorCoversMessage,
  shouldAdvanceConnectReadCursor,
  type ConnectReadCursorReason,
  type ConnectScopeReader,
} from '@/lib/connectChatWindow';
import {
  fetchScopeConnectReaders,
} from '@/lib/connectScopeReaders';
import {
  FLATLIST_TUNING,
} from '@/lib/performanceInstrumentation';
import {
  SCALE_LIMITS,
} from '@/lib/performanceScale';
import { acquireSharedRealtimeSubscription } from '@/lib/performance';
import { BuklodPhotoEditor } from '@/components/BuklodPhotoEditor';
import { ConnectPhotoViewer } from '@/components/connect/ConnectPhotoViewer';
/* PATCH_186B_PHOTO_EDITOR_IMPORT */

/* PATCH_167L_R5_COMPACT_INLINE_REACTION_DRAWER */
/* PATCH_167L_R9_ATTACHED_EMOJI_ONLY_REACTION */

type Props = {
  mode:
    | 'direct'
    | 'scope';
  containerId: string;
  focusMessageId?: string | null;
  initialTitle?: string;
  initialSubtitle?: string;
  initialScopeType?: string;
  initialOtherUserId?: string;
  pendingTargetUserId?: string;
  onBackOverride?: () => void;
};

/* PATCH_173E_R3_SHARED_POST_RECEIVER
 *
 * Shared posts arrive through the SAME canonical direct/scope
 * message tables. This helper keeps the payload readable even
 * before any richer card UI is mounted.
 */
function cleanSharedPostBody(
  value: string,
): string {
  return String(
    value ??
      '',
  ).replace(
    /^\[\[BUKLOD_SHARED_POST:[0-9a-f-]{36}\]\]\s*/i,
    '',
  );
}


/* PATCH_185A_R5_SHARED_POST_PHOTO_PREVIEW */
function getBuklodSharedPostId185AR5(
  value: string | null | undefined,
): string | null {
  const match = String(value ?? '').match(
    /\[\[BUKLOD_SHARED_POST:([0-9a-f-]{36})\]\]/i,
  );

  return match?.[1] ?? null;
}

function BuklodSharedPostPhotoPreview185AR5({
  body,
}: {
  body: string;
}) {
  const { theme } = useConnectTheme();
  const postId =
    getBuklodSharedPostId185AR5(body);

  const [
    mediaUrl,
    setMediaUrl,
  ] =
    useState<string | null>(null);

  useEffect(() => {
    let active = true;

    setMediaUrl(null);

    if (!postId) {
      return () => {
        active = false;
      };
    }

    void (async () => {
      try {
        const {
          data: post,
          error: postError,
        } =
          await (supabase as any)
            .from('community_posts')
            .select('id,media_path')
            .eq('id', postId)
            .maybeSingle();

        if (
          !active ||
          postError ||
          !post?.media_path
        ) {
          return;
        }

        const {
          data: signed,
          error: signedError,
        } =
          await supabase.storage
            .from('community-media')
            .createSignedUrl(
              String(post.media_path),
              3600,
            );

        if (
          active &&
          !signedError &&
          signed?.signedUrl
        ) {
          setMediaUrl(signed.signedUrl);
        }
      }
      catch {
        /* Shared text remains usable if preview lookup fails. */
      }
    })();

    return () => {
      active = false;
    };
  }, [postId]);

  if (!postId) {
    return null;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Open shared BUKLOD post"
      onPress={() =>
        router.push(
          `/post/${postId}` as any,
        )
      }
      style={{
        width:210,
        maxWidth:'100%',
        minHeight:58,
        marginBottom:7,
        borderRadius:12,
        overflow:'hidden',
        backgroundColor: theme.surface,
      }}
    >
      {mediaUrl ? (
        <ExpoImage
          source={{ uri: mediaUrl }}
          style={{
            width:'100%',
            height:112,
          }}
          contentFit="cover"
          transition={100}
          cachePolicy="memory-disk"
        />
      ) : (
        <View
          style={{
            minHeight:58,
            paddingHorizontal:12,
            flexDirection:'row',
            alignItems:'center',
            gap:8,
          }}
        >
          <MaterialCommunityIcons
            name="image-outline"
            size={20}
            color={theme.accent}
          />
          <Text
            style={{
              flex:1,
              color:theme.accent,
              fontSize:11,
              fontWeight:'800',
            }}
          >
            Shared BUKLOD post
          </Text>
        </View>
      )}
    </Pressable>
  );
}

type ComposerPhoto = ConnectPickedFile & {
  id: string;
  storagePath?: string | null;
  storageMeta?: {
    path: string;
    name: string;
    mimeType: string;
    size: number;
  } | null;
  uploadState?: 'pending' | 'uploading' | 'uploaded' | 'failed';
};

type Message = {
  id: string;
  sender_id: string;
  sender_name?: string | null;
  body: string;
  attachment_path?: string | null;
  attachment_name?: string | null;
  attachment_mime?: string | null;
  attachment_size?: number | null;
  created_at: string;
  deleted_at?: string | null;
  delivery_state?:
    | 'pending'
    | 'sent'
    | 'not_sent';
  pending_album?: ComposerPhoto[] | null;
  pending_file?: ConnectPickedFile | null;
  pending_file_upload?: ComposerPhoto['storageMeta'];
  outbox_text?: boolean;
};

type ReactionKey = ConnectMessageReactionKey;

type ReactionSummary = {
  counts: Record<
    ReactionKey,
    number
  >;
  mine:
    | ReactionKey
    | null;
};

const REACTIONS = CONNECT_MESSAGE_REACTIONS;
const REACTION_KEYS = CONNECT_MESSAGE_REACTION_KEYS;

function emptyCounts() {
  return emptyConnectMessageReactionCounts();
}


/* PATCH_172A_MODERN_PERSONAL_REACTIONS */
type ComposerPickerTab =
  | 'emoji'
  | 'gif'
  | 'avatar';

const QUICK_SEND_EMOJIS = [
  '\u{1F44D}',
  '\u2764\uFE0F',
  '\u{1F602}',
  '\u{1F64F}',
  '\u{1F389}',
  '\u{1F60D}',
  '\u{1F62E}',
  '\u{1F622}',
] as const;

const EXTENDED_SEND_EMOJIS = [
  '\u{1F600}','\u{1F603}','\u{1F604}','\u{1F601}',
  '\u{1F606}','\u{1F605}','\u{1F923}','\u{1F602}',
  '\u{1F642}','\u{1F643}','\u{1FAE0}','\u{1F609}',
  '\u{1F60A}','\u{1F607}','\u{1F970}','\u{1F60D}',
  '\u{1F929}','\u{1F618}','\u{1F617}','\u{1F61A}',
  '\u{1F60B}','\u{1F61B}','\u{1F61C}','\u{1F92A}',
  '\u{1F914}','\u{1FAE1}','\u{1F910}','\u{1F928}',
  '\u{1F610}','\u{1F611}','\u{1F636}','\u{1FAE5}',
  '\u{1F60F}','\u{1F612}','\u{1F644}','\u{1F62C}',
  '\u{1F925}','\u{1F60C}','\u{1F614}','\u{1F62A}',
  '\u{1F924}','\u{1F634}','\u{1F637}','\u{1F912}',
  '\u{1F915}','\u{1F922}','\u{1F92E}','\u{1F975}',
  '\u{1F976}','\u{1F974}','\u{1F635}','\u{1FAE8}',
  '\u{1F920}','\u{1F973}','\u{1F978}','\u{1F60E}',
  '\u{1F913}','\u{1F9D0}','\u{1F615}','\u{1FAE4}',
  '\u{1F61F}','\u{1F641}','\u2639\uFE0F','\u{1F62E}',
  '\u{1F632}','\u{1F633}','\u{1F97A}','\u{1F626}',
  '\u{1F627}','\u{1F628}','\u{1F630}','\u{1F625}',
  '\u{1F622}','\u{1F62D}','\u{1F631}','\u{1F616}',
  '\u{1F623}','\u{1F61E}','\u{1F613}','\u{1F629}',
  '\u{1F624}','\u{1F621}','\u{1F620}','\u{1F92C}',
  '\u{1F608}','\u{1F47F}','\u{1F480}','\u{1F4A9}',
  '\u{1F44D}','\u{1F44E}','\u{1F44F}','\u{1F64C}',
  '\u{1F450}','\u{1F932}','\u{1F91D}','\u{1F64F}',
  '\u{1F4AA}','\u{1F44C}','\u270C\uFE0F','\u{1F91E}',
  '\u{1F91F}','\u{1F918}','\u{1F919}','\u{1F448}',
  '\u{1F449}','\u{1F446}','\u{1F447}','\u261D\uFE0F',
  '\u{1F590}\uFE0F','\u{1F44B}','\u{1F91A}','\u{1F596}',
  '\u2764\uFE0F','\u{1F9E1}','\u{1F49B}','\u{1F49A}',
  '\u{1F499}','\u{1F49C}','\u{1F90E}','\u{1F5A4}',
  '\u{1F90D}','\u{1FA77}','\u{1FA75}','\u{1FA76}',
  '\u{1F494}','\u2763\uFE0F','\u{1F495}','\u{1F49E}',
  '\u{1F493}','\u{1F497}','\u{1F496}','\u{1F498}',
  '\u{1F49D}','\u{1F49F}','\u{1F389}','\u{1F38A}',
  '\u{1F381}','\u{1F525}','\u2728','\u{1F31F}',
  '\u{1F4AF}','\u2705','\u{1F4A5}','\u{1F4AB}',
] as const;

const AVATAR_SEND_REACTIONS = [
  { key: 'love', emoji: '\u2764\uFE0F', label: 'Love' },
  { key: 'laugh', emoji: '\u{1F602}', label: 'Laugh' },
  { key: 'pray', emoji: '\u{1F64F}', label: 'Pray' },
  { key: 'yes', emoji: '\u{1F44D}', label: 'Yes' },
  { key: 'celebrate', emoji: '\u{1F389}', label: 'Celebrate' },
  { key: 'wow', emoji: '\u{1F62E}', label: 'Wow' },
  { key: 'sad', emoji: '\u{1F622}', label: 'Sad' },
  { key: 'with_you', emoji: '\u{1F91D}', label: 'With you' },
] as const;

const AVATAR_REACTION_PREFIX =
  '[[BUKLOD_AVATAR_REACTION:';

function parseAvatarReaction(
  body: string
) {
  const match =
    /^\[\[BUKLOD_AVATAR_REACTION:([a-z_]+)\]\]$/
      .exec(
        String(body ?? '')
          .trim()
      );

  if (!match) {
    return null;
  }

  return (
    AVATAR_SEND_REACTIONS.find(
      item =>
        item.key ===
        match[1]
    ) ??
    null
  );
}

/* PATCH_180A_R6_THREAD_MOJIBAKE */
function repairBuklodMessageText(
  value: string | null | undefined
) {
  const input =
    String(value ?? '');

  if (
    !/[\u00C2\u00C3\u00E2\u00F0\u00EF]/.test(
      input
    )
  ) {
    return input;
  }

  const cp1252:
    Record<number, number> = {
      0x20AC: 0x80,
      0x201A: 0x82,
      0x0192: 0x83,
      0x201E: 0x84,
      0x2026: 0x85,
      0x2020: 0x86,
      0x2021: 0x87,
      0x02C6: 0x88,
      0x2030: 0x89,
      0x0160: 0x8A,
      0x2039: 0x8B,
      0x0152: 0x8C,
      0x017D: 0x8E,
      0x2018: 0x91,
      0x2019: 0x92,
      0x201C: 0x93,
      0x201D: 0x94,
      0x2022: 0x95,
      0x2013: 0x96,
      0x2014: 0x97,
      0x02DC: 0x98,
      0x2122: 0x99,
      0x0161: 0x9A,
      0x203A: 0x9B,
      0x0153: 0x9C,
      0x017E: 0x9E,
      0x0178: 0x9F,
    };

  const suspectCount =
    (text: string) =>
      (
        text.match(
          /[\u00C2\u00C3\u00E2\u00F0\u00EF]/g
        ) || []
      ).length;

  return input.replace(
    /[\x00-\xFF\u20AC\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u017D\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u017E\u0178]+/g,
    run => {
      if (
        !/[\u00C2\u00C3\u00E2\u00F0\u00EF]/.test(
          run
        )
      ) {
        return run;
      }

      const bytes: number[] = [];

      for (const char of run) {
        const code =
          char.codePointAt(0) ?? 0;

        if (code <= 0xFF) {
          bytes.push(code);
          continue;
        }

        const mapped =
          cp1252[code];

        if (
          typeof mapped !==
          'number'
        ) {
          return run;
        }

        bytes.push(mapped);
      }

      try {
        const encoded =
          bytes
            .map(
              byte =>
                '%' +
                byte
                  .toString(16)
                  .padStart(2, '0')
            )
            .join('');

        const decoded =
          decodeURIComponent(
            encoded
          );

        return (
          suspectCount(decoded) <
          suspectCount(run)
        )
          ? decoded
          : run;
      }
      catch {
        return run;
      }
    }
  );
}

function BuklodConnectThreadInner({
  mode,
  containerId,
  focusMessageId,
  initialTitle,
  initialSubtitle,
  initialScopeType,
  initialOtherUserId,
  pendingTargetUserId,
  onBackOverride,
}: Props) {
  // Web dock closes in-place on navigation, lookup failure and Back.
  // Keep the override in a ref so pending RPCs do not restart on re-renders.
  const dockBackRef = useRef(onBackOverride);
  dockBackRef.current = onBackOverride;
  const leaveThread = useCallback(() => {
    if (dockBackRef.current) dockBackRef.current();
    else router.back();
  }, []);

  /* PATCH_169G_CONNECT_SAFE_INSETS */
  const insets =
    useSafeAreaInsets();
  const pathname = usePathname();
  const { width: viewportWidth } = useWindowDimensions();
  const navOccupied =
    useBuklodPersistentNavOccupiedHeight();
  const threadBodyRef =
    useRef<View | null>(null);
  const {
    composerBottom,
    keyboardVisible,
    resyncComposerInset,
  } = useConnectComposerKeyboardInset(threadBodyRef);
  /*
   * Public Connect routes no longer render/reserve the old persistent nav pane,
   * but useBuklodPersistentNavOccupiedHeight can still report height there.
   * Dock the write-message row above the phone/system nav instead of hiding under it.
   */
  // Public navigation is outside the thread viewport; avoid duplicate safe-area clearance.
  const shellReservesPersistentNav =
    navOccupied > 0 &&
    !isBuklodScopedWorkspacePath(pathname) &&
    !normalizeBuklodPathname(pathname).startsWith('/connect/personal/') &&
    !normalizeBuklodPathname(pathname).startsWith('/connect/community/');
  // On wide web Cluster/Org pages the desktop center column already
  // provides the bottom gutter. Do not lift Write Message by another 20px.
  // Keep native, phone-web and personal-thread keyboard safe areas unchanged.
  const scopedDesktopComposer =
    Platform.OS === 'web' &&
    viewportWidth >= 1200 &&
    mode === 'scope' &&
    isBuklodScopedWorkspacePath(pathname);
  const phoneNavClearance = shellReservesPersistentNav
    ? 0
    : scopedDesktopComposer
      ? 8
      : Math.max(insets.bottom, 8) + 12;
  // The IME replaces the phone-navigation clearance, it does not add to it.
  // In particular an embedded Cluster/Org thread can already be resized by
  // Android and must not float a second safe-area gap above the keyboard.
  const composerDockBottom = connectComposerDockBottom(
    keyboardVisible,
    composerBottom,
    phoneNavClearance
  );
  // Adapt to expanded input, reply banners and attachment previews.
  const [composerMeasuredHeight, setComposerMeasuredHeight] = useState(64);

  const { theme } = useConnectTheme();
  const styles = useMemo(
    () => createThreadStyles(theme),
    [theme]
  );

  const {
    profile, session: authSession,
  } =
    useAuth();
  const localAuthIdRef = useRef(authSession?.user.id);
  localAuthIdRef.current = authSession?.user.id;

  const profileId =
    (profile as any)?.id as
      | string
      | undefined;

  const [
    resolvedContainerId,
    setResolvedContainerId,
  ] = useState(containerId);

  const effectiveContainerId =
    resolvedContainerId || containerId;

  // Read cursors require a visible room, not merely a mounted chat screen.
  const roomReadFocusedRef = useRef(false);
  useFocusEffect(useCallback(() => {
    roomReadFocusedRef.current = !!effectiveContainerId;
    if (!effectiveContainerId) {
      return () => { roomReadFocusedRef.current = false; };
    }
    setBuklodActiveMessageThread(effectiveContainerId);
    return () => {
      roomReadFocusedRef.current = false;
      setBuklodActiveMessageThread(null);
    };
  }, [effectiveContainerId]));

  /* BUKLOD_OFFLINE_R2_CONNECT_THREAD */
  const { online } =
    useNetwork();
  const [title, setTitle] =
    useState(initialTitle || 'Connect');

  const [subtitle, setSubtitle] =
    useState(initialSubtitle || '');
  const [roomScopeType, setRoomScopeType] = useState(initialScopeType || '');
  const isLocationRoom = mode === 'scope' && roomScopeType === 'LOCAL';

  const [
    otherUserId,
    setOtherUserId,
  ] =
    useState<
      string | null
    >(initialOtherUserId ?? null);

  const [safetyState,setSafetyState] = useState<ConnectSafetyState|null>(null);
  const [reportTarget,setReportTarget] = useState<{type:string;id:string}|null>(null);

    /* PATCH_171E_DIRECT_CALLS_NO_LEGACY_ROUTE */

  const [
    directCallStarting,
    setDirectCallStarting,
  ] =
    useState<
      'audio'
      | 'video'
      | null
    >(null);

  // Global call lifecycle owns the single truthful call outcome.

  const startDirectCall =
    useCallback(
      async (
        callMode:
          | 'audio'
          | 'video'
      ) => {
      /* PATCH_179F_DIRECT_CALL_ALWAYS_AVAILABLE */
        if (
          directCallStarting !==
          null
        ) {
          return;
        }

        if (
          mode !== 'direct'
        ) {
          return;
        }

        if (
          !profileId ||
          !otherUserId ||
          !effectiveContainerId
        ) {
          Alert.alert(
            'Call',
            'The personal conversation is still loading.'
          );
          return;
        }

        

        setDirectCallStarting(
          callMode
        );

        try {
          /* PATCH_175A_R2_DIRECT_CALL_CLIENT_READY */
          // UI guard only; provider-side incoming call enforcement is a separate release gate.
          if (!(await readConnectSafety(otherUserId)).contact_allowed) { Alert.alert('Call unavailable','Direct contact is unavailable.'); return; }
          const callClient = await ensureBuklodStreamVideoClient();

          /*
           * If any normal BUKLOD call is already live,
           * the Call button is a "return to call" action.
           * Never mint a second ringing call while one is active.
           */
          if (
            restoreActiveNonPttCallIfAny(
              callClient.state.calls
            )
          ) {
            return;
          }

          const callId =
            buildBuklodPersonalCallId(
              effectiveContainerId
            );

          const call =
            callClient.call(
              'default',
              callId
            );

          const isVideo =
            callMode ===
            'video';

          await call.getOrCreate({
            ring: true,
            video:
              isVideo,

            data: {
              members: [
                {
                  user_id:
                    profileId,
                },
                {
                  user_id:
                    otherUserId,
                },
              ],

              custom: {
                buklod_call_scope:
                  'PERSONAL',

                buklod_call_mode:
                  callMode,

                buklod_thread_id:
                  effectiveContainerId,

                buklod_call_title:
                  title ||
                  'BUKLOD Connect',
              },

              settings_override: {
        audio: {
          mic_default_on: true,
          default_device: 'speaker',
        },

        ...(isVideo
          ? {
              video: {
                camera_default_on: true,
                target_resolution: {
                  width: 1280,
                  height: 720,
                  bitrate: 1500000,
                },
              },
            }
          : {}),

        ring: {
          auto_cancel_timeout_ms: 45000,
          incoming_call_timeout_ms: 30000,
        },
      },
            },
          });

          /*
           * IMPORTANT:
           * No router.push here.
           *
           * RingingCalls is globally mounted by
           * StreamVideoProvider and handles the
           * outgoing/incoming call interface.
           *
           * A call must NEVER create/open another
           * message conversation screen.
           */
        }
        catch (
          error: any
        ) {
          console.warn(
            'BUKLOD direct call:',
            error
          );

          Alert.alert(
            callMode ===
            'video'
              ? 'Video Call'
              : 'Audio Call',

            formatBuklodCallStartError(
              error
            )
          );
        }
        finally {
          setDirectCallStarting(
            null
          );
        }
      },
      [
        effectiveContainerId,
        directCallStarting,
        mode,
        otherUserId,
        profileId,
        title,
      ]
    );

const [
    messages,
    setMessages,
  ] =
    useState<Message[]>([]);

  const [
    reactions,
    setReactions,
  ] =
    useState<
      Record<
        string,
        ReactionSummary
      >
    >({});
  const messageReactionBusyRef=useRef(new Set<string>());
  const reactionReadSeqRef=useRef(0);

  const [draft, setDraft] =
    useState('');

  const composerInputRef =
    useRef<TextInput | null>(
      null
    );

  const [
    composerPickerOpen,
    setComposerPickerOpen,
  ] =
    useState(false);

  const [
    composerPickerTab,
    setComposerPickerTab,
  ] =
    useState<ComposerPickerTab>(
      'emoji'
    );

  const [
    directPeerReadAt,
    setDirectPeerReadAt,
  ] =
    useState<string | null>(
      null
    );

  const [
    scopeReaders,
    setScopeReaders,
  ] = useState<ConnectScopeReader[]>([]);
  const [scopeReadersAvailable, setScopeReadersAvailable] = useState(false);

  const [
    seenDetail,
    setSeenDetail,
  ] = useState<{ messageId: string; readers: ConnectScopeReader[]; available: boolean } | null>(null);

  const [
    hasOlder,
    setHasOlder,
  ] = useState(false);

  const [
    loadingOlder,
    setLoadingOlder,
  ] = useState(false);

  const [
    listAnchored,
    setListAnchored,
  ] = useState(false);
  const [historyLoadError, setHistoryLoadError] =
    useState<string | null>(null);

  const [
    awayFromLatest,
    setAwayFromLatest,
  ] = useState(false);

  const [
    newWhileAway,
    setNewWhileAway,
  ] = useState(0);

  const [
    failedAttachmentPaths,
    setFailedAttachmentPaths,
  ] = useState<Record<string, boolean>>({});

  const [
    attachmentUrls,
    setAttachmentUrls,
  ] =
    useState<
      Record<string, string>
    >({});

  const [file, setFile] =
    useState<
      ConnectPickedFile | null
    >(null);

  const [
    photos,
    setPhotos,
  ] =
    useState<ComposerPhoto[]>([]);

  /* PATCH_186B_PHOTO_EDITOR_CONNECT_STATE */
  const [
    photoEditorSource,
    setPhotoEditorSource,
  ] = useState<ConnectPickedFile | null>(null);

  const [
    photoEditorTargetId,
    setPhotoEditorTargetId,
  ] = useState<string | null>(null);

  const [
    photoViewer,
    setPhotoViewer,
  ] = useState<{
    uris: string[];
    index: number;
  } | null>(null);

  const [
    uploadingAttachment,
    setUploadingAttachment,
  ] = useState(false);

  const inflightTextSendsRef =
    useRef(new Set<string>());

  const sendInFlightRef =
    useRef(false);
  const retriedMessageIdsRef = useRef(new Set<string>());

  const draftRef =
    useRef(draft);

  const fileRef =
    useRef(file);
  const photosRef =
    useRef(photos);

  draftRef.current = draft;
  fileRef.current = file;
  photosRef.current = photos;

  useEffect(() => {
    if (containerId) {
      setResolvedContainerId(containerId);
    }
  }, [containerId]);

  useEffect(() => {
    if (
      !pendingTargetUserId ||
      containerId
    ) {
      return;
    }

    let active = true;

    void (async () => {
      const result =
        await (supabase as any).rpc(
          'buklod_connect_get_or_create_direct_thread',
          {
            _target_user_id:
              pendingTargetUserId,
          }
        );

      if (!active) {
        return;
      }

      if (result.error) {
        Alert.alert(
          'Connect',
          result.error.message
        );
        leaveThread();
        return;
      }

      const raw = Array.isArray(result.data)
        ? result.data[0]
        : result.data;
      const threadId =
        typeof raw === 'string'
          ? raw
          : raw?.thread_id ?? raw?.id;

      if (!threadId) {
        Alert.alert(
          'Connect',
          'Could not open conversation.'
        );
        leaveThread();
        return;
      }

      setResolvedContainerId(
        String(threadId)
      );
    })();

    return () => {
      active = false;
    };
  }, [
    pendingTargetUserId,
    containerId,
  ]);

  /* PATCH_168D_OFFICE_ORGANIZER */
  const [
    officeEnabled,
    setOfficeEnabled,
  ] =
    useState(false);
  // Cluster cursors are present in the same secure RPC as Organization.
  // A busier Cluster room needs an explicit per-message report affordance.
  const [isClusterConnect, setIsClusterConnect] = useState(false);

  useEffect(() => {
    let active = true;

    if (
      mode !== 'scope' ||
      !effectiveContainerId
    ) {
      setOfficeEnabled(false);
      setIsClusterConnect(false);
      return () => {
        active = false;
      };
    }

    void (async () => {
      const details =
        await (
          supabase as any
        ).rpc(
          'buklod_connect_room_details',
          {
            _scope_id:
              effectiveContainerId,
          }
        );

      if (!active) {
        return;
      }

      if (details.error) {
        setOfficeEnabled(false);
        setIsClusterConnect(false);
        return;
      }

      const d =
        Array.isArray(
          details.data
        )
          ? details.data[0]
          : details.data;

      const scopeType =
        String(
          d?.scope_type ??
          ''
        ).toUpperCase();

      setIsClusterConnect(scopeType === 'CLUSTER');
      setOfficeEnabled(
        [
          'CLUSTER',
          'ORGANIZATION',
          'SUB_ORGANIZATION',
          'SUB-ORGANIZATION',
          'SUBORGANIZATION',
          'SUB_ORG',
          'SUB-ORG',
        ].includes(scopeType)
      );
    })();

    return () => {
      active = false;
    };
  }, [
    effectiveContainerId,
    mode,
  ]);

  const [
    optionMenu,
    setOptionMenu,
  ] =
    useState<
      'attach'
      | null
    >(null);

  const [
    reactionTargetId,
    setReactionTargetId,
  ] =
    useState<
      string | null
    >(null);

  const [
    actionTargetMessage,
    setActionTargetMessage,
  ] = useState<Message | null>(null);

  const [
    actionAnchor,
    setActionAnchor,
  ] = useState<
    ConnectMessageActionAnchor | null
  >(null);

  const [
    replyTo,
    setReplyTo,
  ] = useState<Message | null>(null);

  const [
    hiddenMessageIds,
    setHiddenMessageIds,
  ] = useState<Set<string>>(new Set());

  const replyToRef =
    useRef<Message | null>(null);

  replyToRef.current = replyTo;

  const visibleMessages =
    useMemo(
      () =>
        messages.filter(
          item =>
            !hiddenMessageIds.has(
              item.id
            ) && !(isLocationRoom && isLocationWallShare(item.body))
        ),
      [
        hiddenMessageIds,
        messages,
        isLocationRoom,
      ]
    );

  const hiddenMessageCount = messages.filter(item =>
    hiddenMessageIds.has(item.id) && !(isLocationRoom && isLocationWallShare(item.body))
  ).length;

  const messageById =
    useMemo(() => {
      const map = new Map<
        string,
        Message
      >();

      for (const item of messages) {
        map.set(item.id, item);
      }

      return map;
    }, [messages]);

  const listRef =
    useRef<
      FlatList<Message>
    >(null);

  const connectScrollOffsetRef =
    useRef(0);
  const viewportHeightRef = useRef(0);
  const openAnchorFrameRef = useRef<number | null>(null);
  const openAnchorDeadlineRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const visibleMessageCountRef = useRef(0);
  visibleMessageCountRef.current = visibleMessages.length;
  const latestVisibleMessageId = visibleMessages[visibleMessages.length - 1]?.id ?? null;
  const latestVisibleMessageIdRef = useRef<string | null>(null);
  latestVisibleMessageIdRef.current = latestVisibleMessageId;
  const viewableMessageIdsRef = useRef(new Set<string>());
  const requestOpenAnchorRef = useRef<() => void>(() => {});
  const latestViewabilityConfig = useRef({ itemVisiblePercentThreshold: 1 }).current;
  const onLatestViewabilityChanged = useCallback(({ viewableItems }: { viewableItems: Array<{ item: Message; isViewable: boolean }> }) => {
    viewableMessageIdsRef.current = new Set(viewableItems.filter(row => row.isViewable).map(row => row.item.id));
    requestOpenAnchorRef.current();
  }, []);

  const nearBottomRef =
    useRef(true);

  const listAnchoredRef =
    useRef(false);

  const pendingVisibleReadRef =
    useRef<ConnectReadCursorReason | null>(null);

  const pinLatestOnOpenRef =
    useRef(true);

  const followOwnSendRef =
    useRef(false);

  const suppressStickRef =
    useRef(false);

  // A touch/kinetic scroll owns the viewport; content reflow cannot steal it.
  const userDraggingRef = useRef(false);
  const userMomentumRef = useRef(false);
  // Older pages are requested only after a real upward user gesture.
  // Programmatic 0px during initial FlatList measurement is not scrolling.
  const userScrolledUpRef = useRef(false);
  // Focus opts into newest-message following, an actual user swipe opts out.
  const composerFollowsLatestRef = useRef(false);
  // Keep an explicit Latest request through IME/list reflow until real scroll
  // geometry confirms arrival at the newest message.
  const pendingLatestScrollRef = useRef(false);
  const followingLatest = useCallback(() => connectFollowingLatest({
    composerFocused: composerFollowsLatestRef.current,
    jumpPending: pendingLatestScrollRef.current,
    userInteracting: userDraggingRef.current || userMomentumRef.current,
  }), []);
  const followComposerToLatest = useCallback(() => {
    if (userDraggingRef.current || userMomentumRef.current ||
        (!composerFollowsLatestRef.current && !pendingLatestScrollRef.current)) return;
    listRef.current?.scrollToEnd({ animated: false });
  }, []);
  useEffect(() => {
    if (!keyboardVisible || !followingLatest()) return;
    // Android sometimes finishes IME resizing after TextInput onFocus.
    const frame = requestAnimationFrame(followComposerToLatest);
    return () => cancelAnimationFrame(frame);
  }, [keyboardVisible, composerDockBottom, followComposerToLatest, followingLatest]);
  // Only history prepends may adjust a prior visible message's offset.
  const pendingOlderAnchorRef =
    useRef<{ offset: number; height: number } | null>(null);

  const initialLoadSettledRef =
    useRef(false);

  const olderPagesLoadedRef =
    useRef(false);

  const loadingOlderRef =
    useRef(false);

  const historyCursorRef =
    useRef<{
      createdAt: string;
      id: string;
    } | null>(null);

  const messagesLengthRef =
    useRef(0);

  const messagesRef =
    useRef<Message[]>([]);

  const contentHeightRef =
    useRef(0);

  const attachmentSignedAtRef =
    useRef<Record<string, number>>({});

  const attachmentSigningRef =
    useRef<Map<string, Promise<string | null>>>(
      new Map()
    );

  const attachmentRetryRef =
    useRef<Record<string, number>>({});
  const attachmentAttemptAtRef = useRef<Record<string, number>>({});

  const threadSessionKeyValue =
    connectThreadSessionKey({
      profileId,
      mode,
      containerId: effectiveContainerId,
    });

  const [
    threadSession,
    setThreadSession,
  ] = useState(threadSessionKeyValue);
  const [offlineHydrated, setOfflineHydrated] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryFocusId, setLibraryFocusId] = useState<string | null>(null);
  const targetFocusMessageId = libraryFocusId ?? focusMessageId;
  const scrollIndexRecoveryRef = useRef({ index: -1, attempts: 0 });
  const onlineRef = useRef(online);
  onlineRef.current = online;
  const outboxActiveRef = useRef(new Set<string>());
  const outboxDrainRef = useRef<() => void>(() => {});
  const outboxRetryTimerRef=useRef<{timer:ReturnType<typeof setTimeout>;due:number}|null>(null);

  if (threadSession !== threadSessionKeyValue) {
    setThreadSession(threadSessionKeyValue);
    if(outboxRetryTimerRef.current)clearTimeout(outboxRetryTimerRef.current.timer);
    outboxRetryTimerRef.current=null;
    setPhotoViewer(null);
    setRoomScopeType(initialScopeType || '');
    setOfflineHydrated(false);
    setLibraryOpen(false);
    setLibraryFocusId(null);
    scrollIndexRecoveryRef.current = { index: -1, attempts: 0 };
    setMessages([]);
    setDraft('');
    setFile(null);
    setPhotos([]);
    setReplyTo(null);
    setUploadingAttachment(false);
    setReactions({});
    setAttachmentUrls({});
    setDirectPeerReadAt(null);
    setScopeReaders([]);
    setScopeReadersAvailable(false);
    setSeenDetail(null);
    setHasOlder(false);
    setLoadingOlder(false);
    setListAnchored(false);
    setHistoryLoadError(null);
    listAnchoredRef.current = false;
    pendingVisibleReadRef.current = null;
    setAwayFromLatest(false);
    setNewWhileAway(0);
    setFailedAttachmentPaths({});
    pinLatestOnOpenRef.current = true;
    followOwnSendRef.current = false;
    composerFollowsLatestRef.current = false;
    pendingLatestScrollRef.current = false;
    suppressStickRef.current = false;
    userDraggingRef.current = false;
    userMomentumRef.current = false;
    userScrolledUpRef.current = false;
    pendingOlderAnchorRef.current = null;
    initialLoadSettledRef.current = false;
    olderPagesLoadedRef.current = false;
    loadingOlderRef.current = false;
    historyCursorRef.current = null;
    messagesLengthRef.current = 0;
    messagesRef.current = [];
    contentHeightRef.current = 0;
    viewportHeightRef.current = 0;
    connectScrollOffsetRef.current = 0;
    viewableMessageIdsRef.current.clear();
    if (openAnchorDeadlineRef.current !== null) clearTimeout(openAnchorDeadlineRef.current);
    openAnchorDeadlineRef.current = null;
    if (openAnchorFrameRef.current !== null) cancelAnimationFrame(openAnchorFrameRef.current);
    openAnchorFrameRef.current = null;
    nearBottomRef.current = true;
    attachmentSignedAtRef.current = {};
    attachmentSigningRef.current = new Map();
    attachmentRetryRef.current = {};
    attachmentAttemptAtRef.current = {};
    retriedMessageIdsRef.current.clear();
    sendInFlightRef.current = false;
  }

  messagesLengthRef.current = messages.length;
  messagesRef.current = messages;

  const connectThreadOfflineCacheKey =
    `connect-thread:${mode}:${effectiveContainerId}`;

  useEffect(() => {
    if (
      !profileId ||
      !effectiveContainerId
    ) {
      return;
    }

    let active = true;

    void getOfflineCache<{
      messages: Message[];
      title: string;
      subtitle: string;
      roomScopeType?: string;
      otherUserId: string | null;
      draft: string;
    }>(
      connectThreadOfflineCacheKey,
      {
        userId: profileId,
        allowStale: true,
      }
    )
      .then(cached => {
        if (
          !active ||
          !cached?.data
        ) {
          return;
        }

        const value =
          cached.data;

        if (
          value.messages?.length
        ) {
          // Interrupted sends must not remain permanently pending after restart.
          const recovered = value.messages.filter(row => !row.outbox_text && row.sender_id === profileId && row.id.startsWith('local-') &&
            (row.delivery_state === 'pending' || row.delivery_state === 'not_sent'))
            .map(row => ({ ...row, delivery_state: 'not_sent' as const }));
          setMessages(current => {
            const visible = current.length ? current : value.messages.filter(row => !row.id.startsWith('local-'));
            const existingIds = new Set(visible.map(row => row.id));
            return [...visible, ...recovered.filter(row => !existingIds.has(row.id) &&
              !existingIds.has(connectServerId(row.id) ?? ''))];
          });
          // Render locally saved messages immediately while the network
          // refresh and secondary user/reaction lookups continue.
          if (!initialLoadSettledRef.current) {
            // Wait for the actual measured FlatList content resize to pin.
            // The fixed 64ms timer raced Android layout and opened at top.
            initialLoadSettledRef.current = true;
          }
        }

        if (
          value.title
        ) {
          setTitle(current =>
            current &&
            current !== 'Connect'
              ? current
              : value.title
          );
        }

        if (
          value.subtitle
        ) {
          setSubtitle(current =>
            current
              ? current
              : value.subtitle
          );
        }

        if (value.roomScopeType) setRoomScopeType(current => current || value.roomScopeType || '');

        if (
          value.otherUserId
        ) {
          setOtherUserId(current =>
            current ??
            value.otherUserId
          );
        }

        if (
          value.draft
        ) {
          setDraft(current =>
            current
              ? current
              : value.draft
          );
        }

      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setOfflineHydrated(true);
      });

    return () => {
      active = false;
    };
  }, [
    connectThreadOfflineCacheKey,
    effectiveContainerId,
    profileId,
  ]);

  useEffect(() => {
    if (
      !profileId ||
      !effectiveContainerId ||
      !offlineHydrated
    ) {
      return;
    }

    const timer =
      setTimeout(() => {
        void setOfflineCache(
          connectThreadOfflineCacheKey,
          {
            messages: messages.filter(row => !row.outbox_text || !row.id.startsWith('local-')).filter((row, index, rows) =>
              !isBuklodConnectStandalone || row.id.startsWith('local-') || index >= rows.length - 240),
            title,
            subtitle,
            roomScopeType,
            otherUserId,
            draft,
          },
          {
            userId: profileId,
            ttlMs: 7 * 24 * 60 * 60 * 1000,
          }
        ).catch(
          () => undefined
        );
      }, 250);

    return () =>
      clearTimeout(timer);
  }, [
    connectThreadOfflineCacheKey,
    effectiveContainerId,
    offlineHydrated,
    draft,
    messages,
    otherUserId,
    profileId,
    roomScopeType,
    subtitle,
    title,
  ]);
  const loadReactions =
    useCallback(
      async () => {
        if (isBuklodConnectStandalone && !onlineRef.current) return;
        if (
          !effectiveContainerId ||
          !profileId
        ) {
          return;
        }

        const requestSession=threadSessionKeyValue;
        const requestId=++reactionReadSeqRef.current;
        const pendingAtStart=new Set(messageReactionBusyRef.current);
        const table =
          mode === 'direct'
            ? 'buklod_connect_direct_message_reactions'
            : 'buklod_connect_scope_message_reactions';

        const containerField =
          mode === 'direct'
            ? 'thread_id'
            : 'scope_id';

        const result =
          await (supabase as any)
            .from(table)
            .select(
              'message_id,user_id,reaction'
            )
            .eq(
              containerField,
              effectiveContainerId
            )
            .limit(
              SCALE_LIMITS.connectReactions
            );

        if (result.error || currentLoadSessionRef.current!==requestSession || requestId!==reactionReadSeqRef.current) return;

        const next:
          Record<
            string,
            ReactionSummary
          > = {};

        for (
          const row of
          result.data ?? []
        ) {
          const messageId =
            String(
              row.message_id ??
                ''
            );

          const key =
            String(
              row.reaction ??
                ''
            ) as ReactionKey;

          if (
            !messageId ||
            !(
              REACTION_KEYS as
                readonly string[]
            ).includes(key)
          ) {
            continue;
          }

          if (!next[messageId]) {
            next[messageId] = {
              counts:
                emptyCounts(),
              mine: null,
            };
          }

          next[
            messageId
          ].counts[key] += 1;

          if (
            row.user_id ===
            profileId
          ) {
            next[
              messageId
            ].mine = key;
          }
        }

        setReactions(current=>{
          for(const messageId of Object.keys(current)){
            const key=JSON.stringify([requestSession,messageId]);
            if(pendingAtStart.has(key) || messageReactionBusyRef.current.has(key))next[messageId]=current[messageId];
          }
          return next;
        });
      },
      [
        effectiveContainerId,
        mode,
        profileId,
        threadSessionKeyValue,
      ]
    );

  const loadPeerRead =
    useCallback(
      async () => {
        if (isBuklodConnectStandalone && !onlineRef.current) return;
        if (
          mode !== 'direct' ||
          !effectiveContainerId ||
          !profileId
        ) {
          setDirectPeerReadAt(
            null
          );
          return;
        }

        const result =
          await (
            supabase as any
          ).rpc(
            'buklod_connect_direct_peer_read_v1',
            {
              _thread_id:
                effectiveContainerId,
            }
          );

        if (result.error) {
          setDirectPeerReadAt(
            null
          );
          return;
        }

        const raw =
          Array.isArray(
            result.data
          )
            ? result.data[0]
            : result.data;

        const value =
          typeof raw === 'string'
            ? raw
            : raw?.last_read_at ??
              raw?.buklod_connect_direct_peer_read_v1 ??
              null;

        setDirectPeerReadAt(
          value
            ? String(value)
            : null
        );
      },
      [
        effectiveContainerId,
        mode,
        profileId,
      ]
    );

  const lastReadIntentRef=useRef<{session:string;messageId:string}|null>(null);
  const markVisibleRoomRead = (
    reason: ConnectReadCursorReason
  ) => {
    if (
      !roomReadFocusedRef.current ||
      AppState.currentState !== 'active' ||
      !effectiveContainerId ||
      !profileId ||
      !shouldAdvanceConnectReadCursor({
        listAnchored: listAnchoredRef.current,
        nearLatest: nearBottomRef.current,
        reason,
      })
    ) {
      return;
    }

    const receipt=latestVisibleConnectReadReceipt({userId:profileId,mode,containerId:effectiveContainerId},messagesRef.current,viewableMessageIdsRef.current);
    if(!receipt)return;
    const readSession=threadSessionKeyValue;
    if(lastReadIntentRef.current?.session===readSession&&lastReadIntentRef.current.messageId===receipt.messageId)return;
    lastReadIntentRef.current={session:readSession,messageId:receipt.messageId};
    pendingVisibleReadRef.current = null;

    const containerId = effectiveContainerId;
    const readMode = mode;
    const persist=()=>queueConnectReadReceipt(receipt).catch(()=>{
      if(lastReadIntentRef.current?.session===readSession&&lastReadIntentRef.current.messageId===receipt.messageId)lastReadIntentRef.current=null;
      console.warn('Connect read receipt could not be saved');
    });
    if(!onlineRef.current){void persist();return;}
    void (async () => {
      const result = await requestConnectReadReceipt(receipt);
      if (result.error) {
        await persist();
        return;
      }
      if(result.data?.status!=='confirmed')return;

      // Only a confirmed database cursor update may clear unread UI.
      notifyConnectRead(profileId);
      if (currentLoadSessionRef.current !== readSession) return;

      if (readMode === 'scope') {
        const readers = await fetchScopeConnectReaders(
          containerId
        );
        if (readers && currentLoadSessionRef.current === readSession) {
          setScopeReaders(readers);
          setScopeReadersAvailable(true);
        }
        return;
      }

      void loadPeerRead();
    })();
  };

  // An imperative scroll request is not evidence that Android/Web has reached
  // the newest row. Keep the list hidden until measured geometry confirms it.
  const finishInitialAnchor = (markOnReveal: boolean) => {
    if (!pinLatestOnOpenRef.current || !initialLoadSettledRef.current) return;
    if (openAnchorDeadlineRef.current !== null) clearTimeout(openAnchorDeadlineRef.current);
    openAnchorDeadlineRef.current = null;
    pinLatestOnOpenRef.current = false;
    pendingLatestScrollRef.current = false;
    nearBottomRef.current = true;
    listAnchoredRef.current = true;
    setAwayFromLatest(false);
    setNewWhileAway(0);
    setListAnchored(true);
    if (markOnReveal && visibleMessageCountRef.current > 0) markVisibleRoomRead('open');
  };

  const scheduleInitialAnchor = (markOnReveal = true) => {
    if (!pinLatestOnOpenRef.current || !initialLoadSettledRef.current ||
        openAnchorFrameRef.current !== null) return;
    const session = threadSessionKeyValue;
    // The native viewability/scroll event can be absent, especially for a
    // short list or a cached room. Do not keep the entire chat invisible.
    if (openAnchorDeadlineRef.current === null) {
      openAnchorDeadlineRef.current = setTimeout(() => {
        openAnchorDeadlineRef.current = null;
        if (currentLoadSessionRef.current !== session || !pinLatestOnOpenRef.current) return;
        if (visibleMessageCountRef.current === 0) {
          finishInitialAnchor(false);
          return;
        }
        listRef.current?.scrollToEnd({ animated: false });
        // Reveal usable history, but never advance unread based on an
        // unconfirmed scroll. The normal scroll path can confirm it later.
        pinLatestOnOpenRef.current = false;
        pendingLatestScrollRef.current = false;
        nearBottomRef.current = false;
        listAnchoredRef.current = true;
        setListAnchored(true);
        setAwayFromLatest(true);
      }, 1800);
    }
    openAnchorFrameRef.current = requestAnimationFrame(() => {
      openAnchorFrameRef.current = null;
      if (currentLoadSessionRef.current !== session || !pinLatestOnOpenRef.current) return;
      if (messagesLengthRef.current === 0) {
        finishInitialAnchor(false);
        return;
      }
      if (!listRef.current || viewportHeightRef.current <= 0 ||
          contentHeightRef.current <= 0 || visibleMessageCountRef.current === 0) {
        if (visibleMessageCountRef.current === 0 && messagesRef.current.length > 0 &&
            messagesRef.current.every(row => hiddenMessageIds.has(row.id) || (isLocationRoom && isLocationWallShare(row.body)))) finishInitialAnchor(false);
        return;
      }
      const remaining = contentHeightRef.current - viewportHeightRef.current -
        Math.max(0, connectScrollOffsetRef.current);
      if (remaining <= 2) {
        const latestId = latestVisibleMessageIdRef.current;
        // Estimated FlatList content height is not proof that its last row
        // has mounted. Wait for native viewability to confirm that row.
        if (latestId && viewableMessageIdsRef.current.has(latestId)) finishInitialAnchor(markOnReveal);
        return;
      }
      pendingLatestScrollRef.current = true;
      listRef.current.scrollToEnd({ animated: false });
      // onScroll confirms the real position; content/layout changes can
      // request another non-animated anchor without ever flashing history.
    });
  };

  requestOpenAnchorRef.current = scheduleInitialAnchor;
  useEffect(() => {
    if (!listAnchored && initialLoadSettledRef.current) scheduleInitialAnchor();
  }, [listAnchored, visibleMessages.length, latestVisibleMessageId, threadSessionKeyValue]);

  useEffect(() => () => {
    if (openAnchorFrameRef.current !== null) cancelAnimationFrame(openAnchorFrameRef.current);
    openAnchorFrameRef.current = null;
    if (openAnchorDeadlineRef.current !== null) clearTimeout(openAnchorDeadlineRef.current);
    openAnchorDeadlineRef.current = null;
  }, []);

  const applyHistoryPage = (
    page: {
      messages: Message[];
      hasOlder: boolean;
      oldestCursor: {
        createdAt: string;
        id: string;
      } | null;
    }
  ) => {
    const current = messagesRef.current;
    const next = mergeConnectServerMessages(
      page.messages,
      current,
      olderPagesLoadedRef.current
        ? 'retain-older'
        : 'replace'
    );

    if (
      initialLoadSettledRef.current &&
      !pinLatestOnOpenRef.current &&
      !nearBottomRef.current &&
      !followingLatest()
    ) {
      const known = new Set(
        current.map(item => item.id)
      );
      const incoming = next.filter(
        item =>
          !known.has(item.id) &&
          !String(item.id).startsWith('local-') &&
          item.sender_id !== profileId
      );

      if (incoming.length) {
        setNewWhileAway(
          count => count + incoming.length
        );
      }
    }

    messagesRef.current = next;
    messagesLengthRef.current = next.length;
    setMessages(next);

    if (!olderPagesLoadedRef.current) {
      setHasOlder(page.hasOlder);
      historyCursorRef.current = page.oldestCursor;
    }
  };

  // Bound message/reaction bursts to one history request plus one trailing refresh.
  // Each thread session has its own generation so late results cannot replace
  // another conversation after a fast navigation.
  const loadInFlightRef = useRef(false);
  const loadQueuedRef = useRef(false);
  const loadSessionRef = useRef(threadSessionKeyValue);
  const currentLoadSessionRef = useRef(threadSessionKeyValue);
  currentLoadSessionRef.current = threadSessionKeyValue;

  const load =
    useCallback(
      async () => {
        if (
          !effectiveContainerId ||
          !profileId
        ) {
          return;
        }

        if (isBuklodConnectStandalone && !onlineRef.current) return;
        const requestSession = threadSessionKeyValue;
        if (
          loadInFlightRef.current &&
          loadSessionRef.current === requestSession
        ) {
          loadQueuedRef.current = true;
          return;
        }

        if (loadSessionRef.current !== requestSession) {
          loadQueuedRef.current = false;
        }
        loadSessionRef.current = requestSession;
        loadInFlightRef.current = true;
        setHistoryLoadError(null);

        try {
        const newestBeforeLoad =
          messagesRef.current[messagesRef.current.length - 1] ?? null;

        if (
          mode === 'direct'
        ) {
          const [details, page] =
            await withBuklodTimeout(Promise.all([
              (supabase as any).rpc(
                'buklod_connect_direct_thread_details',
                {
                  _thread_id: effectiveContainerId,
                }
              ),
              fetchDirectConnectHistoryPage(
                effectiveContainerId
              ),
            ]), 8000, 'Connect direct history');
          
          if (currentLoadSessionRef.current !== requestSession) {
            return;
          }

          if (details.error) {
            if (isBuklodConnectStandalone && !/permission denied|not authorized|not a member|forbidden|access denied/i.test(String(details.error.message ?? ''))) throw details.error;
            Alert.alert(
              'Connect',
              details.error.message
            );

            leaveThread();
            return;
          }

          const d =
            Array.isArray(
              details.data
            )
              ? details.data[0]
              : details.data;

          setTitle(
            d?.other_user_name ||
              'Connect'
          );

          setSubtitle(
            'PERSONAL'
          );

          setOtherUserId(
            d?.other_user_id ??
              null
          );

          applyHistoryPage(page);
        }
        else {
          const [details, page] =
            await withBuklodTimeout(Promise.all([
              (supabase as any).rpc(
                'buklod_connect_room_details',
                {
                  _scope_id: effectiveContainerId,
                }
              ),
              fetchScopeConnectHistoryPage(
                effectiveContainerId
              ),
            ]), 8000, 'Connect scope history');

          if (currentLoadSessionRef.current !== requestSession) {
            return;
          }

          if (details.error) {
            if (isBuklodConnectStandalone && !/permission denied|not authorized|not a member|forbidden|access denied/i.test(String(details.error.message ?? ''))) throw details.error;
            Alert.alert(
              'Community Connect',
              details.error.message
            );

            leaveThread();
            return;
          }

          const d =
            Array.isArray(
              details.data
            )
              ? details.data[0]
              : details.data;

          setTitle(
            d?.scope_name ||
              'Community Connect'
          );

          setRoomScopeType(String(d?.scope_type ?? ''));
          setSubtitle(
            d?.scope_type ===
            'LOCAL'
              ? `${d?.geo_level === 'MUNICIPALITY_CITY' ? 'CITY / MUNICIPALITY' : d?.geo_level || 'LOCATION'} ${String.fromCodePoint(0x2022)} AUTOMATIC ROOM`
              : `${
                  d?.scope_type ??
                  'COMMUNITY'
                } ${String.fromCodePoint(0x2022)} AUTOMATIC ROOM`
          );

          applyHistoryPage(page);

          // Reader avatars are secondary to displaying the conversation.
          if (!initialLoadSettledRef.current) {
            void fetchScopeConnectReaders(
              effectiveContainerId
            ).then(readers => {
              if (currentLoadSessionRef.current === requestSession) {
                setScopeReaders(readers ?? []);
                setScopeReadersAvailable(readers !== null);
              }
            }).catch(() => undefined);
          }
        }

        // Reactions have their own realtime listener. Avoid refetching the
        // full reaction table on every new message, and do not gate first paint.
        if (!initialLoadSettledRef.current) {
          void loadReactions();
        }

        const newestAfterLoad =
          messagesRef.current[messagesRef.current.length - 1] ?? null;
        const hasNewerMessage =
          !!newestAfterLoad &&
          (
            !newestBeforeLoad ||
            newestAfterLoad.id !== newestBeforeLoad.id ||
            newestAfterLoad.created_at !== newestBeforeLoad.created_at
          );
        const reloading =
          initialLoadSettledRef.current;
        initialLoadSettledRef.current = true;

        if (!reloading || pinLatestOnOpenRef.current) {
          requestOpenAnchorRef.current();
        } else if (
          nearBottomRef.current &&
          listAnchoredRef.current &&
          hasNewerMessage
        ) {
          // Wait until the new row is scrolled into view. now() before that
          // would cover a message the reader has not seen yet.
          pendingVisibleReadRef.current = 'incoming';
        } else if (
          nearBottomRef.current &&
          listAnchoredRef.current &&
          !hasNewerMessage
        ) {
          markVisibleRoomRead('reconnect');
        }
      } catch (error: any) {
        if (currentLoadSessionRef.current !== requestSession) {
          return;
        }
        console.warn(
          'Connect history load:',
          error?.message ?? error
        );
        setHistoryLoadError('Messages could not be refreshed. Check your connection and retry.');

        initialLoadSettledRef.current = true;
        // Latest callback uses current layout state; never mark read on a failed refresh.
        scheduleInitialAnchor(false);

      } finally {
        if (currentLoadSessionRef.current === requestSession) {
          loadInFlightRef.current = false;
          if (loadQueuedRef.current) {
            loadQueuedRef.current = false;
            void load();
          }
        }
      }
      },
      [
        effectiveContainerId,
        loadReactions,
        mode,
        profileId,
        threadSessionKeyValue,
      ]
    );

  useEffect(() => {
    if (!effectiveContainerId) {
      setHiddenMessageIds(new Set());
      return;
    }

    let active = true;

    void loadHiddenConnectMessageIds(
      mode,
      effectiveContainerId
    ).then(ids => {
      if (active) {
        setHiddenMessageIds(ids);
      }
    });

    return () => {
      active = false;
    };
  }, [
    effectiveContainerId,
    mode,
  ]);

  useEffect(() => {
    if (isBuklodConnectStandalone && !online) return;
    void load();

    if (
      !effectiveContainerId ||
      !profileId
    ) {
      return;
    }

    const messageTable =
      mode === 'direct'
        ? 'buklod_connect_direct_messages'
        : 'buklod_connect_scope_messages';

    const messageFilter =
      mode === 'direct'
        ? `thread_id=eq.${effectiveContainerId}`
        : `scope_id=eq.${effectiveContainerId}`;

    const reactionTable =
      mode === 'direct'
        ? 'buklod_connect_direct_message_reactions'
        : 'buklod_connect_scope_message_reactions';

    const reactionFilter =
      mode === 'direct'
        ? `thread_id=eq.${effectiveContainerId}`
        : `scope_id=eq.${effectiveContainerId}`;

    const registryKey =
      `connect-thread:${mode}:${profileId}:${effectiveContainerId}`;

    const release =
      acquireSharedRealtimeSubscription<
        'message' | 'reaction'
      >(
        registryKey,
        eventKind => {
          if (eventKind === 'reaction') {
            void loadReactions();
            return;
          }

          void load();
        },
        emit => {
          const channel = supabase
            .channel(
              `connect-thread-${mode}-${effectiveContainerId}`
            )
            .on(
              'postgres_changes',
              {
                event: 'INSERT',
                schema: 'public',
                table:
                  messageTable,
                filter:
                  messageFilter,
              },
              () => emit('message')
            )
            .on(
              'postgres_changes',
              {
                event: 'UPDATE',
                schema: 'public',
                table:
                  messageTable,
                filter:
                  messageFilter,
              },
              () => emit('message')
            )
            .on(
              'postgres_changes',
              {
                event: '*',
                schema: 'public',
                table:
                  reactionTable,
                filter:
                  reactionFilter,
              },
              () => emit('reaction')
            );

          const subscribed =
            channel.subscribe();

          return () => {
            void supabase.removeChannel(
              subscribed
            );
          };
        },
      );

    return release;
  }, [
    effectiveContainerId,
    load,
    loadReactions,
    mode,
    profileId,
    online,
  ]);

  useEffect(() => {
    if (
      mode !== 'direct' || (isBuklodConnectStandalone && !online)
    ) {
      return;
    }

    void loadPeerRead();

    const timer =
      setInterval(
        () => {
          void loadPeerRead();
        },
        SCALE_LIMITS.connectPeerReadPollMs
      );

    return () =>
      clearInterval(timer);
  }, [
    loadPeerRead,
    mode,
    online,
  ]);

  useEffect(() => {
    if (
      mode !== 'scope' ||
      !effectiveContainerId ||
      !profileId || (isBuklodConnectStandalone && !online)
    ) {
      return;
    }

    let active = true;

    const refreshReaders = () => {
      void fetchScopeConnectReaders(
        effectiveContainerId
      ).then(readers => {
        if (active && readers) {
          setScopeReaders(readers);
          setScopeReadersAvailable(true);
        }
      });
    };

    const timer = setInterval(
      refreshReaders,
      SCALE_LIMITS.connectPeerReadPollMs
    );

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [
    effectiveContainerId,
    mode,
    profileId,
    online,
  ]);

  // Offline cache hydration must release an empty or cached thread without a network timeout.
  useEffect(() => {
    if (!isBuklodConnectStandalone || online || !offlineHydrated) return;
    initialLoadSettledRef.current = true;
    scheduleInitialAnchor(true);
  }, [offlineHydrated, online, threadSessionKeyValue]);

  const cachedPhotoLookupsRef=useRef(new Set<string>());
  useEffect(()=>{cachedPhotoLookupsRef.current=new Set();},[threadSessionKeyValue,online]);
  useEffect(()=>{
    if(!isBuklodConnectStandalone || Platform.OS==='web' || online || !profileId || !effectiveContainerId)return;
    const session=threadSessionKeyValue;
    let active=true;
    const scanned=cachedPhotoLookupsRef.current;
    const paths=[...new Set(messages.filter(m=>!m.id.startsWith('local-')&&!m.deleted_at).flatMap(m=>getConnectMessageImagePaths(m)))].reverse();
    void (async()=>{
      for(let i=0;i<paths.length;i+=8){
        if(!active||currentLoadSessionRef.current!==session)return;
        const batch=paths.slice(i,i+8).filter(path=>!scanned.has(path)&&!!connectCachedPhotoKey(profileId,mode,effectiveContainerId,path));
        const results=await Promise.all(batch.map(async path=>{
          try{const key=connectCachedPhotoKey(profileId,mode,effectiveContainerId,path);const local=key?await ExpoImage.getCachePathAsync(key):null;return {path,local};}
          catch{return {path,local:null};}
        }));
        if(!active||currentLoadSessionRef.current!==session||onlineRef.current)return;
        const urls:Record<string,string>={},missing:Record<string,boolean>={};
        for(const {path,local} of results){scanned.add(path);if(local)urls[path]=local.startsWith('file:')?local:'file://'+local;else missing[path]=true;}
        if(Object.keys(urls).length)setAttachmentUrls(current=>({...current,...urls}));
        if(results.length)setFailedAttachmentPaths(current=>({...current,...missing,...Object.fromEntries(Object.keys(urls).map(path=>[path,false]))}));
      }
    })();
    return()=>{active=false;};
  },[messages,online,profileId,mode,effectiveContainerId,threadSessionKeyValue]);
  useEffect(()=>{if(isBuklodConnectStandalone&&online){setFailedAttachmentPaths({});attachmentRetryRef.current={};attachmentAttemptAtRef.current={};}},[online,threadSessionKeyValue]);

  const signAttachmentPath = useCallback(
    async (path: string, force = false) => {
      const signedAt =
        attachmentSignedAtRef.current[path] ?? 0;

      if (
        !force &&
        attachmentUrls[path] &&
        !connectSignedUrlNeedsRefresh(
          signedAt,
          Date.now()
        )
      ) {
        return attachmentUrls[path];
      }

      if (isBuklodConnectStandalone && !onlineRef.current) return null;
      const existing = attachmentSigningRef.current.get(path);
      if (existing) return existing;
      if (isBuklodConnectStandalone && attachmentSigningRef.current.size >= 4) return null;
      const signingSession = threadSessionKeyValue;
      const signingMap = attachmentSigningRef.current;
      attachmentAttemptAtRef.current[path] = Date.now();
      const task = (async () => {
        let url: string | null = null;
        try {
          const result = await withBuklodTimeout(supabase.storage.from('connect-files').createSignedUrl(path, 3600), 8000, 'Connect attachment URL');
          url = result.data?.signedUrl ?? null;
        } catch { /* Keep the last valid image and retry only after cooldown. */ }
        if (currentLoadSessionRef.current !== signingSession || attachmentSigningRef.current !== signingMap) return null;

        if (url) {
          attachmentRetryRef.current[path] = 0;
          attachmentSignedAtRef.current[path] = Date.now();
          setFailedAttachmentPaths(current => {
            if (!current[path]) {
              return current;
            }
            const next = { ...current };
            delete next[path];
            return next;
          });
          setAttachmentUrls(current => ({
            ...current,
            [path]: url,
          }));
        } else {
          setFailedAttachmentPaths(current => current[path] ? current : ({ ...current, [path]: true }));
        }
        return url;
      })().finally(() => { if (signingMap.get(path) === task) signingMap.delete(path); });

      signingMap.set(path, task);
      return task;
    },
    [attachmentUrls, threadSessionKeyValue]
  );

  useEffect(() => {
    if (isBuklodConnectStandalone && !online) return;
    const now = Date.now();
    const paths = Array.from(
      new Set(
        messages.flatMap(item => {
          if (item.pending_album?.length) {
            return [];
          }

          return getConnectMessageImagePaths(item).filter(path =>
            isConnectStoragePath(path)
          );
        })
      )
    );

    // Prefer recent chat images and bound signing requests in standalone.
    for (const path of isBuklodConnectStandalone ? paths.reverse() : paths) {
      if (isBuklodConnectStandalone && attachmentSigningRef.current.size >= 4) break;
      if (attachmentSigningRef.current.has(path)) continue;
      const retries = attachmentRetryRef.current[path] ?? 0;
      const signedAt = attachmentSignedAtRef.current[path] ?? 0;
      const missing = !attachmentUrls[path];
      const expired = connectSignedUrlNeedsRefresh(signedAt, now);
      const failed = !!failedAttachmentPaths[path];

      if (isBuklodConnectStandalone) {
        if (failed && (retries >= 3 || now - (attachmentAttemptAtRef.current[path] ?? 0) < 30_000)) continue;
      } else if (failed && retries >= 3 && !expired) {
        continue;
      }

      if (missing || expired) {
        if (failed) {
          attachmentRetryRef.current[path] = retries + 1;
        }
        void signAttachmentPath(path, expired || failed);
      }
    }
  }, [
    attachmentUrls,
    failedAttachmentPaths,
    messages,
    online,
    signAttachmentPath,
  ]);

  useEffect(() => {
    if (isBuklodConnectStandalone && !online) return;
    const timer = setInterval(() => {
      const now = Date.now();
      for (const [path, signedAt] of Object.entries(
        attachmentSignedAtRef.current
      )) {
        if (isBuklodConnectStandalone && (attachmentSigningRef.current.size >= 4 || now - (attachmentAttemptAtRef.current[path] ?? 0) < 30_000)) continue;
        if (connectSignedUrlNeedsRefresh(signedAt, now)) {
          void signAttachmentPath(path, true);
        }
      }
    }, 60_000);

    return () => clearInterval(timer);
  }, [signAttachmentPath, online]);

  const loadOlder = useCallback(async () => {
    if (isBuklodConnectStandalone && !onlineRef.current) return;
    if (
      loadingOlderRef.current ||
      !hasOlder ||
      !historyCursorRef.current ||
      !effectiveContainerId
    ) {
      return;
    }

    const olderSession = threadSessionKeyValue;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    suppressStickRef.current = true;

    try {
      const page =
        mode === 'direct'
          ? await fetchDirectConnectHistoryPage(
              effectiveContainerId,
              SCALE_LIMITS.connectOlderPage,
              historyCursorRef.current
            )
          : await fetchScopeConnectHistoryPage(
              effectiveContainerId,
              SCALE_LIMITS.connectOlderPage,
              historyCursorRef.current
            );

      if (currentLoadSessionRef.current !== olderSession) return;
      const previousCursor = historyCursorRef.current;
      const cursorMoved =
        !!page.oldestCursor &&
        (
          !previousCursor ||
          page.oldestCursor.id !== previousCursor.id ||
          page.oldestCursor.createdAt !== previousCursor.createdAt
        );
      olderPagesLoadedRef.current = true;
      historyCursorRef.current = page.oldestCursor ?? historyCursorRef.current;
      setHasOlder(
        page.hasOlder &&
          page.messages.length > 0 &&
          cursorMoved
      );
      const before = messagesRef.current;
      const next = mergeConnectServerMessages(
        page.messages,
        before,
        'retain-older'
      );
      if (
        next.length > before.length &&
        next[0]?.id !== before[0]?.id
      ) {
        pendingOlderAnchorRef.current = {
          offset: Math.max(0, connectScrollOffsetRef.current),
          height: contentHeightRef.current,
        };
      }
      messagesRef.current = next;
      messagesLengthRef.current = next.length;
      setMessages(next);
    } catch (error: any) {
      console.warn(
        'Connect older history:',
        error?.message ?? error
      );
    } finally {
      if (currentLoadSessionRef.current === olderSession) {
        loadingOlderRef.current = false;
        setLoadingOlder(false);
      }
    }
  }, [
    effectiveContainerId,
    hasOlder,
    mode,
    threadSessionKeyValue,
  ]);

  // Notification-to-message focus survives paginated history and never
  // guesses a different message. Existing thread permission/RLS stays intact.
  const focusMessageAttemptsRef = useRef(0);
  const focusedMessageRef = useRef<string|null>(null);
  useEffect(() => {
    focusMessageAttemptsRef.current=0;
    focusedMessageRef.current=null;
    scrollIndexRecoveryRef.current = { index: -1, attempts: 0 };
  },[effectiveContainerId,targetFocusMessageId]);
  useEffect(() => { setLibraryFocusId(null); }, [focusMessageId]);
  useEffect(() => {
    const id=String(targetFocusMessageId??'').trim();
    if(!id||!effectiveContainerId||!listAnchored)return;
    const index=visibleMessages.findIndex(row=>String(row.id)===id);
    if(index>=0){
      if(focusedMessageRef.current===id)return;
      focusedMessageRef.current=id;
      const frame=requestAnimationFrame(()=>{
        listRef.current?.scrollToIndex({index,animated:true,viewPosition:0.4});
      });
      return ()=>cancelAnimationFrame(frame);
    }
    if(hasOlder&&!loadingOlder&&focusMessageAttemptsRef.current<12){
      focusMessageAttemptsRef.current++;
      void loadOlder();
    }
  },[effectiveContainerId,targetFocusMessageId,visibleMessages,hasOlder,loadingOlder,listAnchored,loadOlder]);

  const closeOptionMenu =
    () => {
      setOptionMenu(null);
      setReactionTargetId(null);
    };

  const chooseFile =
    async () => {
      closeOptionMenu();

      try {
        const picked =
          await pickConnectFile();

        if (picked) {
          setPhotos([]);
          setFile(picked);
        }
      }
      catch (e: any) {
        Alert.alert(
          'Attachment',
          e?.message ||
            String(e)
        );
      }
    };
  /* PATCH_186B_PHOTO_EDITOR_CONNECT_FLOW */
  const choosePhoto =
    async () => {
      closeOptionMenu();

      try {
        const picked =
          await pickConnectPhotos();

        if (!picked.length) {
          return;
        }

        setFile(null);
        setPhotos(current => {
          const remaining =
            Math.max(
              0,
              12 - current.length
            );

          if (!remaining) {
            return current;
          }

          return [
            ...current,
            ...picked.slice(0, remaining).map(photo => ({
              ...photo,
              id: `photo-${Date.now()}-${Math.random()
                .toString(36)
                .slice(2, 8)}`,
            })),
          ];
        });
      }
      catch (e: any) {
        Alert.alert(
          'Photo',
          e?.message ||
            String(e)
        );
      }
    };

  const handleAttachPress =
    () => {
      setOptionMenu('attach');
    };

  const openMessageActions =
    (
      message: Message,
      anchor: ConnectMessageActionAnchor,
    ) => {
      setOptionMenu(null);
      setReactionTargetId(message.id);
      setActionTargetMessage(message);
      setActionAnchor(anchor);
    };

  const closeMessageActions =
    () => {
      setActionTargetMessage(null);
      setActionAnchor(null);
      setReactionTargetId(null);
    };

  const clearReply =
    () => {
      setReplyTo(null);
    };

  const handleMessageReply =
    () => {
      if (!actionTargetMessage) {
        return;
      }

      setReplyTo(actionTargetMessage);
      setReactionTargetId(null);
      setActionTargetMessage(null);
      setActionAnchor(null);

      requestAnimationFrame(() =>
        composerInputRef.current?.focus()
      );
    };

  const handleMessageCopy =
    async () => {
      if (!actionTargetMessage) {
        return;
      }

      const text =
        getConnectMessageCopyText(
          actionTargetMessage
        );

      if (!text) {
        Alert.alert(
          'Copy',
          'Nothing to copy for this message.'
        );
        return;
      }

      await Clipboard.setStringAsync(
        text
      );
    };

  const handleMessageForward =
    async () => {
      if (!actionTargetMessage) {
        return;
      }

      try {
        await Share.share({
          message:
            getConnectForwardText(
              actionTargetMessage
            ),
        });
      }
      catch {
        /* User dismissed share sheet. */
      }
    };

  const handleRestoreHiddenMessages =
    async () => {
      if (!effectiveContainerId) {
        return;
      }

      setHiddenMessageIds(new Set());

      await clearHiddenConnectMessageIds(
        mode,
        effectiveContainerId
      );
    };

  const handleDeleteForMe =
    async () => {
      if (
        !actionTargetMessage ||
        !effectiveContainerId
      ) {
        return;
      }

      if (actionTargetMessage.outbox_text && outboxContext) {
        const id = actionTargetMessage.id;
        if (outboxActiveRef.current.has(threadSessionKeyValue + ':' + id)) {
          Alert.alert('Sending', 'This message is being processed. Try again after it finishes.');
          return;
        }
        const deletingSession = threadSessionKeyValue;
        const deletingKey = deletingSession + ':' + id;
        outboxActiveRef.current.add(deletingKey);
        try {
          const removed = await runConnectTextOutboxDrain(outboxContext, async () => {
            if (currentLoadSessionRef.current !== deletingSession || localAuthIdRef.current !== outboxContext.userId) return false;
            if (!(await getConnectTextOutboxRow(outboxContext, id))) return false;
            await removeConnectQueuedMessage(outboxContext, id);
            return true;
          });
          if (!removed) { Alert.alert('Message already processed', 'Refresh this conversation to check its delivery state.'); return; }
        }
        catch { Alert.alert('Message not removed', 'Local storage is unavailable.'); return; }
        finally { outboxActiveRef.current.delete(deletingKey); }
        if (currentLoadSessionRef.current !== deletingSession) return;
        setMessages(current => current.filter(row => row.id !== id));
        closeMessageActions();
        return;
      }
      const next = new Set(
        hiddenMessageIds
      );

      next.add(
        actionTargetMessage.id
      );
      setHiddenMessageIds(next);
      setReactionTargetId(null);
      setActionAnchor(null);

      await saveHiddenConnectMessageIds(
        mode,
        effectiveContainerId,
        next
      );
    };

  const handleDeleteForEveryone =
    async () => {
      if (!actionTargetMessage) {
        return;
      }

      const target =
        actionTargetMessage;
      if (target.id.startsWith('local-')) {
        Alert.alert('Unsent message', 'Use Delete for me to remove a queued message.');
        return;
      }

      setReactionTargetId(null);
      setActionAnchor(null);

      try {
        const result =
          await (
            supabase as any
          ).rpc(
            'buklod_connect_delete_message_for_everyone_v1',
            {
              p_message_id:
                target.id,
            }
          );

        if (result.error) {
          throw result.error;
        }

        setMessages(current =>
          current.map(item =>
            item.id === target.id
              ? {
                  ...item,
                  body:
                    CONNECT_DELETED_BODY,
                  attachment_path:
                    null,
                  attachment_name:
                    null,
                  attachment_mime:
                    null,
                  attachment_size:
                    null,
                  deleted_at:
                    new Date().toISOString(),
                }
              : item
          )
        );
      }
      catch (e: any) {
        const message =
          String(
            e?.message ?? e ?? ''
          );

        Alert.alert(
          'Delete',
          /function.*does not exist/i.test(
            message
          )
            ? 'Delete for everyone needs the latest database update.'
            : message ||
                'Could not delete message.'
        );
      }
    };

  /* PATCH_167L_R7_OPTIMISTIC_REACTION */
  const reactToMessage =
    async (
      messageId: string,
      reaction: ReactionKey
    ) => {
      /* UI_002_R11_R3_CLOSE_PICKER */
      setReactionTargetId(
        null
      );
      setOptionMenu(
        null
      );

      if (!profileId || !effectiveContainerId) return;
      const requestSession=threadSessionKeyValue;
      const lockKey=JSON.stringify([requestSession,messageId]);
      if(messageReactionBusyRef.current.has(lockKey))return;
      const previous =
        reactions[
          messageId
        ] ?? {
          counts:
            emptyCounts(),
          mine: null,
        };

      const previousSnapshot:
        ReactionSummary = {
          counts: {
            ...previous.counts,
          },
          mine:
            previous.mine,
        };

      const nextMine:
        ReactionKey | null =
          previous.mine ===
          reaction
            ? null
            : reaction;

      const nextCounts = {
        ...previous.counts,
      };

      if (
        previous.mine
      ) {
        nextCounts[
          previous.mine
        ] =
          Math.max(
            0,
            (
              nextCounts[
                previous.mine
              ] ?? 0
            ) - 1
          );
      }

      if (
        nextMine
      ) {
        nextCounts[
          nextMine
        ] =
          (
            nextCounts[
              nextMine
            ] ?? 0
          ) + 1;
      }

      messageReactionBusyRef.current.add(lockKey);
      ++reactionReadSeqRef.current;
      try {
      setReactions(
        current => ({
          ...current,
          [messageId]: {
            counts:
              nextCounts,
            mine:
              nextMine,
          },
        })
      );

      setReactionTargetId(
        null
      );

        const result =
          await setConnectMessageReaction(
            {
              mode,
              containerId:
                effectiveContainerId,
              messageId,
              reaction,
            }
          );

        if (result.error) {
          throw result.error;
        }

        /* PATCH_167L_R10: realtime sync only; no immediate reaction refetch. */
      }
      catch (e: any) {
        if(currentLoadSessionRef.current!==requestSession)return;
        setReactions(
          current => current[messageId]?.mine === nextMine ? ({
            ...current,
            [messageId]: previousSnapshot,
          }) : current
        );

        const message =
          String(
            e?.message ??
            e ??
            'Could not save reaction.'
          );

        const backendMissing =
          /buklod_connect_set_reaction|unsupported reaction|schema cache|does not exist|could not find the function/i
            .test(message);

        Alert.alert(
          'Reaction',
          backendMissing
            ? 'Reaction update is not active yet. Apply the latest Supabase migrations, then try again.'
            : message

        );
      }finally{
        messageReactionBusyRef.current.delete(lockKey);
      }
    };

  const makeLocalMessageId = makeConnectLocalId;

  const appendOptimisticMessage =
    (
      text: string,
      localId: string
    ) => {
      if (!profileId) {
        return;
      }

      setMessages(
        current => [
          ...current,
          {
            id: localId,
            sender_id:
              profileId,
            body: text,
            attachment_path:
              null,
            attachment_name:
              null,
            attachment_mime:
              null,
            attachment_size:
              null,
            created_at:
              new Date()
                .toISOString(),
            delivery_state:
              'pending',
          },
        ]
      );

      followOwnSendRef.current = true;
      requestAnimationFrame(() => {
        listRef.current?.scrollToEnd({
          animated: false,
        });
      });
    };

  const markLocalMessageSent = (localId: string, receipt: ConnectSendReceipt, patch: Partial<Message> = {}) => {
    setMessages(current => {
      if (current.some(item => item.id === receipt.id)) return current.filter(item => item.id !== localId);
      return current.map(item => item.id === localId ? {
        ...item, ...patch, id: receipt.id, created_at: receipt.created_at,
        delivery_state: 'sent', pending_file: null, pending_file_upload: null, pending_album: null, outbox_text: false,
      } : item);
    });
    if (profileId) notifyConnectInboxChanged(profileId);
    void playBuklodCue('message_sent');
  };

  const markLocalMessageFailed =
    (localId: string) => {
      setMessages(
        current =>
          current.map(
            item =>
              item.id ===
              localId
                ? {
                    ...item,
                    delivery_state:
                      'not_sent',
                  }
                : item
          )
      );
      void playBuklodCue('error');
    };

  const insertDraftEmoji =
    (
      emoji: string
    ) => {
      const next =
        `${draftRef.current ?? ''}${emoji}`;

      draftRef.current =
        next;

      setDraft(next);

      setComposerPickerOpen(
        false
      );
    };

  const sendQuickBody = async (text: string) => {
    if (mode !== 'direct' || !profileId || !effectiveContainerId || !text.trim()) return;
    if (isBuklodConnectStandalone) {
      const trimmed = text.trim();
      const key = threadSessionKeyValue + ':quick:' + trimmed;
      if (inflightTextSendsRef.current.has(key)) return;
      inflightTextSendsRef.current.add(key);
      setComposerPickerOpen(false);
      try { await sendCapturedText(trimmed, null); }
      finally { inflightTextSendsRef.current.delete(key); }
      return;
    }
    if (!online) { Alert.alert('Offline', 'Reconnect to send this message.'); return; }
    const trimmed = text.trim();
    const inflightKey = `${threadSessionKeyValue}:quick:${trimmed}`;
    if (inflightTextSendsRef.current.has(inflightKey)) return;
    inflightTextSendsRef.current.add(inflightKey);
    setComposerPickerOpen(false);
    const localId = makeLocalMessageId();
    const sendSession = threadSessionKeyValue;
    appendOptimisticMessage(trimmed, localId);
    try {
      const receipt = await insertConnectMessage(supabase, 'buklod_connect_direct_messages', {
        thread_id: effectiveContainerId, sender_id: profileId, body: trimmed,
        attachment_path: null, attachment_name: null, attachment_mime: null, attachment_size: null,
      }, localId);
      if (currentLoadSessionRef.current === sendSession) markLocalMessageSent(localId, receipt);
    } catch {
      if (currentLoadSessionRef.current === sendSession) markLocalMessageFailed(localId);
    } finally { inflightTextSendsRef.current.delete(inflightKey); }
  };

  const sendConnectGifFile = async (picked: ConnectPickedFile) => {
    if (mode !== 'direct' || !profileId || !effectiveContainerId || sendInFlightRef.current) return;
    if (isBuklodConnectStandalone && Platform.OS !== 'web') {
      setComposerPickerOpen(false);
      sendInFlightRef.current = true;
      const session=threadSessionKeyValue;
      try { await sendCapturedMedia([picked], '', null); }
      finally { if(currentLoadSessionRef.current===session) sendInFlightRef.current=false; }
      return;
    }
    if (!online) { Alert.alert('Offline', 'Reconnect to send this GIF.'); return; }
    setComposerPickerOpen(false);
    sendInFlightRef.current = true;
    setUploadingAttachment(true);
    sendFile(picked, '');
  };

  const sendCatalogGif =
    async (gifId: string) => {
      const item =
        CONNECT_GIF_CATALOG.find(
          entry => entry.id === gifId
        );

      if (!item) {
        return;
      }

      try {
        const picked =
          await downloadConnectCatalogGif(
            item
          );

        await sendConnectGifFile(picked);
      }
      catch (e: any) {
        Alert.alert(
          'GIF',
          e?.message ||
            String(e)
        );
      }
    };

  const sendAvatarReaction =
    (
      key: string
    ) =>
      void sendQuickBody(
        `${AVATAR_REACTION_PREFIX}${key}]]`
      );

  const outboxContext = profileId && effectiveContainerId
    ? { userId: profileId, mode, containerId: effectiveContainerId } : null;
  useFocusEffect(useCallback(() => {
    if (!isBuklodConnectStandalone || !profileId || !effectiveContainerId) return;
    return focusConnectOutboxRoom({ userId: profileId, mode, containerId: effectiveContainerId });
  }, [profileId, mode, effectiveContainerId]));
  useEffect(() => {
    if (!isBuklodConnectStandalone || !profileId || !effectiveContainerId) return;
    return subscribeConnectOutboxReceipt((context, id, receipt) => {
      if (context.userId !== profileId || context.mode !== mode || context.containerId !== effectiveContainerId ||
          currentLoadSessionRef.current !== threadSessionKeyValue) return;
      if (receipt) {
        setMessages(current => current.some(item => item.id === receipt.id)
          ? current.filter(item => item.id !== id)
          : current.map(item => item.id === id ? { ...item, ...receipt.message, id: receipt.id, created_at: receipt.created_at, delivery_state: 'sent', pending_file: null, pending_album: null, pending_file_upload: null, outbox_text: false } : item));
      } else {
        setMessages(current => current.map(item => item.id === id ? { ...item, delivery_state: 'not_sent' } : item));
      }
    });
  }, [profileId, mode, effectiveContainerId, threadSessionKeyValue]);
  const queuedMessageForDisplay = (context: NonNullable<typeof outboxContext>, row: ConnectTextOutboxRow): Message => {
    const media=queuedMediaPreview(context,row);
    const first=media[0];
    return { id:row.id, sender_id:context.userId,body:row.body,created_at:row.created_at,
      delivery_state:row.state==='queued'?'pending':'not_sent',outbox_text:true,
      ...(first ? {attachment_path:first.uri,attachment_name:first.name,attachment_mime:first.mimeType,attachment_size:first.size,
        pending_file:media.length===1?first:null,
        pending_album:media.every(f=>f.mimeType.startsWith('image/'))?media.map((f,i)=>({...f,id:row.id+':'+i})):null}: {}) };
  };
  const drainTextOutbox = () => {
    if (!outboxContext) return;
    const context = outboxContext;
    const session = threadSessionKeyValue;
    const isCurrent = () => currentLoadSessionRef.current === session && roomReadFocusedRef.current;
    const canDrain = () => {
      const state = AppState.currentState;
      return isCurrent() && onlineRef.current && localAuthIdRef.current === context.userId && state !== 'background' && state !== 'inactive';
    };
    const scheduleRetry=(delay:number)=>{
      if(!isCurrent() || !onlineRef.current)return;
      const due=Date.now()+Math.max(350,delay);
      if(outboxRetryTimerRef.current && outboxRetryTimerRef.current.due<=due)return;
      if(outboxRetryTimerRef.current)clearTimeout(outboxRetryTimerRef.current.timer);
      const timer=setTimeout(()=>{outboxRetryTimerRef.current=null;if(isCurrent())outboxDrainRef.current();},Math.max(0,due-Date.now()));
      outboxRetryTimerRef.current={timer,due};
    };
    const asMessage = (row: ConnectTextOutboxRow): Message => queuedMessageForDisplay(context,row);
    void runConnectTextOutboxDrain(context, async () => {
      if (!isCurrent()) return;
      const rows = await readConnectTextOutbox(context);
      if (!isCurrent()) return;
      setMessages(current => {
        const ids = new Set(current.map(row => row.id));
        return [...current, ...rows.filter(row => !ids.has(row.id) && !ids.has(connectServerId(row.id) ?? '')).map(asMessage)];
      });
      for (const row of rows) {
        if (!isCurrent() || !onlineRef.current || AppState.currentState === 'background' || AppState.currentState === 'inactive') break;
        if (row.state !== 'queued') continue;
        if (isBuklodConnectStandalone && connectOutboxRetryDelay(row)>0) {scheduleRetry(connectOutboxRetryDelay(row));continue;}
        const activeKey = session + ':' + row.id;
        if (outboxActiveRef.current.has(activeKey)) continue;
        outboxActiveRef.current.add(activeKey);
        try {
          const latest = await getConnectTextOutboxRow(context, row.id);
          if (!latest || latest.state !== 'queued' || !isCurrent() || !onlineRef.current) continue;
          if (isBuklodConnectStandalone && connectOutboxRetryDelay(latest)>0) {scheduleRetry(connectOutboxRetryDelay(latest));continue;}
          const auth = await supabase.auth.getSession();
          if (auth.error || auth.data.session?.user.id !== context.userId || !isCurrent() || !onlineRef.current) break;
          const receipt = await sendConnectQueuedMessage(context, latest, canDrain);
          await removeConnectQueuedMessage(context, row.id).catch(() => undefined);
          if (currentLoadSessionRef.current === session) markLocalMessageSent(row.id, receipt, receipt.message);
        } catch (error) {
          if (canDrain()) {
            const stillQueued = await getConnectTextOutboxRow(context, row.id).catch(() => null);
            if (stillQueued && currentLoadSessionRef.current === session) {
              const next=isBuklodConnectStandalone?connectOutboxFailure(stillQueued,error):{...row,state: 'failed' as const};
              await storeConnectTextOutbox(context,next).catch(()=>undefined);
              if(next.state==='queued')scheduleRetry(connectOutboxRetryDelay(next));
              else if(currentLoadSessionRef.current===session)markLocalMessageFailed(row.id);
            }
          }
        } finally { outboxActiveRef.current.delete(activeKey); }
      }
    }).catch(() => {
      if (isCurrent()) Alert.alert('Message recovery', 'Saved messages could not be read. Reopen this conversation to retry.');
    });
  };
  outboxDrainRef.current = drainTextOutbox;
  useFocusEffect(useCallback(() => { outboxDrainRef.current(); return ()=>{if(outboxRetryTimerRef.current)clearTimeout(outboxRetryTimerRef.current.timer);outboxRetryTimerRef.current=null;}; }, [threadSessionKeyValue]));
  useEffect(() => { if (offlineHydrated) outboxDrainRef.current(); }, [online, offlineHydrated, threadSessionKeyValue]);
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => { if (state === 'active') outboxDrainRef.current(); });
    return () => listener.remove();
  }, []);

  const sendCapturedText = async (trimmed: string, replyMessage?: Message | null, retryId?: string, retainDraftOnFailure = false): Promise<boolean> => {
    if (!outboxContext || !trimmed) return false;
    const context = outboxContext;
    const session = threadSessionKeyValue;
    const reply = replyMessage === undefined ? replyToRef.current : replyMessage;
    const body = reply?.id && !/^\[\[BUKLOD_REPLY:v1:/i.test(trimmed) ? buildConnectReplyBody(reply.id, trimmed) : trimmed;
    const id = retryId && connectServerId(retryId) ? retryId : makeLocalMessageId();
    const activeKey = session + ':' + id;
    if (outboxActiveRef.current.has(activeKey)) return false;
    outboxActiveRef.current.add(activeKey);
    const row: ConnectTextOutboxRow = { id, body, created_at: new Date().toISOString(), state: 'queued' };
    const local: Message = { id, body, sender_id: context.userId, created_at: row.created_at, delivery_state: 'pending', outbox_text: true };
    setMessages(current => [...current.filter(item => item.id !== id), local]);
    followOwnSendRef.current = true;
    requestAnimationFrame(() => { if (currentLoadSessionRef.current === session) listRef.current?.scrollToEnd({ animated: false }); });
    try {
      if (isBuklodConnectStandalone && !onlineRef.current) {
        // Offline auth snapshot permits local writes only. The drain still
        // requires a fresh SDK session and the backend's RLS on reconnect.
        if (localAuthIdRef.current !== context.userId) throw new Error('Please sign in again.');
      } else {
        const auth = await supabase.auth.getSession();
        if (auth.error || auth.data.session?.user.id !== context.userId) throw new Error('Please sign in again.');
      }
      if (currentLoadSessionRef.current !== session || localAuthIdRef.current !== context.userId) throw new Error('Conversation changed.');
      await storeConnectTextOutbox(context, row);
    } catch (error: any) {
      if (currentLoadSessionRef.current === session) {
        const draftStillPresent = retainDraftOnFailure && String(draftRef.current ?? '').trim() === trimmed;
        if (draftStillPresent) setMessages(current => current.filter(item => item.id !== id));
        else setMessages(current => current.map(item => item.id === id ? { ...item, outbox_text: false, delivery_state: 'not_sent' } : item));
        Alert.alert('Message not queued', error?.message ?? 'Local storage is unavailable.');
      }
      return false;
    } finally { outboxActiveRef.current.delete(activeKey); }
    if (currentLoadSessionRef.current === session) outboxDrainRef.current();
    return true;
  };

  const sendCapturedMedia = async (picks: ConnectPickedFile[], text: string, reply: Message | null): Promise<boolean> => {
    if (!outboxContext || localAuthIdRef.current!==outboxContext.userId || !picks.length) return false;
    const context=outboxContext;
    const session=threadSessionKeyValue;
    const isCurrent=()=>currentLoadSessionRef.current===session && localAuthIdRef.current===context.userId;
    const id=makeLocalMessageId();
    const row:ConnectTextOutboxRow={id,body:reply?.id?buildConnectReplyBody(reply.id,text):text,created_at:new Date().toISOString(),state:'queued'};
    try {
      const durable=await stageConnectMedia(context,row,picks,isCurrent);
      if(isCurrent()) {
        setMessages(current=>[...current.filter(item=>item.id!==id),queuedMessageForDisplay(context,durable)]);
        followOwnSendRef.current=true;
        requestAnimationFrame(()=>{if(isCurrent())listRef.current?.scrollToEnd({animated:false});});
        outboxDrainRef.current();
      }
      return true;
    } catch(error:any) {
      if(isCurrent()) Alert.alert('Attachment not queued',error?.message??'Local storage is unavailable.');
      return false;
    }
  };

  const sendAlbum =
    (
      album: ComposerPhoto[],
      caption: string,
      replyMessage?: Message | null,
      retryId?: string,
    ) => {
      if (
        !profileId ||
        !effectiveContainerId ||
        !album.length
      ) {
        return;
      }

      const localId = retryId && connectServerId(retryId) ? retryId : makeLocalMessageId();
      const sendSession = threadSessionKeyValue;
      const snapshot =
        album.map(photo => ({
          ...photo,
        }));
      const first =
        snapshot[0];
      const reply =
        replyMessage === undefined ? replyToRef.current : replyMessage;
      const outboundCaption =
        reply?.id
          ? buildConnectReplyBody(
              reply.id,
              caption
            )
          : caption;

      setAttachmentUrls(
        current => {
          const next = {
            ...current,
          };

          for (const photo of snapshot) {
            next[photo.uri] =
              photo.uri;
          }

          return next;
        }
      );

      setMessages(
        current => [
          ...current,
          {
            id: localId,
            sender_id:
              profileId,
            body: outboundCaption,
            attachment_path:
              first.uri,
            attachment_name:
              first.name,
            attachment_mime:
              first.mimeType,
            attachment_size:
              first.size,
            created_at:
              new Date()
                .toISOString(),
            delivery_state:
              'pending',
            pending_album:
              snapshot,
          },
        ]
      );

      followOwnSendRef.current = true;
      requestAnimationFrame(() => {
        listRef.current?.scrollToEnd({
          animated: false,
        });
      });

      void (async () => {
        try {
          const uploaded: Array<{
            path: string;
            name: string;
            mimeType: string;
            size: number;
          }> = [];

          const writeAlbum = (
            nextAlbum: ComposerPhoto[]
          ) => {
            if (currentLoadSessionRef.current !== sendSession) return;
            setMessages(current =>
              current.map(item =>
                item.id === localId
                  ? {
                      ...item,
                      pending_album: nextAlbum,
                    }
                  : item
              )
            );
          };

          for (
            let index = 0;
            index < snapshot.length;
            index += 1
          ) {
            const photo = snapshot[index];

            if (photo.storageMeta?.path) {
              uploaded.push(photo.storageMeta);
              continue;
            }

            snapshot[index] = {
              ...photo,
              uploadState: 'uploading',
            };
            writeAlbum([...snapshot]);

            try {
              const row = await uploadConnectFile({
                mode,
                containerId: effectiveContainerId,
                file: photo,
                uniqueKey: `${Date.now()}-${index}-${Math.random()
                  .toString(36)
                  .slice(2, 8)}`,
              });

              snapshot[index] = {
                ...photo,
                storagePath: row.path,
                storageMeta: row,
                uploadState: 'uploaded',
              };
              uploaded.push(row);
              writeAlbum([...snapshot]);
              if (currentLoadSessionRef.current === sendSession) setAttachmentUrls(current => ({
                ...current,
                [row.path]: photo.uri,
              }));
            } catch (uploadError) {
              snapshot[index] = {
                ...photo,
                uploadState: 'failed',
              };
              writeAlbum([...snapshot]);
              throw uploadError;
            }
          }

          if (uploaded.length !== snapshot.length) {
            throw new Error('Photo upload did not finish.');
          }

          const paths = uploaded.map(row => row.path);
          const replyPrefix = outboundCaption.match(/^\[\[BUKLOD_REPLY:v1:[^\]]+\]\](?:\n|$)/i);
          const plainCaption = replyPrefix ? outboundCaption.slice(replyPrefix[0].length) : outboundCaption;
          const body = encodeConnectAlbumBody(paths, plainCaption);
          const outbound = replyPrefix ? replyPrefix[0].trimEnd() + '\n' + body : body;
          const table =
            mode === 'direct'
              ? 'buklod_connect_direct_messages'
              : 'buklod_connect_scope_messages';
          const payload: any = {
            sender_id:
              profileId,
            body: outbound,
            attachment_path:
              uploaded[0].path,
            attachment_name:
              uploaded[0].name,
            attachment_mime:
              uploaded[0].mimeType,
            attachment_size:
              uploaded[0].size,
          };

          if (mode === 'direct') {
            payload.thread_id =
              effectiveContainerId;
          }
          else {
            payload.scope_id =
              effectiveContainerId;
          }

          const receipt = await insertConnectMessage(supabase, table, payload, localId);
          if (currentLoadSessionRef.current === sendSession) markLocalMessageSent(localId, receipt, {
            body: outbound, attachment_path: uploaded[0].path, attachment_name: uploaded[0].name,
            attachment_mime: uploaded[0].mimeType, attachment_size: uploaded[0].size,
          });
        } catch {
          if (currentLoadSessionRef.current === sendSession) markLocalMessageFailed(localId);
        }
      })();
    };

  // Retrying a file reuses the uploaded storage object when only the DB insert failed.
  // Never consume an unrelated composer draft or attach it to the failed message.
  const sendFile = (savedFile: ConnectPickedFile, savedText: string, previouslyUploaded?: ComposerPhoto['storageMeta'], retryId?: string) => {
    if (!profileId || !effectiveContainerId) {
      sendInFlightRef.current = false;
      return;
    }
    const sendSession = threadSessionKeyValue;
    const localId = retryId && connectServerId(retryId) ? retryId : makeLocalMessageId();
    const isImage =
      savedFile.mimeType
        .toLowerCase()
        .startsWith(
          'image/'
        );

    if (isImage) {
      setAttachmentUrls(
        current => ({
          ...current,
          [savedFile.uri]:
            savedFile.uri,
        })
      );
    }

    setMessages(
      current => [
        ...current,
        {
          id: localId,
          sender_id:
            profileId,
          body: savedText,
          attachment_path:
            savedFile.uri,
          attachment_name:
            savedFile.name,
          attachment_mime:
            savedFile.mimeType,
          attachment_size:
            savedFile.size,
          created_at:
            new Date()
              .toISOString(),
          delivery_state:
            'pending',
          pending_file: savedFile,
          pending_file_upload: previouslyUploaded ?? null,
          pending_album:
            isImage
              ? [
                  {
                    ...savedFile,
                    id: localId,
                  },
                ]
              : null,
        },
      ]
    );

    followOwnSendRef.current = true;
    requestAnimationFrame(() => {
      listRef.current?.scrollToEnd({
        animated: false,
      });
    });

    void (async () => {
      try {
        const uploaded = previouslyUploaded ??
          await uploadConnectFile(
            {
              mode,
              containerId:
                effectiveContainerId,
              file:
                savedFile,
            }
          );

        if (currentLoadSessionRef.current === sendSession) {
          setMessages(current => current.map(item => item.id === localId ? { ...item, pending_file_upload: uploaded } : item));
        }
        if (isImage && currentLoadSessionRef.current === sendSession) {
          setAttachmentUrls(
            current => ({
              ...current,
              [uploaded.path]:
                savedFile.uri,
            })
          );
        }

        const table =
          mode === 'direct'
            ? 'buklod_connect_direct_messages'
            : 'buklod_connect_scope_messages';

        const payload: any = {
          sender_id:
            profileId,
          body:
            savedText,
          attachment_path:
            uploaded.path,
          attachment_name:
            uploaded.name,
          attachment_mime:
            uploaded.mimeType,
          attachment_size:
            uploaded.size,
        };

        if (
          mode === 'direct'
        ) {
          payload.thread_id =
            effectiveContainerId;
        }
        else {
          payload.scope_id =
            effectiveContainerId;
        }

        const receipt = await insertConnectMessage(supabase, table, payload, localId);
        if (currentLoadSessionRef.current !== sendSession) return;
        markLocalMessageSent(localId, receipt, {
          attachment_path: uploaded.path, attachment_name: uploaded.name,
          attachment_mime: uploaded.mimeType, attachment_size: uploaded.size,
        });
      }
      catch (e: any) {
        if (currentLoadSessionRef.current !== sendSession) return;
        markLocalMessageFailed(
          localId
        );

        Alert.alert(
          'Send Message',
          e?.message ||
            String(e)
        );
      }
      finally {
        if (currentLoadSessionRef.current === sendSession) {
          sendInFlightRef.current = false;
          setUploadingAttachment(false);
        }
      }
    })();

  };

  const retryFailedMessage = (item: Message) => {
    if (item.delivery_state !== 'not_sent' || !profileId || !effectiveContainerId || retriedMessageIdsRef.current.has(item.id)) return;
    if (!messagesRef.current.some(row => row.id === item.id && row.delivery_state === 'not_sent')) return;
    if (!online) {
      Alert.alert('Offline', 'Reconnect to retry this message.');
      return;
    }
    if (isBuklodConnectStandalone && item.outbox_text && outboxContext) {
      const context=outboxContext;
      const session=threadSessionKeyValue;
      const key=session+':'+item.id;
      if(outboxActiveRef.current.has(key))return;
      outboxActiveRef.current.add(key);
      void runConnectTextOutboxDrain(context,async()=>{
        if(currentLoadSessionRef.current!==session || localAuthIdRef.current!==context.userId)return;
        const row=await getConnectTextOutboxRow(context,item.id);
        if(!row || row.state!=='failed')return;
        await storeConnectTextOutbox(context,{...row,state:'queued',attempts:0,retry_at:0});
        if(currentLoadSessionRef.current===session)setMessages(current=>current.map(m=>m.id===item.id?{...m,delivery_state:'pending'}:m));
      }).catch(()=>{if(currentLoadSessionRef.current===session)Alert.alert('Retry unavailable','Saved message could not be updated.');}).finally(()=>{
        outboxActiveRef.current.delete(key);
        if(currentLoadSessionRef.current===session)outboxDrainRef.current();
      });
      return;
    }
    const caption = parseConnectAlbumBody(item.body).caption.trim();
    if (item.pending_file && sendInFlightRef.current) return;
    if (item.pending_file && !item.pending_file_upload && !item.pending_file.uri) {
      Alert.alert('Attachment unavailable', 'Select the original file again. The failed message has been kept.');
      return;
    }
    if (!item.pending_file && !item.pending_album?.length && item.attachment_name) {
      Alert.alert('Attachment unavailable', 'Select the original file again to resend it. The failed message has been kept.');
      return;
    }
    if (!item.pending_file && !item.pending_album?.length && !caption) return;
    // Synchronous claim prevents a double tap from enqueuing the same failed row twice.
    retriedMessageIdsRef.current.add(item.id);
    if (retriedMessageIdsRef.current.size > 500) {
      const oldest = retriedMessageIdsRef.current.values().next().value;
      if (oldest) retriedMessageIdsRef.current.delete(oldest);
    }
    messagesRef.current = messagesRef.current.filter(row => row.id !== item.id);
    setMessages(current => current.filter(row => row.id !== item.id));
    retriedMessageIdsRef.current.delete(item.id);
    if (item.pending_file) {
      sendInFlightRef.current = true;
      sendFile(item.pending_file, item.body, item.pending_file_upload, item.id);
      return;
    }
    if (item.pending_album?.length) {
      sendAlbum(item.pending_album, caption, null, item.id);
      return;
    }
    sendCapturedText(caption, null, item.id);
  };

  const send =
    () => {
      if (
        sendInFlightRef.current
      ) {
        return;
      }

      if (
        !profileId ||
        !effectiveContainerId
      ) {
        return;
      }

      const currentPhotos =
        photosRef.current;
      const currentFile =
        fileRef.current;
      const text =
        String(
          draftRef.current ??
            ''
        ).trim();

      if (
        !text &&
        !currentFile &&
        !currentPhotos.length
      ) {
        return;
      }

      if (isBuklodConnectStandalone && Platform.OS !== 'web' && (currentFile || currentPhotos.length)) {
        sendInFlightRef.current=true;
        const session=threadSessionKeyValue;
        const capturedDraft=draftRef.current;
        const reply=replyToRef.current;
        const picks=currentPhotos.length?currentPhotos:currentFile?[currentFile]:[];
        void sendCapturedMedia(picks,text,reply).then(saved=>{
          if(!saved || currentLoadSessionRef.current!==session)return;
          if(draftRef.current===capturedDraft){draftRef.current='';setDraft('');}
          if(replyToRef.current?.id===reply?.id)setReplyTo(null);
          if(photosRef.current===currentPhotos){photosRef.current=[];setPhotos([]);}
          if(fileRef.current===currentFile){fileRef.current=null;setFile(null);}
        }).finally(()=>{if(currentLoadSessionRef.current===session)sendInFlightRef.current=false;});
        return;
      }
      if (!online && (currentFile || currentPhotos.length)) {
        Alert.alert(
          'Offline',
          'Your attachment is still selected. Reconnect to send it.'
        );
        return;
      }

      // Keep the keyboard open while the optimistic message is inserted.
      // Otherwise a keyboard resize can leave the latest row off-screen.

      sendInFlightRef.current =
        true;
      const activeReply =
        replyToRef.current;

      if (currentPhotos.length) {
        setReplyTo(null);
        const savedPhotos =
          currentPhotos.map(
            photo => ({
              ...photo,
            })
          );
        const savedText =
          text;

        draftRef.current = '';
        photosRef.current = [];
        fileRef.current = null;
        setDraft('');
        setPhotos([]);
        setFile(null);
        sendAlbum(
          savedPhotos,
          savedText,
          activeReply
        );
        sendInFlightRef.current =
          false;
        return;
      }

      if (currentFile) {
        setReplyTo(null);
        const savedText = activeReply?.id ? buildConnectReplyBody(activeReply.id, text) : text;
        draftRef.current = '';
        fileRef.current = null;
        setDraft('');
        setFile(null);
        sendFile(currentFile, savedText);
        return;
      }

      // Keep the draft until the outbox write succeeds; a full disk, lost
      // session or an interrupted write must not silently consume typed text.
      const capturedDraft = draftRef.current;
      const sendSession = threadSessionKeyValue;
      void sendCapturedText(text, activeReply, undefined, true).then(saved => {
        if (!saved || currentLoadSessionRef.current !== sendSession) return;
        if (draftRef.current === capturedDraft) {
          draftRef.current = '';
          setDraft('');
          if (replyToRef.current?.id === activeReply?.id) setReplyTo(null);
        }
      }).finally(() => {
        if (currentLoadSessionRef.current === sendSession) sendInFlightRef.current = false;
      });
    };

  /* PATCH_172H_ORGANIZATION_SCOPE_FLAG */
  const organizationScope =
    mode === 'scope' &&
    (
      subtitle
        .toUpperCase()
        .startsWith(
          'ORGANIZATION'
        ) ||
      subtitle
        .toUpperCase()
        .startsWith(
          'SUB_ORGANIZATION'
        ) ||
      subtitle
        .toUpperCase()
        .startsWith(
          'SUB-ORGANIZATION'
        ) ||
      subtitle
        .toUpperCase()
        .startsWith(
          'SUB ORG'
        ) ||
      subtitle
        .toUpperCase()
        .startsWith(
          'SUB_ORG'
        ) ||
      subtitle
        .toUpperCase()
        .startsWith(
          'SUB-ORG'
        )
    );

  /* PATCH_172I_CLUSTER_SCOPE_FLAG */
  const clusterScope =
    mode === 'scope' &&
    subtitle
      .toUpperCase()
      .startsWith(
        'CLUSTER'
      );

  const managedCompactScope =
    organizationScope ||
    clusterScope;

  const embeddedInWorkspace =
    managedCompactScope &&
    Boolean(onBackOverride);

  return (
    <ConnectThreadBackground
      style={{
        // Composer docks itself via composerDockBottom; avoid double-counting
        // phone-nav padding under an absolutely positioned write row.
        paddingBottom: 0,
      }}
    >
      <ConnectThreadHeader
        scopeId={mode === 'scope' ? effectiveContainerId : null}
        title={title}
        subtitle={subtitle}
        showSubtitle={!managedCompactScope}
        compactEmbedded={embeddedInWorkspace}
        paddingTop={
          embeddedInWorkspace
            ? 4
            : Math.max(insets.top, 12)
        }
        otherUserId={mode === 'direct' ? otherUserId : null}
        showDirectCalls={mode === 'direct' && !!otherUserId && safetyState?.contact_allowed !== false}
        callStarting={directCallStarting}
        onBack={leaveThread}
        onOpenLibrary={() => setLibraryOpen(true)}
        onAudioCall={() => void startDirectCall('audio')}
        onVideoCall={() => void startDirectCall('video')}
        appearanceSlot={
          <ConnectThemeSelectorButton
            threadId={effectiveContainerId}
          />
        }
        rightSlot={
          mode === 'direct' && otherUserId ? (
            <ConnectSafetyMenu key={profileId+':'+otherUserId} peer={otherUserId} onState={setSafetyState} onReport={()=>setReportTarget({type:'connect_user',id:otherUserId})}/>
          ) : managedCompactScope && officeEnabled ? (
            <View style={styles.headerActions}>
              <ConnectPressable
                accessibilityLabel="Open Organizer Office"
                onPress={() =>
                  router.push({
                    pathname: '/office/[scopeId]',
                    params: { scopeId: effectiveContainerId },
                  } as any)
                }
                style={styles.headerButton}
              >
                <MaterialCommunityIcons
                  name="briefcase-outline"
                  size={23}
                  color={theme.accent}
                />
              </ConnectPressable>
              <BuklodScopeCallLauncher
                scopeId={effectiveContainerId}
                title={title}
                compact
              />
            </View>
          ) : undefined
        }
      />

      <ConnectThreadLibrary
        key={threadSessionKeyValue}
        visible={libraryOpen}
        messages={visibleMessages}
        offline={isBuklodConnectStandalone && !online}
        hasOlder={hasOlder}
        loadingOlder={loadingOlder}
        onLoadOlder={() => void loadOlder()}
        onClose={() => setLibraryOpen(false)}
        onSelect={id => {
          focusedMessageRef.current = null;
          focusMessageAttemptsRef.current = 0;
          scrollIndexRecoveryRef.current = { index: -1, attempts: 0 };
          setLibraryFocusId(id);
          setLibraryOpen(false);
          if (targetFocusMessageId === id) {
            const index = visibleMessages.findIndex(row => row.id === id);
            if (index >= 0) requestAnimationFrame(() => listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.4 }));
          }
        }}
      />

      {/* PATCH_172G_ORG_AUTOMATIC_NOTE */}
      {/* PATCH_172I_CLUSTER_AUTO_ROOM_MATCH */}
      {!managedCompactScope && (
        mode === 'scope' &&
       !(
         subtitle.toUpperCase().startsWith('ORGANIZATION') ||
         subtitle.toUpperCase().startsWith('SUB_ORGANIZATION') ||
         subtitle.toUpperCase().startsWith('SUB-ORGANIZATION') ||
         subtitle.toUpperCase().startsWith('SUB ORG') ||
         subtitle.toUpperCase().startsWith('SUB_ORG') ||
         subtitle.toUpperCase().startsWith('SUB-ORG')
       ) && (
        <View
          style={
            styles.note
          }
        >
          <MaterialCommunityIcons
            name="shield-check-outline"
            size={17}
            color={
              theme.accent
            }
          />

          <Text
            style={
              styles.noteText
            }
          >
            Automatic room. It cannot be manually left while your membership is active.
          </Text>
        </View>
      )
      )}

      {/* PATCH_172G_ORG_OFFICE_ROW */}
      {/* PATCH_172I_CLUSTER_OFFICE_ROW_MATCH */}
      {!managedCompactScope && (
        mode === 'scope' &&
       officeEnabled &&
       subtitle.toUpperCase().startsWith('CLUSTER') && (
        <Pressable
          accessibilityLabel="Open Organizer Office files"
          onPress={() =>
            router.push({
              pathname:
                '/office/[scopeId]',
              params: {
                scopeId:
                  effectiveContainerId,
              },
            } as any)
          }
          style={
            styles.note
          }
        >
          <MaterialCommunityIcons
            name="folder-multiple-outline"
            size={18}
            color={
              theme.accent
            }
          />

          <Text
            style={
              styles.noteText
            }
          >
            Organizer Office {String.fromCodePoint(0x2022)} Files, folders, reports, forms, archive and secure sharing
          </Text>

          <MaterialCommunityIcons
            name="chevron-right"
            size={19}
            color={
              theme.accent
            }
          />
        </Pressable>
      )
      )}
      {/* PATCH_168E_SCOPE_CONNECT_CALLS_MOUNT */}
      {/* PATCH_172H_ORG_NO_CALL_CARD */}
      {/* PATCH_172I_CLUSTER_NO_CALL_CARD */}
      {!managedCompactScope && (
        mode === 'scope' &&
      !organizationScope && officeEnabled ? (
        <BuklodScopeCallLauncher
          scopeId={effectiveContainerId}
          title={title}
        />
      ) : null
      )}
      <View
        ref={threadBodyRef}
        onLayout={() => {
          resyncComposerInset();
        }}
        style={{ flex: 1 }}
      >
<FlatList
        key={threadSessionKeyValue}
        ref={listRef}
        onLayout={(event) => {
          viewportHeightRef.current = event.nativeEvent.layout.height;
          if (pinLatestOnOpenRef.current) {
            scheduleInitialAnchor();
            return;
          }
          if (followingLatest()) {
            requestAnimationFrame(followComposerToLatest);
          }
        }}
        style={{ flex: 1, opacity: listAnchored ? 1 : 0 }}
        scrollEnabled={listAnchored}
        viewabilityConfig={latestViewabilityConfig}
        onViewableItemsChanged={onLatestViewabilityChanged}
        data={visibleMessages}
        keyboardShouldPersistTaps="always"
        keyboardDismissMode="none"
        removeClippedSubviews={false}
        initialNumToRender={Math.max(24, FLATLIST_TUNING.connectThread.initialNumToRender)}
        maxToRenderPerBatch={
          FLATLIST_TUNING.connectThread.maxToRenderPerBatch
        }
        updateCellsBatchingPeriod={
          FLATLIST_TUNING.connectThread.updateCellsBatchingPeriod
        }
        windowSize={
          FLATLIST_TUNING.connectThread.windowSize
        }
        keyExtractor={
          item =>
            item.id
        }
        onScrollToIndexFailed={info=>{
          if (!visibleMessages.length) return;
          const index = Math.min(info.index, visibleMessages.length - 1);
          const recovery = scrollIndexRecoveryRef.current;
          if (recovery.index !== index) { recovery.index = index; recovery.attempts = 0; }
          if (recovery.attempts >= 3) return;
          recovery.attempts += 1;
          const session = threadSessionKeyValue;
          const targetId = visibleMessages[index]?.id;
          listRef.current?.scrollToOffset({ offset: Math.max(0, info.averageItemLength * index), animated: false });
          requestAnimationFrame(() => {
            if (currentLoadSessionRef.current !== session) return;
            const next = messagesRef.current.filter(row => !hiddenMessageIds.has(row.id)).findIndex(row => row.id === targetId);
            if (next >= 0) listRef.current?.scrollToIndex?.({ index: next, animated: true, viewPosition: 0.4 });
          });
        }}
        contentContainerStyle={[
          styles.messages,
          {
            paddingBottom: composerMeasuredHeight + composerDockBottom + 8,
          },
        ]}
        ListHeaderComponent={
          hasOlder || loadingOlder ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Load earlier messages"
              disabled={loadingOlder}
              onPress={() => {
                void loadOlder();
              }}
              style={{
                minHeight: 44,
                paddingVertical: 12,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {loadingOlder ? (
                <ActivityIndicator color={theme.accent} />
              ) : (
                <Text
                  style={{
                    color: theme.accent,
                    fontSize: 13,
                    fontWeight: '800',
                  }}
                >
                  Load earlier messages
                </Text>
              )}
            </Pressable>
          ) : null
        }
        onContentSizeChange={(_width, height) => {
          const previous = contentHeightRef.current;
          const delta = previous > 0 ? height - previous : 0;
          contentHeightRef.current = height;

          if (followOwnSendRef.current && pendingOlderAnchorRef.current) {
            // Own send beats a prior, potentially stale history-prepend offset.
            pendingOlderAnchorRef.current = null;
            suppressStickRef.current = false;
          }
          if (pendingOlderAnchorRef.current) {
            const anchor = pendingOlderAnchorRef.current;
            // Consume the prepend anchor even if the measured height did not
            // change (hidden/zero-height rows). Never leak it into a later
            // keyboard, media, or incoming-message resize.
            pendingOlderAnchorRef.current = null;
            suppressStickRef.current = false;
            const offset = connectOlderPrependScrollOffset(anchor, height);
            if (offset !== null) {
              listRef.current?.scrollToOffset({
                offset,
                animated: false,
              });
            }
            // Never also stick to latest after a history prepend.
            return;
          }

          if (suppressStickRef.current) {
            suppressStickRef.current = false;
            return;
          }

          if (pinLatestOnOpenRef.current) {
            scheduleInitialAnchor();
            return;
          }

          if (followOwnSendRef.current) {
            followOwnSendRef.current = false;
            listRef.current?.scrollToEnd({
              animated: false,
            });
            nearBottomRef.current = true;
            setAwayFromLatest(false);
            setNewWhileAway(0);
            if (listAnchoredRef.current) {
              pendingVisibleReadRef.current = 'own-send';
              setTimeout(() => {
                markVisibleRoomRead('own-send');
              }, 32);
            }
            return;
          }

          if (followingLatest()) {
            // Give FlatList a frame to apply the resized content dimensions.
            requestAnimationFrame(followComposerToLatest);
            return;
          }
          const action = connectScrollAction({
            intent: 'content',
            nearBottom: nearBottomRef.current,
            initialSettled: initialLoadSettledRef.current,
            userInteracting:
              userDraggingRef.current || userMomentumRef.current,
          });

          if (action === 'stick-end' && delta > 1) {
            listRef.current?.scrollToEnd({
              animated: false,
            });
            const pending = pendingVisibleReadRef.current;
            if (pending && listAnchoredRef.current) {
              setTimeout(() => {
                if (nearBottomRef.current) {
                  markVisibleRoomRead(pending);
                }
              }, 32);
            }
          }
        }}
        ListEmptyComponent={
          <View
            style={
              styles.empty
            }
          >
            {hiddenMessageCount > 0 ? (
              <>
                <Text
                  style={
                    styles.emptyTitle
                  }
                >
                  {hiddenMessageCount}{' '}
                  hidden message
                  {hiddenMessageCount === 1
                    ? ''
                    : 's'}
                </Text>
                <Pressable
                  onPress={() =>
                    void handleRestoreHiddenMessages()
                  }
                  style={
                    styles.restoreButton
                  }
                >
                  <Text
                    style={
                      styles.restoreButtonText
                    }
                  >
                    Restore chat history
                  </Text>
                </Pressable>
              </>
            ) : historyLoadError ? (
              <>
                <Text style={styles.emptyTitle}>{historyLoadError}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Retry loading messages"
                  onPress={() => void load()}
                  style={styles.restoreButton}
                >
                  <Text style={styles.restoreButtonText}>Retry messages</Text>
                </Pressable>
              </>
            ) : (
              <Text
                style={
                  styles.emptyTitle
                }
              >
                Start the conversation
              </Text>
            )}
          </View>
        }
        
        onScroll={(event) => {
          const {
            contentOffset,
            contentSize,
            layoutMeasurement,
          } = event.nativeEvent;

          const previousOffset = connectScrollOffsetRef.current;
          connectScrollOffsetRef.current = contentOffset.y;
          viewportHeightRef.current = layoutMeasurement.height;
          if (pinLatestOnOpenRef.current) {
            if (initialLoadSettledRef.current && contentSize.height > 0 &&
                latestVisibleMessageIdRef.current !== null &&
                viewableMessageIdsRef.current.has(latestVisibleMessageIdRef.current) &&
                contentSize.height - (Math.max(0, contentOffset.y) + layoutMeasurement.height) <= 2) {
              finishInitialAnchor(true);
            } else {
              scheduleInitialAnchor();
            }
            return;
          }
          if (userDraggingRef.current || userMomentumRef.current) {
            if (contentOffset.y < previousOffset - 2) {
              userScrolledUpRef.current = true;
            }
            composerFollowsLatestRef.current = false;
            pendingLatestScrollRef.current = false;
          }

          const distanceFromBottom =
            contentSize.height -
            (
              contentOffset.y +
              layoutMeasurement.height
            );

          const nearBottom =
            distanceFromBottom <= CONNECT_NEAR_BOTTOM_PX;
          const wasNearLatest = nearBottomRef.current;
          nearBottomRef.current = nearBottom;
          if (nearBottom && listAnchoredRef.current) {
            pendingLatestScrollRef.current = false;
            if (!userDraggingRef.current && !userMomentumRef.current) {
              userScrolledUpRef.current = false;
            }
          }

          if (
            nearBottom &&
            !wasNearLatest &&
            listAnchoredRef.current
          ) {
            markVisibleRoomRead('returned-to-latest');
          }

          if (nearBottom) {
            if (awayFromLatest || newWhileAway > 0) {
              setAwayFromLatest(false);
              setNewWhileAway(0);
            }
          } else if (!followingLatest() && !awayFromLatest && listAnchored) {
            setAwayFromLatest(true);
          }

          if (
            contentOffset.y <= CONNECT_LOAD_OLDER_PX &&
            hasOlder &&
            !loadingOlderRef.current &&
            listAnchoredRef.current &&
            !pinLatestOnOpenRef.current &&
            userScrolledUpRef.current
          ) {
            userScrolledUpRef.current = false;
            void loadOlder();
          }
        }}
        scrollEventThrottle={16}
        onScrollBeginDrag={() => { userDraggingRef.current = true; }}
        onScrollEndDrag={() => { userDraggingRef.current = false; }}
        onMomentumScrollBegin={() => { userMomentumRef.current = true; }}
        onMomentumScrollEnd={() => { userMomentumRef.current = false; }}
        bounces={false}
        overScrollMode="never"
        // Never let native row anchoring fight our explicit latest scroll.
        // Prepending history preserves the visible offset once above.
        renderItem={({
          item,
          index,
        }) => {
          const own =
            item.sender_id ===
            profileId;

          const previous = visibleMessages[index - 1];
          const next = visibleMessages[index + 1];
          const dayHeading =
            hiblaCalendarDay(item.created_at) !==
            (previous ? hiblaCalendarDay(previous.created_at) : null)
              ? hiblaDayHeading(item.created_at)
              : null;
          const grouping = connectBubbleGrouping({
            senderId: item.sender_id,
            createdAt: item.created_at,
            previous: previous
              ? {
                  senderId: previous.sender_id,
                  createdAt: previous.created_at,
                }
              : null,
            next: next
              ? {
                  senderId: next.sender_id,
                  createdAt: next.created_at,
                }
              : null,
          });
          // Unsaved, pending, and failed messages have no server Seen receipt.
          const hasConfirmedDelivery =
            !item.id.startsWith('local-') &&
            item.delivery_state !== 'pending' &&
            item.delivery_state !== 'not_sent';
          const seenReaders =
            mode === 'scope' && own && hasConfirmedDelivery && scopeReadersAvailable
              ? isClusterConnect
                ? scopeReaders.filter(reader =>
                    reader.userId !== profileId &&
                    roomCursorCoversMessage(item.created_at, reader.lastReadAt)
                  )
                : readersForMessageWindow({
                    messageCreatedAt: item.created_at,
                    nextMessageCreatedAt: next?.created_at ?? null,
                    readers: scopeReaders,
                    selfUserId: profileId,
                  })
              : [];

          const messageDeleted =
            isConnectDeletedMessage(
              item
            );

          const parsedReply =
            parseConnectReplyBody(
              item.body
            );
          const messageBody =
            parsedReply.text;
          const replySource =
            parsedReply.replyToId
              ? messageById.get(
                  parsedReply.replyToId
                )
              : null;
          const replyQuote =
            parsedReply.replyToId
              ? {
                  senderName:
                    replySource?.sender_id ===
                    profileId
                      ? 'You'
                      : resolvePersonDisplayName(
                          replySource?.sender_name ??
                            title,
                          replySource?.sender_id,
                        ),
                  text:
                    getConnectMessagePreview(
                      replySource ?? {
                        id:
                          parsedReply.replyToId,
                        sender_id: '',
                        body: '',
                      }
                    ),
                }
              : null;

          const summary =
            reactions[
              item.id
            ] ?? {
              counts:
                emptyCounts(),
              mine: null,
            };

          const totalReactions =
            REACTION_KEYS.reduce(
              (
                total,
                key
              ) =>
                total +
                (
                  summary.counts[
                    key
                  ] ??
                  0
                ),
              0
            );

          const hasMine =
            summary.mine !==
            null;

          const mineReaction =
            summary.mine
              ? REACTIONS.find(
                  reaction =>
                    reaction.key ===
                    summary.mine
                ) ?? null
              : null;

          const isPhoto =
            String(
              item
                .attachment_mime ??
                ''
            ).startsWith(
              'image/'
            ) ||
            !!item.pending_album?.length ||
            parseConnectAlbumBody(
              messageBody
            ).paths.length > 0;

          const albumCaption =
            parseConnectAlbumBody(
              messageBody
            ).caption;

          const photoSlots =
            item.pending_album?.length
              ? item.pending_album.map(photo => ({
                  key: photo.id,
                  uri: photo.uri,
                  failed: photo.uploadState === 'failed',
                }))
              : connectPhotoSlots({
                  paths: getConnectMessageImagePaths(item),
                  urls: attachmentUrls,
                  failed: failedAttachmentPaths,
                }).map(slot=>({...slot,cacheKey:isBuklodConnectStandalone && Platform.OS!=='web'?connectCachedPhotoKey(profileId,mode,effectiveContainerId,slot.key)??undefined:undefined}));
          const photoUrls = photoSlots
            .map(slot => slot.uri)
            .filter((uri): uri is string => !!uri);

          /* PATCH_172A_AVATAR_BUBBLE */
          const avatarReaction =
            messageDeleted
              ? null
              : parseAvatarReaction(
                  messageBody
                );

          /* PATCH_172A_R5_STANDALONE_REACTION */
          const standaloneEmojiReaction =
            mode === 'direct' &&
            !messageDeleted &&
            !avatarReaction &&
            !item.attachment_path &&
            (
              (
                QUICK_SEND_EMOJIS as readonly string[]
              ).includes(
                messageBody.trim()
              ) ||
              (
                EXTENDED_SEND_EMOJIS as readonly string[]
              ).includes(
                messageBody.trim()
              )
            );

          const standaloneReaction =
            mode === 'direct' &&
            (
              !!avatarReaction ||
              standaloneEmojiReaction
            );
          const imageUrl =
            item.attachment_path
              ? attachmentUrls[
                  item
                    .attachment_path
                ] ??
                null
              : null;
          const uploadedAlbumCount =
            item.pending_album?.filter(
              photo => photo.uploadState === 'uploaded'
            ).length ?? 0;
          const deliveryLabel =
            own && item.delivery_state === 'not_sent'
              ? '\u2022 Not sent'
              : own && item.delivery_state === 'pending'
                ? item.outbox_text && !online ? '\u2022 Queued offline' : item.pending_album && item.pending_album.length > 1
                  ? `\u2022 Sending ${uploadedAlbumCount}/${item.pending_album.length}`
                  : '\u2022 Sending'
                : own && mode === 'scope' && isClusterConnect &&
                    grouping.endsGroup && !messageDeleted && !seenReaders.length
                  ? '\u2022 Sent'
                : own && mode === 'direct' && grouping.endsGroup
                  ? (
                      hasConfirmedDelivery && directPeerReadAt &&
                      new Date(directPeerReadAt).getTime() >=
                        new Date(item.created_at).getTime()
                    )
                    ? '\u2022 Seen'
                    : '\u2022 Sent'
                  : null;

          void hasMine;

          return (
            <View style={targetFocusMessageId===item.id?{
              backgroundColor:'rgba(20,139,93,0.11)',borderRadius:12,borderWidth:1,
              borderColor:'#42B98A',
            }:undefined}>
            {!!dayHeading && (
              <View style={styles.hiblaDayRow} accessibilityRole="header">
                <View style={styles.hiblaDayRule} />
                <View style={styles.hiblaDayPill}>
                  <Text style={styles.hiblaDayText}>{dayHeading}</Text>
                </View>
                <View style={styles.hiblaDayRule} />
              </View>
            )}
            <ConnectMessageBubble
              own={own}
              deleted={messageDeleted}
              replyQuote={replyQuote}
              showSenderAvatar={!own && grouping.startsGroup}
              senderUserId={item.sender_id}
              senderName={
                own
                  ? ((profile as any)?.full_name || 'You')
                  : resolvePersonDisplayName(
                      item.sender_name ?? title,
                      item.sender_id,
                    )
              }
              senderLabel={null}
              compact={!grouping.endsGroup}
              showTime={false}
              standaloneReaction={standaloneReaction}
              avatarReaction={avatarReaction}
              standaloneEmoji={
                standaloneEmojiReaction
                  ? repairBuklodMessageText(messageBody).trim()
                  : null
              }
              bodyText={
                !messageDeleted &&
                !avatarReaction &&
                !standaloneEmojiReaction &&
                albumCaption
                  ? repairMojibakeText(
                      repairBuklodMessageText(
                        cleanSharedPostBody(albumCaption)
                      )
                    )
                  : null
              }
              sharedPostSlot={
                !messageDeleted &&
                !avatarReaction &&
                !standaloneEmojiReaction &&
                messageBody ? (
                  <BuklodSharedPostPhotoPreview185AR5
                    body={messageBody}
                  />
                ) : null
              }
              photoUrl={!messageDeleted && isPhoto ? imageUrl : null}
              photoUrls={!messageDeleted && isPhoto ? photoUrls : []}
              photoSlots={
                !messageDeleted && isPhoto ? photoSlots : undefined
              }
              onRetryPhoto={slotIndex => {
                if(isBuklodConnectStandalone&&!online){Alert.alert('Offline','This photo is not available in the device cache.');return;}
                const path = getConnectMessageImagePaths(item)[slotIndex];
                if (!path || !isConnectStoragePath(path)) {
                  return;
                }

                const retries = attachmentRetryRef.current[path] ?? 0;
                if (retries >= 4) {
                  setFailedAttachmentPaths(current => ({
                    ...current,
                    [path]: true,
                  }));
                  return;
                }

                attachmentRetryRef.current[path] = retries + 1;
                void signAttachmentPath(path, true);
              }}
              seenReaders={own && grouping.endsGroup ? seenReaders : []}
              showSeenReport={mode === 'scope' && own && grouping.endsGroup && !messageDeleted && hasConfirmedDelivery}
              seenReportAvailable={scopeReadersAvailable}
              onPressSeenReaders={() => {
                if (!own || mode !== 'scope') return;
                setSeenDetail({
                  messageId: item.id,
                  readers: seenReaders,
                  available: scopeReadersAvailable,
                });
                if (!effectiveContainerId) return;
                // An explicit Cluster report refreshes its real room cursor;
                // never write a read receipt or refetch all message history.
                const session = threadSessionKeyValue;
                void fetchScopeConnectReaders(effectiveContainerId)
                  .then(readers => {
                    if (!readers || currentLoadSessionRef.current !== session) return;
                    setScopeReaders(readers);
                    setScopeReadersAvailable(true);
                    setSeenDetail(current => current?.messageId === item.id
                      ? {
                          messageId: item.id,
                          readers: isClusterConnect
                            ? readers.filter(reader =>
                                reader.userId !== profileId &&
                                roomCursorCoversMessage(item.created_at, reader.lastReadAt)
                              )
                            : readersForMessageWindow({
                                messageCreatedAt: item.created_at,
                                nextMessageCreatedAt: next?.created_at ?? null,
                                readers,
                                selfUserId: profileId,
                              }),
                          available: true,
                        }
                      : current);
                  })
                  .catch(() => undefined);
              }}
              isGif={
                photoUrls.length <= 1 &&
                item.attachment_mime === 'image/gif'
              }
              fileName={
                !messageDeleted &&
                item.attachment_path &&
                !isPhoto
                  ? (item.attachment_name || 'Attachment')
                  : null
              }
              fileSizeLabel={
                !messageDeleted &&
                item.attachment_path &&
                !isPhoto
                  ? formatConnectBytes(item.attachment_size)
                  : null
              }
              timeLabel={formatConnectTimestamp(item.created_at)}
              deliveryLabel={deliveryLabel}
              deliveryNotSent={item.delivery_state === 'not_sent'}
              stampEmoji={
                (
                  mineReaction ??
                  REACTIONS.find(
                    reaction =>
                      (summary.counts[reaction.key] ?? 0) > 0
                  )
                )?.emoji
              }
              totalReactions={totalReactions}
              pickerOpen={false}
              reactionOptions={REACTIONS.map(reaction => ({
                key: reaction.key,
                emoji: reaction.emoji,
                label: reaction.label,
                count: summary.counts[reaction.key] ?? 0,
                selected: summary.mine === reaction.key,
              }))}
              onLongPress={anchor =>
                openMessageActions(
                  item,
                  anchor,
                )
              }
              onReact={key =>
                void reactToMessage(
                  item.id,
                  key as ReactionKey
                )
              }
              onOpenPhoto={index => {
                const resolved = photoSlots
                  .map((slot, slotIndex) => ({
                    uri: slot.uri,
                    slotIndex,
                  }))
                  .filter(
                    (slot): slot is { uri: string; slotIndex: number } =>
                      !!slot.uri
                  );
                if (resolved.length) {
                  const match = resolved.findIndex(
                    slot => slot.slotIndex === (index ?? 0)
                  );
                  setPhotoViewer({
                    uris: resolved.map(slot => slot.uri),
                    index: Math.max(0, match),
                  });
                  return;
                }

                if (item.attachment_path) {
                  void openConnectAttachment(
                    item.attachment_path
                  );
                }
              }}
              onOpenFile={() =>
                item.outbox_text
                  ? Alert.alert('Queued attachment','This attachment is saved locally and will be available after delivery.')
                  : item.attachment_path
                  ? void openConnectAttachment(
                      item.attachment_path
                    ).catch((e: any) =>
                      Alert.alert(
                        'Attachment',
                        e?.message || String(e)
                      )
                    )
                  : undefined
              }
            />
            {own && item.delivery_state === 'not_sent' ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Retry send"
                onPress={() => retryFailedMessage(item)}
                style={{
                  alignSelf: 'flex-end',
                  minHeight: 44,
                  marginTop: -6,
                  marginBottom: 8,
                  paddingHorizontal: 12,
                  justifyContent: 'center',
                }}
              >
                <Text
                  style={{
                    color: theme.accent,
                    fontSize: 12.5,
                    fontWeight: '800',
                  }}
                >
                  Retry
                </Text>
              </Pressable>
            ) : null}
            </View>
          );
        }}
      />

      {!listAnchored && (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View style={{ alignItems: 'center', gap: 10, paddingHorizontal: 24 }}>
            <ActivityIndicator color={theme.accent} />
            <Text style={{ color: theme.textMuted, fontSize: 13, textAlign: 'center' }}>
              Opening latest messages...
            </Text>
          </View>
        </View>
      )}

      {listAnchored && !followingLatest() && (awayFromLatest || newWhileAway > 0) && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            newWhileAway > 0
              ? 'New messages'
              : 'Latest messages'
          }
          onPress={() => {
            followOwnSendRef.current = false;
            userDraggingRef.current = false;
            userMomentumRef.current = false;
            userScrolledUpRef.current = false;
            pendingLatestScrollRef.current = true;
            setAwayFromLatest(false);
            setNewWhileAway(0);
            // Only a real onScroll to the bottom can confirm read visibility.
            pendingVisibleReadRef.current = 'returned-to-latest';
            listRef.current?.scrollToEnd({ animated: false });
          }}
          style={{
            position: 'absolute',
            right: 16,
            bottom: composerDockBottom + composerMeasuredHeight + 10,
            zIndex: 30,
            minHeight: 48,
            paddingHorizontal: 12,
            borderRadius: 18,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: theme.accent,
          }}
        >
          <Text
            style={{
              color: theme.onAccent,
              fontSize: 13,
              fontWeight: '800',
            }}
          >
            {newWhileAway > 0
              ? newWhileAway > 1
                ? `↓ New messages (${newWhileAway})`
                : '↓ New messages'
              : '↓ Latest'}
          </Text>
        </Pressable>
      )}

      <Modal
        visible={seenDetail !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setSeenDetail(null)}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close seen list"
          onPress={() => setSeenDetail(null)}
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.45)',
            justifyContent: 'flex-end',
          }}
        >
          <Pressable
            onPress={() => undefined}
            style={{
              maxHeight: '60%',
              paddingTop: 16,
              paddingHorizontal: 16,
              paddingBottom: 28,
              borderTopLeftRadius: 18,
              borderTopRightRadius: 18,
              backgroundColor: theme.surface,
            }}
          >
            <Text
              style={{
                color: theme.textPrimary,
                fontSize: 16,
                fontWeight: '800',
                marginBottom: 10,
              }}
            >
              Seen by
            </Text>
            <Text
              style={{
                color: theme.textMuted,
                fontSize: 12,
                fontWeight: '600',
                marginBottom: 12,
              }}
            >
              When they last viewed the latest messages. This is not a separate receipt for every message.
            </Text>
            {!seenDetail?.available ? (
              <Text style={{ color: theme.textMuted, marginBottom: 16 }}>
                Seen report is temporarily unavailable. Try again after reconnecting.
              </Text>
            ) : seenDetail.readers.length === 0 ? (
              <Text style={{ color: theme.textMuted, marginBottom: 16 }}>
                Not seen by other members yet.
              </Text>
            ) : null}
            {(seenDetail?.readers ?? []).map(reader => (
              <View
                key={reader.userId}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  minHeight: 48,
                }}
              >
                <Text
                  style={{
                    flex: 1,
                    color: theme.textPrimary,
                    fontSize: 15,
                    fontWeight: '700',
                  }}
                >
                  {reader.name}
                </Text>
                <Text
                  style={{
                    color: theme.textMuted,
                    fontSize: 12,
                    fontWeight: '700',
                  }}
                >
                  {formatConnectTimestamp(reader.lastReadAt)}
                </Text>
              </View>
            ))}
          </Pressable>
        </Pressable>
      </Modal>

      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: composerDockBottom,
          zIndex: 20,
        }}
        onLayout={event => {
          const height = Math.ceil(event.nativeEvent.layout.height);
          if (height > 0) {
            setComposerMeasuredHeight(previous =>
              Math.abs(previous - height) > 1 ? height : previous
            );
          }
        }}
      >
      <ConnectComposer
        mode={mode}
        accountId={profileId ?? ''}
        draft={draft}
        selectedFile={
          file
            ? {
                name: file.name,
                uri: file.uri,
                mimeType: file.mimeType,
                sizeLabel: formatConnectBytes(file.size),
                isImage: file.mimeType
                  .toLowerCase()
                  .startsWith('image/'),
              }
            : null
        }
        selectedPhotos={photos.map(photo => ({
          id: photo.id,
          uri: photo.uri,
        }))}
        inputRef={composerInputRef}
        replyToName={
          replyTo
            ? replyTo.sender_id === profileId
              ? 'You'
              : resolvePersonDisplayName(
                  replyTo.sender_name ?? title,
                  replyTo.sender_id,
                )
            : null
        }
        replyToPreview={
          replyTo
            ? getConnectMessagePreview(replyTo)
            : null
        }
        onClearReply={clearReply}
        onChangeDraft={value => {
          draftRef.current = value;
          setDraft(value);
        }}
        onSend={()=>{if(mode==='direct' && safetyState?.contact_allowed===false){Alert.alert('Message unavailable','Direct contact is unavailable.');return;}send();}}
        onFocus={() => {
          composerFollowsLatestRef.current = true;
          pendingLatestScrollRef.current = true;
          setAwayFromLatest(false);
          setNewWhileAway(0);
          requestAnimationFrame(followComposerToLatest);
        }}
        onBlur={() => { composerFollowsLatestRef.current = false; }}
        onQuickReaction={emoji => {
          if (!online && !isBuklodConnectStandalone) {
            Alert.alert('Offline', 'Reconnect to send your quick reaction.');
            return;
          }
          if (!profileId || !effectiveContainerId) return;
          // Shared send path retains scope membership/RLS, optimistic UI and retry feedback.
          sendCapturedText(emoji);
        }}
        onAttachPress={handleAttachPress}
        onChoosePhoto={() => void choosePhoto()}
        onClearFile={() => {
          fileRef.current = null;
          setFile(null);
        }}
        onPhotoPress={id => {
          const index = photos.findIndex(
            photo => photo.id === id
          );
          if (index < 0) return;
          setPhotoViewer({
            uris: photos.map(photo => photo.uri),
            index,
          });
        }}
        onPhotoLongPress={id => {
          const photo = photos.find(
            item => item.id === id
          );
          if (!photo) return;
          const index = photos.findIndex(
            item => item.id === id
          );

          Alert.alert('Photo', undefined, [
            {
              text: 'Edit',
              onPress: () => {
                setPhotoEditorTargetId(id);
                setPhotoEditorSource(photo);
              },
            },
            {
              text: 'View full screen',
              onPress: () =>
                setPhotoViewer({
                  uris: photos.map(item => item.uri),
                  index: Math.max(0, index),
                }),
            },
            {
              text: 'Remove',
              style: 'destructive',
              onPress: () =>
                setPhotos(current =>
                  current.filter(item => item.id !== id)
                ),
            },
            {
              text: 'Cancel',
              style: 'cancel',
            },
          ]);
        }}
        onRemovePhoto={id => {
          setPhotos(current =>
            current.filter(item => item.id !== id)
          );
        }}
        onMovePhoto={(id, direction) => {
          setPhotos(current => {
            const index = current.findIndex(
              item => item.id === id
            );
            const nextIndex = index + direction;
            if (
              index < 0 ||
              nextIndex < 0 ||
              nextIndex >= current.length
            ) {
              return current;
            }

            const next = [...current];
            const [moved] = next.splice(index, 1);
            next.splice(nextIndex, 0, moved);
            return next;
          });
        }}
        onOpenComposerPicker={() => {
          setComposerPickerTab('emoji');
          setComposerPickerOpen(true);
        }}
      />
      </View>
      </View>

      <BuklodContentReportSheet visible={!!reportTarget} entityType={reportTarget?.type} entityId={reportTarget?.id} onClose={()=>setReportTarget(null)}/>
      <ConnectMessageActionSheet
        visible={!!actionTargetMessage}
        anchor={actionAnchor}
        own={
          actionTargetMessage?.sender_id ===
          profileId
        }
        reactionOptions={
          actionTargetMessage
            ? REACTIONS.map(reaction => {
                const summary =
                  reactions[
                    actionTargetMessage.id
                  ] ?? {
                    counts: emptyCounts(),
                    mine: null,
                  };

                return {
                  key: reaction.key,
                  emoji: reaction.emoji,
                  label: reaction.label,
                  count:
                    summary.counts[reaction.key] ?? 0,
                  selected:
                    summary.mine === reaction.key,
                };
              })
            : []
        }
        onReact={key => {
          if (!actionTargetMessage) {
            return;
          }

          void reactToMessage(
            actionTargetMessage.id,
            key as ReactionKey
          );
        }}
        onClose={closeMessageActions}
        onReply={handleMessageReply}
        onReport={actionTargetMessage && actionTargetMessage.sender_id !== profileId ? ()=>setReportTarget({type:mode==='direct'?'connect_direct_message':'connect_scope_message',id:actionTargetMessage.id}) : undefined}
        onCopy={() => void handleMessageCopy()}
        onForward={() => void handleMessageForward()}
        onSeenBy={
          mode === 'scope' &&
          actionTargetMessage?.sender_id === profileId
            ? () => {
                const selected = actionTargetMessage;
                if (!selected || !effectiveContainerId) return;
                const requestSession = threadSessionKeyValue;
                const seenFor = (readers: ConnectScopeReader[]) =>
                  selected.id.startsWith('local-') ||
                  selected.delivery_state === 'pending' ||
                  selected.delivery_state === 'not_sent'
                    ? []
                    : readers.filter(reader =>
                        reader.userId !== profileId &&
                        roomCursorCoversMessage(selected.created_at, reader.lastReadAt)
                      );

                setSeenDetail({
                  messageId: selected.id,
                  readers: seenFor(scopeReaders),
                  available: scopeReadersAvailable,
                });
                // An explicit Info request refreshes readers once, but never
                // writes a cursor or refetches all chat history.
                void fetchScopeConnectReaders(effectiveContainerId)
                  .then(readers => {
                    if (
                      !readers ||
                      currentLoadSessionRef.current !== requestSession
                    ) return;
                    setScopeReaders(readers);
                    setScopeReadersAvailable(true);
                    setSeenDetail(current =>
                      current?.messageId === selected.id
                        ? { messageId: selected.id, readers: seenFor(readers), available: true }
                        : current
                    );
                  })
                  .catch(() => undefined);
              }
            : undefined
        }
        onDeleteForMe={() =>
          void handleDeleteForMe()
        }
        onDeleteForEveryone={() =>
          void handleDeleteForEveryone()
        }
      />

      <ConnectComposerPicker
        visible={composerPickerOpen}
        tab={composerPickerTab}
        sending={uploadingAttachment}
        emojis={EXTENDED_SEND_EMOJIS}
        avatarChoices={AVATAR_SEND_REACTIONS}
        profileId={profileId}
        profileName={(profile as any)?.full_name || 'You'}
        gifs={CONNECT_GIF_CATALOG}
        onClose={() => setComposerPickerOpen(false)}
        onTabChange={setComposerPickerTab}
        onNativeKeyboard={() => {
          setComposerPickerOpen(false);
          requestAnimationFrame(() =>
            composerInputRef.current?.focus()
          );
        }}
        onSendEmoji={insertDraftEmoji}
        onSendGif={gifId => {
          void sendCatalogGif(gifId);
        }}
        onSendAvatar={key => sendAvatarReaction(key)}
      />
      <Modal
        visible={
          optionMenu ===
          'attach'
        }
        transparent
        animationType="fade"
        onRequestClose={
          closeOptionMenu
        }
      >
        <Pressable
          style={
            styles.modalBackdrop
          }
          onPress={
            closeOptionMenu
          }
        >
          <Pressable
            style={
              styles.optionSheet
            }
            onPress={
              event =>
                event.stopPropagation()
            }
          >
            <View
              style={
                styles.sheetHandle
              }
            />

            <Text
              style={
                styles.sheetTitle
              }
            >
              Add attachment
            </Text>

            <Pressable
              onPress={() =>
                void choosePhoto()
              }
              style={
                styles.optionRow
              }
            >
              <MaterialCommunityIcons
                name="image-multiple-outline"
                size={23}
                color={
                  theme.accent
                }
              />

              <View
                style={{
                  flex: 1,
                }}
              >
                <Text
                  style={
                    styles.optionTitle
                  }
                >
                  Gallery · Photos
                </Text>

                <Text
                  style={
                    styles.optionSub
                  }
                >
                  Select photos, preview and edit before sending.
                </Text>
              </View>
            </Pressable>

            <Pressable
              onPress={() =>
                void chooseFile()
              }
              style={
                styles.optionRow
              }
            >
              <MaterialCommunityIcons
                name="file-outline"
                size={23}
                color={
                  theme.accent
                }
              />

              <View
                style={{
                  flex: 1,
                }}
              >
                <Text
                  style={
                    styles.optionTitle
                  }
                >
                  Files · Documents
                </Text>

                <Text
                  style={
                    styles.optionSub
                  }
                >
                  Browse PDFs, documents and other files (up to 25 MB).
                </Text>
              </View>
            </Pressable>

            <Pressable
              onPress={
                closeOptionMenu
              }
              style={
                styles.cancelRow
              }
            >
              <Text
                style={
                  styles.cancelText
                }
              >
                Cancel
              </Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    
        {/* PATCH_186B_PHOTO_EDITOR_CONNECT_MODAL */}
        <BuklodPhotoEditor
          visible={!!photoEditorSource}
          sourceUri={photoEditorSource?.uri ?? null}
          onCancel={() => {
            setPhotoEditorSource(null);
            setPhotoEditorTargetId(null);
          }}
          onDone={edited => {
            const nextPhoto: ConnectPickedFile = {
              uri: edited.uri,
              name: `photo-${Date.now()}.jpg`,
              mimeType: edited.mimeType,
              size: edited.sizeBytes,
            };

            if (photoEditorTargetId) {
              setPhotos(current =>
                current.map(photo =>
                  photo.id === photoEditorTargetId
                    ? {
                        ...photo,
                        ...nextPhoto,
                      }
                    : photo
                )
              );
            }

            setPhotoEditorSource(null);
            setPhotoEditorTargetId(null);
          }}
        />
        <ConnectPhotoViewer
          visible={!!photoViewer}
          uris={photoViewer?.uris ?? []}
          initialIndex={photoViewer?.index ?? 0}
          onClose={() => setPhotoViewer(null)}
        />
    </ConnectThreadBackground>
  );
}

function createThreadStyles(theme: ConnectThemeRoles) {
  return StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor:
        theme.canvas,
    },

    center: {
      flex: 1,
      alignItems:
        'center',
      justifyContent:
        'center',
      backgroundColor:
        theme.canvas,
    },

    header: {
      minHeight: 58,
      paddingHorizontal:
        10,
      flexDirection:
        'row',
      alignItems:
        'center',
      gap: 8,
      borderBottomWidth:
        StyleSheet
          .hairlineWidth,
      borderBottomColor:
        theme.border,
      backgroundColor:
        theme.headerSurface,
    },

    /* PATCH_172H_HEADER_ACTION_STYLE */
    headerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      flexShrink: 0,
    },

    headerButton: {
      width: 42,
      height: 42,
      borderRadius: 13,
      alignItems:
        'center',
      justifyContent:
        'center',
      backgroundColor:
        theme.accentMuted,
    },

    headerCopy: {
      flex: 1,
      minWidth: 0,
    },

    headerTitle: {
      color: theme.textPrimary,
      fontSize: 15,
      fontWeight: '900',
    },

    headerSub: {
      marginTop: 1,
      color: theme.accent,
      fontSize: 13,
      fontWeight: '900',
    },

    note: {
      minHeight: 42,
      paddingHorizontal:
        12,
      paddingVertical: 8,
      flexDirection:
        'row',
      alignItems:
        'center',
      gap: 8,
      backgroundColor:
        theme.accentMuted,
    },

    noteText: {
      flex: 1,
      color:
        theme.accent,
      fontSize: 13,
      lineHeight: 19,
      fontWeight: '800',
    },

    messages: {
      paddingHorizontal: 6,
      paddingTop: 7,
      paddingBottom: 12,
      flexGrow: 1,
      justifyContent:
        'flex-end',
    },

    hiblaDayRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9,
      marginTop: 7,
      marginBottom: 11,
    },
    hiblaDayRule: {
      flex: 1,
      height: StyleSheet.hairlineWidth,
      backgroundColor: HIBLA.gold,
      opacity: 0.7,
    },
    hiblaDayPill: {
      backgroundColor: '#FBE8BB',
      paddingHorizontal: 17,
      paddingVertical: 6,
      borderRadius: 18,
    },
    hiblaDayText: {
      fontSize: 12,
      color: '#714B12',
      fontWeight: '800',
      letterSpacing: 0.5,
    },

    empty: {
      alignItems:
        'center',
      paddingVertical: 40,
    },

    emptyTitle: {
      color: theme.textPrimary,
      fontSize: 15.5,
      fontWeight: '900',
    },

    restoreButton: {
      marginTop: 10,
      minHeight: 38,
      paddingHorizontal: 14,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.accentMuted,
      borderWidth: 1,
      borderColor: theme.border,
    },

    restoreButtonText: {
      color: theme.accent,
      fontSize: 12,
      fontWeight: '900',
    },

    wrap: {
      width: '100%',
      marginBottom: 22,
      position: 'relative',
      overflow: 'visible',
    },

    own: {
      alignItems:
        'flex-end',
    },

    other: {
      alignItems:
        'flex-start',
    },

    bubble: {
      maxWidth: '86%',
      paddingHorizontal: 10,
      paddingVertical: 9,
      borderRadius: 18,
      overflow: 'visible',
    },

    bubbleOwn: {
      backgroundColor: theme.bubbleSent,
      borderBottomRightRadius:
        5,
    },

    bubbleOther: {
      backgroundColor: theme.bubbleReceived,
      borderWidth: 1,
      borderColor:
        theme.border,
      borderBottomLeftRadius:
        5,
    },

    sender: {
      marginBottom: 4,
      color: theme.accent,
      fontSize: 14,
      fontWeight: '900',
    },

    body: {
      color: theme.textPrimary,
      fontSize: 16,
      lineHeight: 23,
    },

    bodyOwn: {
      color: theme.textOnSentBubble,
    },

    time: {
      color: theme.textMuted,
      fontSize: 12,
      lineHeight: 16,
    },

    white: {
      color: '#FFFFFF',
    },

    whiteSoft: {
      color:
        'rgba(255,255,255,0.72)',
    },

    fileChip: {
      minWidth: 190,
      marginTop: 4,
      padding: 9,
      flexDirection:
        'row',
      alignItems:
        'center',
      gap: 7,
      borderRadius: 11,
      backgroundColor:
        '#EEF6F1',
    },

    fileChipOwn: {
      backgroundColor:
        'rgba(255,255,255,0.13)',
    },

    fileName: {
      color:
        theme.accent,
      fontSize: 12.5,
      fontWeight: '900',
    },

    fileSize: {
      marginTop: 2,
      color: theme.textMuted,
      fontSize: 12,
    },

    reactionRow: {
      position: 'absolute',
      bottom: -14,
      height: 28,
      minHeight: 48,
      width: '88%',
      overflow: 'visible',
      zIndex: 40,
    },

    reactionRowOwn: {
      right: 0,
      alignItems:
        'flex-end',
    },

    reactionRowOther: {
      left: 0,
      alignItems:
        'flex-start',
    },

    reactionTrigger: {
      width: 30,
      height: 28,
      alignItems:
        'center',
      justifyContent:
        'center',
      position: 'relative',
      backgroundColor:
        'transparent',
      borderWidth: 0,
      padding: 0,
      margin: 0,
    },

    reactionTriggerActive: {
      backgroundColor:
        'transparent',
      borderWidth: 0,
    },

    reactionTriggerMine: {
      backgroundColor:
        'transparent',
      borderWidth: 0,
    },

    reactionTriggerEmoji: {
      fontSize: 18,
      lineHeight: 22,
      textAlign: 'center',
    },
    reactionBadge: {
      position: 'absolute',
      top: -6,
      right: -8,
      minWidth: 18,
      height: 18,
      paddingHorizontal: 4,
      borderRadius: 9,
      backgroundColor:
        theme.accent,
      borderWidth: 1.5,
      borderColor:
        '#FFFFFF',
      alignItems:
        'center',
      justifyContent:
        'center',
    },

    reactionBadgeText: {
      color: theme.onAccent,
      fontSize: 12,
      fontWeight: '900',
    },


    reactionInlinePicker: {
      position: 'absolute',
      top: -2,
      height: 34,
      paddingHorizontal: 4,
      flexDirection:
        'row',
      alignItems:
        'center',
      gap: 2,
      borderWidth: 1,
      borderColor:
        theme.border,
      borderRadius: 13,
      backgroundColor: theme.surfaceElevated,
      zIndex: 50,
      elevation: 16,
    },

    reactionInlinePickerOwn: {
      right: 28,
    },

    reactionInlinePickerOther: {
      left: 28,
    },

    reactionInlineOption: {
      minWidth: 32,
      height: 28,
      paddingHorizontal: 4,
      borderRadius: 14,
      flexDirection:
        'row',
      alignItems:
        'center',
      justifyContent:
        'center',
      gap: 2,
    },

    reactionInlineOptionSelected: {
      backgroundColor:
        theme.accentMuted,
      borderWidth: 1,
      borderColor:
        theme.accent,
    },

    reactionInlineEmoji: {
      fontSize: 16,
      lineHeight: 20,
    },

    reactionInlineCount: {
      color: theme.textMuted,
      fontSize: 12,
      fontWeight: '900',
    },

    reactionInlineCountSelected: {
      color:
        theme.accent,
    },

    timeRow: {
      marginTop: 6,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },

    deliveryState: {
      color:
        'rgba(255,255,255,0.76)',
      fontSize: 12,
      lineHeight: 12,
      fontWeight: '800',
    },

    deliveryNotSent: {
      color: '#FFD0CB',
    },

    inlineMediaPress: {
      width: 238,
      maxWidth: '100%',
      marginTop: 5,
      borderRadius: 15,
      overflow: 'hidden',
      position: 'relative',
      backgroundColor:
        'rgba(0,0,0,0.08)',
    },

    inlineMedia: {
      width: '100%',
      height: 220,
    },

    gifBadge: {
      position: 'absolute',
      right: 8,
      bottom: 8,
      minWidth: 34,
      height: 22,
      paddingHorizontal: 7,
      borderRadius: 7,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor:
        'rgba(0,0,0,0.68)',
    },

    gifBadgeText: {
      color: '#FFFFFF',
      fontSize: 12,
      fontWeight: '900',
    },

    avatarSticker: {
      minWidth: 112,
      alignItems: 'center',
      paddingVertical: 3,
    },

    avatarStickerVisual: {
      width: 90,
      height: 76,
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
    },

    avatarStickerEmoji: {
      position: 'absolute',
      right: 1,
      bottom: 0,
      fontSize: 32,
      lineHeight: 36,
    },

    avatarStickerLabel: {
      marginTop: 3,
      color: theme.accent,
      fontSize: 12.5,
      fontWeight: '900',
    },

    avatarStickerLabelOwn: {
      color: theme.accent,
    },

    composerReactionWrap: {
      width: 38,
      height: 38,
      position: 'relative',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 90,
    },

    composerReactionButton: {
      width: 38,
      height: 38,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'transparent',
    },

    composerReactionEmoji: {
      fontSize: 23,
      lineHeight: 28,
    },

    quickEmojiTray: {
      position: 'absolute',
      left: 0,
      bottom: 44,
      minHeight: 44,
      paddingHorizontal: 5,
      paddingVertical: 4,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 1,
      borderRadius: 22,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceElevated,
      elevation: 18,
      zIndex: 120,
    },

    quickEmojiButton: {
      width: 34,
      height: 34,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 17,
    },

    quickEmojiText: {
      fontSize: 21,
      lineHeight: 26,
    },

    quickEmojiMore: {
      width: 32,
      height: 34,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 17,
      backgroundColor:
        theme.accentMuted,
    },

    modernPickerBackdrop: {
      flex: 1,
      justifyContent: 'flex-end',
      backgroundColor:
        'rgba(0,0,0,0.34)',
    },

    modernPickerSheet: {
      maxHeight: '76%',
      minHeight: 380,
      paddingTop: 8,
      paddingHorizontal: 14,
      paddingBottom: 20,
      borderTopLeftRadius: 26,
      borderTopRightRadius: 26,
      backgroundColor: theme.pickerSheet,
    },

    modernPickerHandle: {
      alignSelf: 'center',
      width: 44,
      height: 4,
      marginBottom: 10,
      borderRadius: 2,
      backgroundColor: '#D9DEDB',
    },

    modernPickerHeader: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },

    modernPickerTitle: {
      color: theme.textPrimary,
      fontSize: 17,
      fontWeight: '900',
    },

    modernPickerSub: {
      marginTop: 2,
      color: theme.textMuted,
      fontSize: 12,
    },

    modernPickerClose: {
      width: 38,
      height: 38,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 12,
      backgroundColor:
        '#F2F5F3',
    },

    modernPickerTabs: {
      marginTop: 7,
      marginBottom: 10,
      padding: 3,
      flexDirection: 'row',
      gap: 3,
      borderRadius: 14,
      backgroundColor:
        '#EEF3F0',
    },

    modernPickerTab: {
      flex: 1,
      minHeight: 38,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 11,
    },

    modernPickerTabOn: {
      backgroundColor: theme.pickerTabActive,
    },

    modernPickerTabText: {
      color: theme.textMuted,
      fontSize: 12.5,
      fontWeight: '900',
    },

    modernPickerTabTextOn: {
      color: theme.textPrimary,
    },

    nativeEmojiRow: {
      minHeight: 58,
      marginBottom: 8,
      paddingHorizontal: 11,
      paddingVertical: 8,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 15,
      backgroundColor:
        '#F8FAF9',
    },

    nativeEmojiTitle: {
      color: theme.textPrimary,
      fontSize: 13.5,
      fontWeight: '900',
    },

    nativeEmojiSub: {
      marginTop: 2,
      color: theme.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },

    extendedEmojiScroll: {
      maxHeight: 360,
    },

    extendedEmojiGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent:
        'space-between',
      gap: 4,
      paddingBottom: 14,
    },

    extendedEmojiButton: {
      width: '12%',
      aspectRatio: 1,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 12,
    },

    extendedEmojiText: {
      fontSize: 25,
      lineHeight: 31,
    },

    gifPickerPanel: {
      minHeight: 260,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 12,
    },

    gifPickerIcon: {
      fontSize: 42,
      lineHeight: 50,
    },

    gifPickerTitle: {
      marginTop: 5,
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '900',
    },

    gifPickerText: {
      maxWidth: 330,
      marginTop: 6,
      color: theme.textMuted,
      fontSize: 12.5,
      lineHeight: 18,
      textAlign: 'center',
    },

    gifPickerButton: {
      minWidth: 160,
      height: 46,
      marginTop: 16,
      paddingHorizontal: 18,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      borderRadius: 14,
      backgroundColor:
        theme.accent,
    },

    gifPickerButtonText: {
      color: theme.onAccent,
      fontSize: 12.5,
      fontWeight: '900',
    },

    avatarReactionScroll: {
      maxHeight: 360,
    },

    avatarReactionGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
      paddingBottom: 14,
    },

    avatarReactionChoice: {
      width: '47%',
      minHeight: 112,
      padding: 10,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 17,
      backgroundColor:
        '#F9FBFA',
    },

    avatarReactionPreview: {
      width: 82,
      height: 68,
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
    },

    avatarReactionBadge: {
      position: 'absolute',
      right: -2,
      bottom: -2,
      fontSize: 28,
      lineHeight: 32,
    },

    avatarReactionChoiceLabel: {
      marginTop: 4,
      color: theme.accent,
      fontSize: 12.5,
      fontWeight: '900',
    },
    standaloneReactionBubble: {
      maxWidth: '92%',
      paddingHorizontal: 0,
      paddingVertical: 0,
      borderRadius: 0,
      backgroundColor:
        'transparent',
      overflow: 'visible',
      elevation: 0,
      shadowOpacity: 0,
    },

    standaloneReactionText: {
      fontSize: 42,
      lineHeight: 50,
      textAlign: 'center',
      includeFontPadding: false,
    },

    deliveryStandalone: {
      color: theme.textMuted,
    },

    attachPopoverWrap: {
      width: 43,
      height: 43,
      position: 'relative',
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'visible',
      zIndex: 220,
      elevation: 20,
    },

    attachInlinePopover: {
      position: 'absolute',
      left: 46,
      bottom: 0,
      minWidth: 146,
      height: 43,
      paddingHorizontal: 6,
      flexDirection: 'row',
      alignItems: 'center',
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 14,
      backgroundColor: '#FFFFFF',
      zIndex: 260,
      elevation: 22,
      shadowColor: '#000000',
      shadowOpacity: 0.14,
      shadowRadius: 8,
      shadowOffset: {
        width: 0,
        height: 4,
      },
    },

    attachPopoverAction: {
      minWidth: 61,
      height: 35,
      paddingHorizontal: 7,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      borderRadius: 10,
    },

    attachPopoverText: {
      color: theme.accent,
      fontSize: 12.5,
      fontWeight: '900',
    },

    attachPopoverDivider: {
      width: 1,
      height: 22,
      backgroundColor: theme.border,
    },
    selectedFile: {
      minHeight: 48,
      marginHorizontal: 6,
      marginBottom: 6,
      paddingHorizontal:
        11,
      flexDirection:
        'row',
      alignItems:
        'center',
      gap: 8,
      borderWidth: 1,
      borderColor:
        theme.border,
      borderRadius: 13,
      backgroundColor:
        '#FFFFFF',
    },

    selectedName: {
      color: theme.textPrimary,
      fontSize: 12.5,
      fontWeight: '900',
    },

    selectedSize: {
      marginTop: 2,
      color: theme.textMuted,
      fontSize: 12,
    },

    composer: {
      minHeight: 50,
      
      flexDirection:
        'row',
      alignItems:
        'flex-end',
      gap: 5,
      borderTopWidth:
        StyleSheet
          .hairlineWidth,
      borderTopColor:
        theme.border,
      backgroundColor:
        '#FFFFFF',
      paddingVertical: 5,
      paddingHorizontal: 6,
    },

    attach: {
      width: 38,
      height: 38,
      borderRadius: 12,
      alignItems:
        'center',
      justifyContent:
        'center',
      backgroundColor:
        theme.accentMuted,
    },

    input: {
      flex: 1,
      minHeight: 48,
      maxHeight: 150,
      paddingHorizontal:
        8,
      paddingVertical: 6,
      borderWidth: 1,
      borderColor:
        theme.border,
      borderRadius: 16,
      backgroundColor:
        '#F8FAF9',
      color: theme.textPrimary,
      fontSize: 16,
      textAlignVertical:
        'top',
    },

    send: {
      width: 38,
      height: 38,
      borderRadius: 12,
      alignItems:
        'center',
      justifyContent:
        'center',
      backgroundColor:
        theme.accent,
    },

    modalBackdrop: {
      flex: 1,
      justifyContent:
        'flex-end',
      backgroundColor:
        'rgba(0,0,0,0.55)',
    },

    optionSheet: {
      paddingTop: 8,
      paddingHorizontal:
        11,
      paddingBottom: 18,
      borderTopLeftRadius:
        24,
      borderTopRightRadius:
        24,
      backgroundColor:
        theme.surfaceElevated,
    },

    sheetHandle: {
      alignSelf:
        'center',
      width: 42,
      height: 4,
      marginBottom: 10,
      borderRadius: 2,
      backgroundColor:
        theme.border,
    },

    sheetTitle: {
      marginBottom: 8,
      color: theme.textPrimary,
      fontSize: 15.5,
      fontWeight: '900',
      textAlign: 'center',
    },

    optionRow: {
      minHeight: 58,
      marginBottom: 7,
      paddingHorizontal:
        12,
      paddingVertical: 9,
      flexDirection:
        'row',
      alignItems:
        'center',
      gap: 7,
      borderWidth: 1,
      borderColor:
        theme.border,
      borderRadius: 13,
      backgroundColor:
        theme.surface,
    },

    optionRowSelected: {
      borderColor:
        theme.accent,
      backgroundColor:
        theme.accentMuted,
      borderWidth: 2,
    },

    optionEmoji: {
      width: 30,
      textAlign: 'center',
      fontSize: 21,
    },

    optionTitle: {
      color: theme.textPrimary,
      fontSize: 14,
      fontWeight: '900',
    },

    optionSub: {
      marginTop: 2,
      color: theme.textMuted,
      fontSize: 12,
      lineHeight: 12,
    },

    cancelRow: {
      minHeight: 48,
      marginTop: 3,
      alignItems:
        'center',
      justifyContent:
        'center',
    },

    cancelText: {
      color: theme.textMuted,
      fontSize: 13.5,
      fontWeight: '900',
    },
  
  messageSenderAvatar: {
    position: 'absolute',
    left: 0,
    top: 2,
    zIndex: 6,
  },
  messageSenderAvatarOwn: {
    left: undefined,
    right: 0,
  },
  bubbleWithSenderAvatar: {
    marginLeft: 44,
  },
  bubbleWithSenderAvatarOwn: {
    marginRight: 44,
  },
});
}




export default function BuklodConnectThread(props: Props) {
  return (
    <ConnectThemeProvider>
      <ChatBackgroundProvider
        threadId={props.containerId}
      >
        <BuklodConnectThreadInner {...props} />
      </ChatBackgroundProvider>
    </ConnectThemeProvider>
  );
}


