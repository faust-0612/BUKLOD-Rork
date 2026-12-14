import { wallPhotoCapacity, WALL_STORAGE_NOTICE, checkWallPhotoCapacity } from '@/lib/communityWallLean';
import { useRuntimeConfig } from '@/providers/RuntimeConfigProvider';
import { launchResilientMediaLibrary } from '@/lib/buklodResilientMediaPicker';
import { WallPostStyleEditor } from '@/components/BuklodWallPostDesignPicker';
import { useWallPostStyles, authorizeWallPostStyle, DEFAULT_WALL_POST_STYLE, persistWallPostStyle, isDefaultWallPostStyle, type WallPostStyle } from '@/lib/buklodWallPostStylePersistence';
import { reportBuklodDashboardScroll } from '@/lib/buklodDashboardScroll';
import {noteBuklodVideoScroll} from '@/lib/buklodVideoScrollSignal';
import {
  BUKLOD_REEL_MAX_DURATION_SECONDS,
  BUKLOD_REEL_TOO_LONG_MESSAGE,
  BUKLOD_WALL_VIDEO_MAX_DURATION_SECONDS,
  BUKLOD_WALL_VIDEO_TOO_LONG_MESSAGE,
  formatVideoBytes,
  isReelMediaPath,
  readVideoDurationSeconds,
  readVideoSizeBytes,
  validateCommunityVideoUpload,
} from '@/lib/buklodCommunityWallMedia';
import { assertCommunityVideoQuotaAvailable } from '@/lib/buklodCommunityContributionEconomy';
import {
  setCommunityPostAuthorOnly,
  saveCommunityPostEdit,
  communityPostEditPhotos,
  communityPostIsVideo,
} from '@/lib/buklodCommunityPostOwnerActions';
import {
  BuklodContentOverflowMenu,
} from '@/components/BuklodContentOverflowMenu';
import {
  useBuklodContentReport,
} from '@/components/BuklodContentReportSheet';
import { BuklodExpandableWallCaption } from '@/components/BuklodExpandableWallCaption';
import BuklodCommunityWallPostCard from '@/components/BuklodCommunityWallPostCard';
import BuklodSeason2ProverbsDailyVerse from '@/components/BuklodSeason2ProverbsDailyVerse';
import { isGenesisPreviewBuild } from '@/features/season2/genesis/genesisContract';
import { useBuklodTheme } from '@/providers/BuklodThemeProvider';
import BuklodMentionField from '@/components/BuklodMentionField';
import {
  mentionsStillInText,
  type BuklodMention,
} from '@/lib/buklodMentionCompose';
import { notifyBuklodCommunityMentions } from '@/lib/buklodNotifyMentions';
import {
  ConnectPhotoViewer,
} from '@/components/connect/ConnectPhotoViewer';
import { repairMojibakeText } from '@/lib/repairMojibakeText';
import { FLATLIST_TUNING } from '@/lib/performanceInstrumentation';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { router, usePathname, useFocusEffect } from 'expo-router';
import { useIncomingShare as useBuklodIncomingShare } from '@/lib/buklodIncomingShare';
import { stageSharedCommentGif, discardStagedSharedCommentGif } from '@/lib/buklodCommentGifShare';
import {
  rememberActiveCommentGifTarget, getActiveCommentGifContext,
  forgetActiveCommentGifTarget,
} from '@/lib/buklodCommentGifTarget';
import { loadBuklodNotificationPost } from '@/lib/buklodNotificationPost';

import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  MaterialCommunityIcons,
} from '@expo/vector-icons';

import * as ImagePicker
  from 'expo-image-picker';

import * as FileSystem
  from 'expo-file-system/legacy';

import {
  supabase,
} from '@/lib/supabase';
import { acquireSharedRealtimeSubscription } from '@/lib/performance';
import { subscribeBuklodPublicPostChanges } from '@/lib/buklodPublicCommunityRealtime';
import { getOfflineCache, setOfflineCache, removeOfflineCache } from '@/lib/offlineCache';
import { keepStableCommunityMedia } from '@/lib/buklodOfflineSync';
import { withBuklodTimeout } from '@/lib/buklodAsyncTimeout';
import { boundedBuklodRead } from '@/lib/buklodReadBudget';
import {
  BuklodCommunityPhotoCollage,
  communityPhotoCollageItems,
  rememberCommunityCollageLayout,
  type CommunityPhotoCollageLayout,
} from '@/components/BuklodCommunityPhotoCollage';
import { peekCommunityMediaUrl, resignCommunityMediaUrl, isLocalMediaUri } from '@/lib/buklodMediaUrl';
import { applyCommunityWallMediaHydration, preservePendingCommunityWallMedia, shouldApplyCommunityRecentComment } from '@/lib/communityWallHydration';
import { getAwsWallVideoViewUrl } from '@/lib/buklodAwsWallVideo';
import { useNetwork } from '@/providers/NetworkProvider';

import {
  colors,
} from '@/lib/theme';
import {
  BUKLOD_HIT_SLOP,
} from '@/lib/buklodTouch';

import {
  useAuth,
} from '@/providers/AuthProvider';

import {
  CommunityVideo,
} from '@/components/CommunityVideo';
import {
  BuklodTappableAvatar,
} from '@/components/BuklodTappableAvatar';
import { ProfileAvatarNoteChip } from '@/components/ProfileAvatar';
import BuklodPressable from '@/components/BuklodPressable';
import {
  BUKLOD_SCOPE_COMMUNITY_REACTIONS,
} from '@/components/BuklodReactionAction';
import {
  BuklodCommunityPostEngagement,
} from '@/components/BuklodCommunityPostEngagement';
import {
  BuklodCommunityReactionDetailsSheet,
} from '@/components/BuklodCommunityReactionDetailsSheet';
import { ensureImagePickerLibraryAccess } from '@/lib/buklodImagePickerAccess';
import {
  fetchBuklodPostCommentPreviews,
  type BuklodPostCommentPreview,
} from '@/lib/buklodPostCommentPreviews';
import {
  hydratePersonNamesOnRows,
  resolvePersonDisplayName,
} from '@/lib/buklodPersonDisplay';
import BuklodCommunityCommentThread from '@/components/BuklodCommunityCommentThread';
import BuklodCommunityCommentComposer from '@/components/BuklodCommunityCommentComposer';
import {
  type BuklodCommentMedia,
  buklodCommentHasSendableContent,
  encodeBuklodCommentMediaBody,
} from '@/lib/buklodCommentMediaBody';
import { uploadBuklodCommentVideo } from '@/lib/buklodCommentVideo';
import { stopBuklodCommentVideos } from '@/lib/buklodCommentVideoPlaybackSignal';
import {
  type BuklodCommunityReactionKey,
  type CommunityReactionDetailsTarget,
  sumCommunityReactionCounts,
} from '@/lib/buklodCommunityReactions';

import type {
  BuklodScope,
} from '@/lib/buklodScope';

import BuklodCommunityInlineAd from '@/components/BuklodCommunityInlineAd';
import { recordConfirmedCommunityComment, takePendingCommunityCommentAdBreak } from '@/lib/buklodCommunityCommentAdCadence';
import { showBuklodAdOpportunity, warmBuklodAdOpportunity } from '@/lib/buklodAdOpportunities';

import BuklodFirstViewAd from '@/components/BuklodFirstViewAd';
import BuklodVideoCompanionAd from '@/components/BuklodVideoCompanionAd';
import {
  buildCommunityFeedWithInlineAds,
  isCommunityFeedInlineAdRow,
} from '@/lib/buklodAdPlacements';
import { useBuklodCommunityAdViewability } from '@/hooks/useBuklodCommunityAdViewability';
import {
  useBuklodScrollBottomInset,
  useBuklodDrawerBottomInset,
} from '@/lib/buklodSafeArea';
import BuklodPostInternalShare
  from '@/components/BuklodPostInternalShare';
import {
  BuklodCommunityGifPicker,
  BuklodCommunityGifPreview,
  type BuklodCommunityGifFile,
} from '@/components/BuklodCommunityGifPicker';

import {
  VideoView,
  useVideoPlayer,
} from 'expo-video';

import {
  uploadCommunityVideoFile,
  uploadCommunityPhotoFile,
  uploadCommunityGifFile,
  mapWithConcurrency,
  persistCommunityVideoPoster,
} from '@/lib/uploadCommunityVideoFile';
import { WALL_NEW_PHOTOS as COMMUNITY_MAX_PHOTOS, checkWallDraft, WALL_NOTICE } from '@/lib/communityWallLean';
import { pickCommunityPhotos, pickCommunityGallery } from '@/lib/buklodPickCommunityPhotos';
import {
  attachCommunityPostMedia,
  discardIncompleteCommunityPost,
  extractCreatedRecordId,
  loadCommunityPostMediaByPostIds,
} from '@/lib/buklodCommunityPostMedia';
import { enqueueCommunityPublish } from '@/lib/buklodCommunityPublishQueue';
import { BuklodPhotoEditor } from '@/components/BuklodPhotoEditor';
/* PATCH_186B_PHOTO_EDITOR_IMPORT */
type Props = {
  scope: BuklodScope;
  focusPostId?: string;
  focusComments?: boolean;
  focusCommentId?: string;
};

type Reaction = BuklodCommunityReactionKey;

type ViewMode =
  | 'wall'
  | 'reels';

type SelectedPhoto = {
  id?: string;
  uri: string;
  base64?: string;
  sizeBytes: number;
};

type SelectedVideo = {
  uri: string;
  mimeType: string;
  sizeBytes: number;
  durationSeconds: number;
};

type SocialPost = {
  id: string;
  scope_id: string;
  user_id: string;
  category: string | null;
  body: string;
  created_at: string;
  author_name: string | null;
  media_path: string | null;
  media_mime_type: string | null;
  media_size_bytes: number | null;
  media_duration_seconds: number | null;
  is_reel?: boolean;
  reaction_counts: Record<string, number> | null;
  my_reaction: string | null;
  comment_count: number;
  is_owner: boolean;
  can_manage: boolean;
  author_only?: boolean;
  media_url?: string | null;
  media_items?: Array<{
    post_id?: string;
    media_position?: number;
    media_path?: string | null;
    media_mime_type?: string | null;
    media_size_bytes?: number | null;
    media_url?: string | null;
    preview_path?: string | null;
    preview_url?: string | null;
    storage_provider?: string | null;
    external_object_key?: string | null;
  }>;
  comment_preview?: BuklodPostCommentPreview | null;
};

/**
 * Scoped Wall videos are now stored in community_post_media, not necessarily
 * in the legacy community_posts.media_url/media_mime_type columns.
 * A video with a missing/expired URL must still occupy a visible retry tile.
 */
function scopedCommunityVideoMedia(post: SocialPost) {
  const attached = post.media_items?.find(media =>
    String(media.media_mime_type ?? '').trim().toLowerCase().startsWith('video/')
  );
  if (attached) return attached;
  if (String(post.media_mime_type ?? '').trim().toLowerCase().startsWith('video/')) {
    return {
      media_path: post.media_path,
      media_mime_type: post.media_mime_type,
      media_url: post.media_url,
      preview_url: null,
      media_position: 0,
      storage_provider: 'SUPABASE',
      external_object_key: null,
    };
  }
  return null;
}

function replaceScopedCommunityVideoUrl(
  post: SocialPost,
  failed: NonNullable<ReturnType<typeof scopedCommunityVideoMedia>>,
  nextUrl: string,
): SocialPost {
  const current = scopedCommunityVideoMedia(post);
  if (!current ||
    String(current.media_path ?? '') !== String(failed.media_path ?? '') ||
    String(current.media_url ?? '') !== String(failed.media_url ?? '')) return post;

  const updatedItems = post.media_items?.map(media =>
    String(media.media_path ?? '') === String(failed.media_path ?? '') &&
    String(media.media_mime_type ?? '').toLowerCase().startsWith('video/') &&
    String(media.media_url ?? '') === String(failed.media_url ?? '')
      ? { ...media, media_url: nextUrl }
      : media
  );
  return {
    ...post,
    // Old single-media posts still rely on the top-level playable URL.
    media_url: String(post.media_path ?? '') === String(failed.media_path ?? '') &&
      String(post.media_url ?? '') === String(failed.media_url ?? '')
      ? nextUrl
      : post.media_url,
    media_items: updatedItems ?? post.media_items,
  };
}

function isScopedReelPost(post: SocialPost) {
  if (post.is_reel) {
    return true;
  }

  const mime =
    String(
      post.media_mime_type ??
        ''
    )
      .toLowerCase();

  if (!mime.startsWith('video/')) {
    return false;
  }

  return isReelMediaPath(
    post.media_path
  );
}

type ScopeComment = {
  id: string;
  post_id: string;
  user_id: string;
  body: string;
  parent_id: string | null;
  created_at: string;
  commenter_name: string | null;
  is_owner: boolean;
  can_manage: boolean;
  reaction_counts?: Record<string, number> | null;
  my_reaction?: string | null;
};

type ScopedRpcResponse<T> = {
  data: T | null;
  error: { message: string } | null;
};

type ScopedCommentReactionRow = {
  comment_id: string;
  reaction_counts?: Record<string, number> | null;
  my_reaction?: string | null;
};

const RX = BUKLOD_SCOPE_COMMUNITY_REACTIONS;

/* PATCH_173F_R2_PUBLIC_REELS_PARITY
 *
 * Exact-scope Reels now use the same playback behavior
 * as Public BUKLOD Reels:
 * - expo-video
 * - loop=true
 * - native controls
 * - cover content fit
 *
 * Feed ownership remains exact scope.
 */
function ScopePublicReelVideo({
  uri,
  active,
}: {
  uri: string;
  active: boolean;
}) {
  const player =
    useVideoPlayer(
      uri,
      instance => {
        instance.loop =
          true;
      },
    );

  useEffect(() => {
    try {
      if (active) player.play();
      else player.pause();
    } catch {
      // The row may have recycled its native player during scrolling.
    }
  }, [active, player]);

  return (
    <View
      style={
        styles.publicReelVideoFrame
      }
    >
      <VideoView
        player={
          player
        }
        style={
          styles.publicReelVideo
        }
        nativeControls
        contentFit="cover"
      />
    </View>
  );
}

function inferVideoMime(
  asset: any
): string {
  const direct =
    String(
      asset?.mimeType ??
      ''
    ).toLowerCase();

  if (
    direct === 'video/mp4' ||
    direct === 'video/quicktime' ||
    direct === 'video/webm'
  ) {
    return direct;
  }

  const name =
    String(
      asset?.fileName ??
      asset?.uri ??
      ''
    ).toLowerCase();

  if (
    name.endsWith('.mov')
  ) {
    return 'video/quicktime';
  }

  if (
    name.endsWith('.webm')
  ) {
    return 'video/webm';
  }

  return 'video/mp4';
}

function videoExtension(
  mime: string
): string {
  if (
    mime === 'video/quicktime'
  ) {
    return 'mov';
  }

  if (
    mime === 'video/webm'
  ) {
    return 'webm';
  }

  return 'mp4';
}

function formatTime(
  value: string
): string {
  try {
    return new Date(
      value
    ).toLocaleString();
  }
  catch {
    return value;
  }
}

function reactionTotal(
  post: SocialPost
): number {
  return Object
    .values(
      post.reaction_counts ??
      {}
    )
    .reduce(
      (
        total,
        value
      ) =>
        total +
        Number(
          value ??
          0
        ),
      0
    );
}

function scopeLabel(
  scope: BuklodScope
): string {
if (
    scope.scope_type ===
      'CLUSTER'
  ) {
    return 'Cluster';
  }

  return 'Organization';
}

export default function BuklodExclusiveScopeCommunity(props: Props) {
  const { user } = useAuth();
  // Remount all private data and pending tasks when account or scope changes.
  return <ScopedCommunitySession key={JSON.stringify([user?.id, props.scope.scope_type, props.scope.scope_id])} {...props} />;
}

function ScopedCommunitySession({
  scope,
  focusPostId,
  focusComments = false,
  focusCommentId,
}: Props) {
  const { theme } = useBuklodTheme();
  const activeSharePath = usePathname();
  const incomingShare = useBuklodIncomingShare();
  const incomingGifSignature = useRef('');
  const pendingScopeGif = useRef<{uri:string; ownerId:string; scopeId:string}|null>(null);
  const [scopeGifNotice, setScopeGifNotice] = useState<string|null>(null);
  const focusId = String(focusPostId ?? '').trim();
  const focusComment = String(focusCommentId ?? '').trim();
  const focusCommentScrollRef=useRef<ScrollView|null>(null);
  const {
    user,
  } = useAuth();
  const {
    isConnected,
    isInternetReachable,
  } = useNetwork();
  const photoCapacity = wallPhotoCapacity(useRuntimeConfig().config?.features);
  const scopedOnline =
    isConnected &&
    isInternetReachable !== false;
  const scopedOnlineRef = useRef(scopedOnline);
  scopedOnlineRef.current = scopedOnline;
  const {
    openReport,
    reportSheet,
  } = useBuklodContentReport();

  const postReactBusyRef = useRef(new Set<string>());
  const commentReactBusyRef = useRef(new Set<string>());
  const reactionContext=JSON.stringify([user?.id??'',scope.scope_id]);
  const reactionContextRef=useRef(reactionContext);
  reactionContextRef.current=reactionContext;

  const [
    mode,
    setMode,
  ] =
    useState<ViewMode>(
      'wall'
    );
  /* PATCH_173F_R11_AUTOPLAY_REEL_PREVIEW_OPTION */
  const [
    autoPlayPreview,
    setAutoPlayPreview,
  ] =
    useState(false);

  const [
    posts,
    setPosts,
  ] =
    useState<SocialPost[]>(
      []
    );
  const postsRef = useRef(posts);
  const feedAccessDeniedRef = useRef(false);
  postsRef.current = posts;
  const videoRefreshAttemptsRef = useRef(new Map<string, number>());
  const videoRefreshInFlightRef = useRef(new Set<string>());

  const recoverScopedWallVideo = async (post: SocialPost, manual = false) => {
    const postId = String(post.id ?? '').trim();
    if (!postId || videoRefreshInFlightRef.current.has(postId)) return;
    const failed = scopedCommunityVideoMedia(post);
    const failedUri = String(failed?.media_url ?? '').trim();
    const mediaPath = String(failed?.media_path ?? '').trim();
    const attempts = manual ? 0 : (videoRefreshAttemptsRef.current.get(postId) ?? 0);
    if (attempts >= 2) return;
    videoRefreshAttemptsRef.current.set(postId, attempts + 1);
    videoRefreshInFlightRef.current.add(postId);
    const loadSeq = scopeMediaLoadSeqRef.current;
    try {
      // Refresh the failed source, including the sidecar AWS object key.
      // A missing initial URL falls back to the RLS-scoped media RPC below.
      const awsKey = String(failed?.external_object_key ?? '').trim() ||
        (mediaPath.startsWith('aws:') ? mediaPath.slice(4) : '');
      const next = failed && failedUri && awsKey
        ? await getAwsWallVideoViewUrl(postId, awsKey, true).catch(() => null)
        : failed && failedUri && mediaPath && !mediaPath.startsWith('aws:')
          ? await resignCommunityMediaUrl(mediaPath).catch(() => null)
          : null;
      if (scopeMediaLoadSeqRef.current !== loadSeq) return;
      if (next && next !== failedUri && failed) {
        setPosts(current => current.map(row =>
          String(row.id) === postId
            ? replaceScopedCommunityVideoUrl(row, failed, next)
            : row
        ));
        return;
      }
      // Missing initial URL or old/unauthorized/stale media metadata:
      // reread only this post, never create new rows or bypass scope RLS.
      const refreshed = await loadCommunityPostMediaByPostIds(
        [postId], { forceFreshVideoUrls: true }
      ).catch(() => null);
      if (scopeMediaLoadSeqRef.current !== loadSeq) return;
      const items = refreshed?.[postId];
      if (!items?.length) return;
      setPosts(current => current.map(row =>
        String(row.id) === postId &&
        (!failed || String(scopedCommunityVideoMedia(row)?.media_path ?? '') === mediaPath)
          ? { ...row, media_items: items }
          : row
      ));
    } finally {
      videoRefreshInFlightRef.current.delete(postId);
    }
  };
  const feedRef = useRef<FlatList<any> | null>(null);
  const [focusedPost, setFocusedPost] = useState<SocialPost | null>(null);
  const [focusLoading, setFocusLoading] = useState(false);
  const [focusUnavailable, setFocusUnavailable] = useState(false);

  const [
    loading,
    setLoading,
  ] =
    useState(true);

  const [
    busy,
    setBusy,
  ] =
    useState(false);

  const [
    publishNotice,
    setPublishNotice,
  ] =
    useState<string | null>(
      null
    );

  const [
    body,
    setBody,
  ] =
    useState('');

  const [
    mentions,
    setMentions,
  ] =
    useState<BuklodMention[]>([]);

  const [
    photos,
    setPhotos,
  ] =
    useState<SelectedPhoto[]>(
      []
    );
  const [collageLayout,setCollageLayout] = useState<CommunityPhotoCollageLayout>('grid');
  const [scopedPostFeedback,setScopedPostFeedback] = useState<string|null>(null);
  const postingSubmissionRef = useRef(false);
  const publishMountedRef = useRef(true);
  useEffect(()=>{
    publishMountedRef.current=true;
    return ()=>{publishMountedRef.current=false;};
  },[]);
  useEffect(()=>{
    if (!scopedPostFeedback) return;
    const timer=setTimeout(()=>setScopedPostFeedback(null),4000);
    return ()=>clearTimeout(timer);
  },[scopedPostFeedback]);
  const photo =
    photos[0] ??
    null;

  const [
    communityGif,
    setCommunityGif,
  ] = useState<BuklodCommunityGifFile | null>(null);

  const [
    communityGifPickerOpen,
    setCommunityGifPickerOpen,
  ] = useState(false);

  /* PATCH_186B_PHOTO_EDITOR_SCOPE_STATE */
  const [
    scopePhotoEditorUri,
    setScopePhotoEditorUri,
  ] = useState<string | null>(null);

  const [
    reel,
    setReel,
  ] =
    useState<SelectedVideo | null>(
      null
    );

  const [
    wallVideo,
    setWallVideo,
  ] =
    useState<SelectedVideo | null>(
      null
    );

  const [
    wallVideoBusy,
    setWallVideoBusy,
  ] =
    useState(false);

  const [
    videoUploadPercent,
    setVideoUploadPercent,
  ] =
    useState<number | null>(
      null
    );

  const [
    commentOpen,
    setCommentOpen,
  ] =
    useState(false);

  const scopedCommentOpenRef = useRef(commentOpen);
  scopedCommentOpenRef.current = commentOpen;

  const [
    commentPost,
    setCommentPost,
  ] =
    useState<SocialPost | null>(
      null
    );

  const [
    comments,
    setComments,
  ] =
    useState<ScopeComment[]>(
      []
    );

  const [
    photoViewer,
    setPhotoViewer,
  ] =
    useState<{
      uris: string[];
      paths?: string[];
      index: number;
    } | null>(null);

  const [
    commentText,
    setCommentText,
  ] =
    useState('');

  const [
    commentMentions,
    setCommentMentions,
  ] =
    useState<BuklodMention[]>([]);
  const [commentMedia, setCommentMedia] = useState<BuklodCommentMedia | null>(null);
  const [commentMediaPreview, setCommentMediaPreview] = useState<string | null>(null);
  const [commentLoading, setCommentLoading] = useState(false);
  const [commentLoadError, setCommentLoadError] = useState<string | null>(null);
  const [wallComposerOpen, setWallComposerOpen] = useState(false);
  const [draftWallStyle,setDraftWallStyle]=useState<WallPostStyle>(DEFAULT_WALL_POST_STYLE);
  const wallStyles=useWallPostStyles(user?.id,posts,wallComposerOpen&&mode==='wall',String(scope.scope_id));
  const [styleScreenFocused,setStyleScreenFocused]=useState(false);
  const [styleVisibleIds,setStyleVisibleIds]=useState<string[]>([]);
  useFocusEffect(useCallback(()=>{setStyleScreenFocused(true);return()=>setStyleScreenFocused(false);},[]));
  useEffect(()=>{setDraftWallStyle(DEFAULT_WALL_POST_STYLE);setStyleVisibleIds([]);},[user?.id,scope.scope_id]);
  const largeScopedText = mode === 'wall' && !photos.length && !wallVideo && !communityGif &&
    Array.from(body.trim()).length > 0 && Array.from(body.trim()).length <= 80;
  const focusScopedComposerRef = useRef(false);
  const scopedComposerInputRef = useRef<TextInput | null>(null);
  useEffect(() => {
    if (!wallComposerOpen || !focusScopedComposerRef.current) return;
    focusScopedComposerRef.current = false;
    const frame = requestAnimationFrame(() => scopedComposerInputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [wallComposerOpen]);
  const commentLoadSeqRef = useRef(0);
  const commentActivePostRef = useRef<string | null>(null);
  const commentSubmitRef = useRef(false);

  const [
    composerVideoOpen,
    setComposerVideoOpen,
  ] =
    useState(false);

  const [
    commentBusy,
    setCommentBusy,
  ] =
    useState(false);

  const [
    replyTo,
    setReplyTo,
  ] =
    useState<ScopeComment | null>(
      null
    );

  const [
    reactionDetailsPost,
    setReactionDetailsPost,
  ] =
    useState<
      | SocialPost
      | CommunityReactionDetailsTarget
      | null
    >(null);

  const [
    reactionDetailsFilter,
    setReactionDetailsFilter,
  ] = useState<string | null>(null);

  const openReactionDetails = (
    target:
      | SocialPost
      | CommunityReactionDetailsTarget,
    filter?: string | null,
  ) => {
    setReactionDetailsFilter(filter ?? null);
    setReactionDetailsPost(target);
  };

  const openCommentReactionDetails = (
    comment: ScopeComment,
    filter?: string | null,
  ) => {
    const knownNames: Record<string, string> =
      {};

    for (const row of comments) {
      const userId = String(
        row?.user_id ?? ''
      ).trim();
      const name = String(
        row?.commenter_name ?? ''
      ).trim();

      if (userId && name) {
        knownNames[userId] = name;
      }
    }

    openReactionDetails(
      {
        comment_id: comment.id,
        reaction_counts:
          comment.reaction_counts ?? {},
        total_reactions:
          sumCommunityReactionCounts(
            comment.reaction_counts
          ),
        known_display_names:
          knownNames,
      },
      filter
    );
  };

  const exactAudience =
    `${scope.name} members only`;

  /* BUKLOD_OFFLINE_R2_SCOPED_COMMUNITY */
  const scopedCommunityOfflineCacheKey =
    `scope-community:${scope.scope_type}:${scope.scope_id}`;

  useEffect(() => {
    if (!user?.id) {
      return;
    }

    let active = true;

    void getOfflineCache<SocialPost[]>(
      scopedCommunityOfflineCacheKey,
      {
        userId: user.id,
        allowStale: true,
      }
    )
      .then(cached => {
        if (
          active &&
          !feedAccessDeniedRef.current &&
          cached?.data?.length
        ) {
          setPosts(current =>
            current.length
              ? current
              : cached.data
          );
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [
    scopedCommunityOfflineCacheKey,
    user?.id,
  ]);

  useEffect(() => {
    if (
      !user?.id ||
      feedAccessDeniedRef.current ||
      posts.length === 0
    ) {
      return;
    }

    const timer =
      setTimeout(() => {
        if (feedAccessDeniedRef.current) return;
        void setOfflineCache(
          scopedCommunityOfflineCacheKey,
          posts.slice(0, 80),
          {
            userId: user.id,
            ttlMs: 30 * 60 * 1000,
          }
        ).catch(
          () => undefined
        );
      }, 220);

    return () =>
      clearTimeout(timer);
  }, [
    posts,
    scopedCommunityOfflineCacheKey,
    user?.id,
  ]);
  const scopeMediaLoadSeqRef = useRef(0);
  const feedLimitRef = useRef(12);
  const feedFlightRef = useRef<number | null>(null);
  const feedQueuedRef = useRef(false);
  const feedRetryUsedRef = useRef(false);
  const feedUserScrolledRef = useRef(false);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [hasMoreFeed, setHasMoreFeed] = useState(false);
  const load =
    useCallback(
      async (): Promise<void> => {
        if (feedFlightRef.current === scopeMediaLoadSeqRef.current) {
          feedQueuedRef.current = true;
          return;
        }
        const loadSeq = ++scopeMediaLoadSeqRef.current;
        feedFlightRef.current = loadSeq;
        setFeedError(null);
        if (!postsRef.current.length) {
          setLoading(true);
        }

        try {
          if (!scopedOnlineRef.current) {
            const cached =
              user?.id
                ? await getOfflineCache<SocialPost[]>(
                    scopedCommunityOfflineCacheKey,
                    {
                      userId: user.id,
                      allowStale: true,
                    }
                  )
                : null;

            // Ignore cache read completing after a scope/user switch.
            if (scopeMediaLoadSeqRef.current !== loadSeq) return;
            if (!feedAccessDeniedRef.current && cached?.data?.length) {
              setPosts(cached.data);
            } else if (!postsRef.current.length) {
              setFeedError('Community is offline. Reconnect to refresh.');
            }

            return;
          }

          const {
            data,
            error,
          } =
            await boundedBuklodRead<any>(
              (supabase as any).rpc(
                'buklod_scope_social_feed_v1',
                {
                  p_scope_id:
                    scope.scope_id,
                  p_limit:
                    feedLimitRef.current,
                }
              ),
              8000,
              'Scoped community'
            );

          if (
            error
          ) {
            throw error;
          }

          const rows = (data ?? []) as SocialPost[];
          if (scopeMediaLoadSeqRef.current !== loadSeq) return;

          feedAccessDeniedRef.current = false;
          feedRetryUsedRef.current = false;
          setHasMoreFeed(rows.length >= feedLimitRef.current && feedLimitRef.current < 120);
          setLoading(false);
          // Paint the authorized scope posts immediately. Primary photos have
          // durable paths even when additional photo metadata is still coming.
          // An empty media_items means "still pending", not "deleted".
          // Retain previously painted multi-photos only if the same post ID
          // still points at the same durable primary Storage object.
          const initialRows = rows.map(row => ({
            ...row,
            media_items: [] as SocialPost['media_items'],
          }));
          setPosts(previous => {
            if (scopeMediaLoadSeqRef.current !== loadSeq) return previous;
            const retained = preservePendingCommunityWallMedia(previous, initialRows);
            const displayRows = retained.map(row => ({
              ...row,
              media_items: row.media_items?.length
                ? row.media_items
                : row.media_path || row.media_url
                  ? [{
                      post_id: row.id,
                      media_position: 0,
                      media_path: row.media_path,
                      media_mime_type: row.media_mime_type,
                      media_size_bytes: row.media_size_bytes,
                      media_url: row.media_url,
                    }]
                  : [],
            }));
            return keepStableCommunityMedia(previous, displayRows);
          });

          // Start one media request and reuse its result even if it finishes
          // after names/comments. Never permanently discard late multi-photos.
          const mediaPromise = rows.length
            ? loadCommunityPostMediaByPostIds(rows.map(row => row.id))
            : Promise.resolve({} as Record<string, any[]>);
          void mediaPromise.then(mediaMap => {
            if (scopeMediaLoadSeqRef.current !== loadSeq) return;
            const normalized: Record<string, any[]> = {};
            for (const [postId, items] of Object.entries(mediaMap)) {
              normalized[postId] = items.map((item: any) => ({
                ...item,
                media_url: peekCommunityMediaUrl(item.media_path, item.media_url)
                  ?? item.media_url,
              }));
            }
            setPosts(previous =>
              scopeMediaLoadSeqRef.current === loadSeq
                ? applyCommunityWallMediaHydration(previous, normalized)
                : previous
            );
          }).catch(error => {
            console.warn('Scoped community media:', error?.message ?? error);
          });

          // Start a single RLS-aware batch preview before name hydration,
          // without permanently discarding the comment after 4 seconds.
          const previewPromise = fetchBuklodPostCommentPreviews(
            rows.map(row => row.id),
            rows.filter(row => Number(row.comment_count ?? 0)>0).map(row => row.id),
          );
          // Only update exact in-scope posts; do not reset already-hydrated
          // photos, reactions or a newer preview on a slow connection.
          const requestedCommentIds = new Set(rows.map(row => String(row.id)));
          void previewPromise
            .then(previews => {
              if (scopeMediaLoadSeqRef.current !== loadSeq) return;
              setPosts(previous => {
                let changed = false;
                const updated = previous.map(post => {
                  const id = String(post.id);
                  const latest = requestedCommentIds.has(id) ? previews[id] : null;
                  const old = post.comment_preview;
                  if (!shouldApplyCommunityRecentComment(old, latest)) return post;
                  changed = true;
                  return { ...post, comment_preview: latest };
                });
                return changed ? updated : previous;
              });
            })
            .catch(error => console.warn('Scoped comment hydration:', error?.message ?? error));
          const namedRows = await withBuklodTimeout(
            hydratePersonNamesOnRows(rows, 'user_id', 'author_name'),
            4000,
            'Scoped names'
          ).catch(() => rows);
          if (scopeMediaLoadSeqRef.current !== loadSeq) return;
          const namesById = new Map(namedRows.map(row => [String(row.id), row]));
          setPosts(previous => previous.map(post => {
            if (scopeMediaLoadSeqRef.current !== loadSeq) return post;
            const enriched = namesById.get(String(post.id));
            if (!enriched) return post;
            return {
              ...post,
              author_name: enriched.author_name ?? post.author_name,
              comment_preview: post.comment_preview ?? null,
            };
          }));
        }
        catch (
          error: any
        ) {
          if (scopeMediaLoadSeqRef.current !== loadSeq) return;
          const denied = /exclusive to active members|authentication required|permission denied|not authorized|jwt expired/i.test(String(error?.message ?? error));
          if (denied) {
            feedAccessDeniedRef.current = true;
            if (user?.id) void removeOfflineCache(scopedCommunityOfflineCacheKey, user.id).catch(() => undefined);
            setPosts([]);
            setHasMoreFeed(false);
          }
          // Do not replace a successfully painted feed with stale disk data.
          setFeedError(denied ? 'Community access is unavailable.' : 'Could not refresh community. Check your connection and retry.');
          console.warn('Scoped community load:', error?.message ?? error);
        }
        finally {
          if (feedFlightRef.current === loadSeq) feedFlightRef.current = null;
          if (scopeMediaLoadSeqRef.current === loadSeq) {
            setLoading(false);
            if (feedQueuedRef.current) {
              feedQueuedRef.current = false;
              void load();
            }
          }
        }
      },
      [
        scope.scope_id,
        scopedCommunityOfflineCacheKey,
        user?.id,
      ]
    );

  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(
    () => {
      feedLimitRef.current = 12;
      feedQueuedRef.current = false;
      feedRetryUsedRef.current = false;
      feedUserScrolledRef.current = false;
      setHasMoreFeed(false);
      void loadRef.current();
      return () => { scopeMediaLoadSeqRef.current += 1; };
    },
    [scope.scope_id, user?.id]
  );

  useEffect(() => {
    if (!scopedOnline || !feedError?.startsWith('Could not refresh') || feedRetryUsedRef.current) return;
    const timer = setTimeout(() => {
      feedRetryUsedRef.current = true;
      void loadRef.current();
    }, 1500);
    return () => clearTimeout(timer);
  }, [feedError, scopedOnline, scope.scope_id, user?.id]);

  useEffect(() => {
    if (scopedOnline && feedError?.startsWith('Community is offline')) void loadRef.current();
  }, [scopedOnline, feedError]);

  useEffect(
    () => {
      let reloadTimer:
        ReturnType<typeof setTimeout> | null = null;

      const requestReload = () => {
        if (reloadTimer) {
          clearTimeout(reloadTimer);
        }

        reloadTimer = setTimeout(() => {
          reloadTimer = null;
          void loadRef.current();
        }, 900);
      };

      const channel =
        supabase
          .channel(
            `exclusive-scope-community:${scope.scope_id}`
          )
          .on(
            'postgres_changes',
            {
              event:
                '*',
              schema:
                'public',
              table:
                'community_posts',
              filter:
                `scope_id=eq.${scope.scope_id}`,
            },
            requestReload
          )
          .subscribe();

      // Membership-authorized broadcast reaches viewers even when an UPDATE
      // makes the updated row unreadable under RLS (Postgres Changes cannot).
      const privacyChannel = supabase
        .channel(`buklod-scope-posts:${scope.scope_id}`, {
          config: { private: true },
        })
        .on('broadcast', { event: 'post_changed' }, (event: any) => {
          const change = event?.payload ?? {};
          const postId = typeof change.post_id === 'string' ? change.post_id : '';
          if (postId && change.visibility_revoked === true) {
            scopeMediaLoadSeqRef.current += 1;
            setPosts(current => current.filter(post =>
              String(post.id) !== postId || String(post.user_id) === String(user?.id)
            ));
          }
          requestReload();
        })
        .subscribe();

      // Public posts synchronized into a scope are revoked on the PUBLIC
      // broadcast, not the scoped-post channel.
      const unsubscribePublicPrivacy = subscribeBuklodPublicPostChanges((change) => {
        if (change.visibility_revoked !== true) return;
        const postId = typeof change.post_id === 'string' ? change.post_id : '';
        if (!postId) return;
        scopeMediaLoadSeqRef.current += 1;
        setPosts(current => current.filter(post =>
          String(post.id) !== postId || String(post.user_id) === String(user?.id)
        ));
        requestReload();
      });

      return () => {
        if (reloadTimer) {
          clearTimeout(reloadTimer);
        }

        void supabase.removeChannel(channel);
        void supabase.removeChannel(privacyChannel);
        unsubscribePublicPrivacy();
      };
    },
    [
      scope.scope_id,
      user?.id,
    ]
  );

  /* PATCH_186O_EXACT_SCOPE_WALL_VIDEO */
  const reelPosts =
    useMemo(
      () =>
        posts.filter(
          isScopedReelPost
        ),
      [
        posts,
      ]
    );

  const wallPosts =
    useMemo(
      () => {
        const regular = posts.filter(
          post =>
            !isScopedReelPost(
              post
            )
        );
        return focusedPost
          ? [focusedPost, ...regular.filter(post => post.id !== focusedPost.id)]
          : regular;
      },
      [
        posts,
        focusedPost,
      ]
    );

  const visiblePosts =
    mode ===
      'reels'
      ? reelPosts
      : wallPosts;

  const wallFeedRows =
    useMemo(
      () =>
        buildCommunityFeedWithInlineAds(
          wallPosts,
        ),
      [
        wallPosts,
      ],
    );

  const {
    onViewableItemsChanged: onCommunityAdViewableItemsChanged,
    onVideoViewableItemsChanged: onCommunityVideoViewableItemsChanged,
    viewabilityConfig: communityAdViewabilityConfig,
    videoViewabilityConfig: communityVideoViewabilityConfig,
    extraData: communityAdExtraData,
    visibleVideoPostId,
    retainedVideoPostId,
    preloadVideoPostId,
    preloadAdId,
    registerVideoFrame,
    onVideoFrameLayout,
  } = useBuklodCommunityAdViewability(
    mode === 'reels' ? visiblePosts : wallFeedRows,
  );
  const scopedStyleViewabilityDelegate=useRef(onCommunityAdViewableItemsChanged);
  scopedStyleViewabilityDelegate.current=onCommunityAdViewableItemsChanged;
  const scopedStyleViewabilityEnabled=useRef(wallStyles.enabled);
  scopedStyleViewabilityEnabled.current=wallStyles.enabled;
  const scopedStyleViewability=useRef((event:{viewableItems:Array<{item?:any}>})=>{
    scopedStyleViewabilityDelegate.current(event);
    if(!scopedStyleViewabilityEnabled.current)return;
    const ids=event.viewableItems.map(row=>String(row.item?.id??'')).filter(Boolean).slice(0,6);
    setStyleVisibleIds(prev=>prev.join('|')===ids.join('|')?prev:ids);
  }).current;
  const scopedStyleExtraData=useMemo(()=>wallStyles.enabled?[communityAdExtraData,wallStyles.styles,styleVisibleIds,styleScreenFocused,wallComposerOpen,commentOpen]:communityAdExtraData,[wallStyles.enabled,wallStyles.styles,styleVisibleIds,styleScreenFocused,wallComposerOpen,commentOpen,communityAdExtraData]);
  const communityViewabilityPairs = useRef([
    { viewabilityConfig: communityAdViewabilityConfig,
      onViewableItemsChanged: scopedStyleViewability },
    { viewabilityConfig: communityVideoViewabilityConfig,
      onViewableItemsChanged: onCommunityVideoViewableItemsChanged },
  ]).current;

  const listData =
    mode ===
      'reels'
      ? visiblePosts
      : wallFeedRows;

  const scrollBottomInset =
    useBuklodScrollBottomInset({
      extra: 12,
    });
  const drawerBottomInset =
    useBuklodDrawerBottomInset();
  /* PATCH_186B_PHOTO_EDITOR_SCOPE_FLOW */
  const choosePhoto =
    async () => {
      if (!photoCapacity) return Alert.alert('Community', WALL_STORAGE_NOTICE);
      try {
        const picked =
          await pickCommunityPhotos({
            remaining:
              COMMUNITY_MAX_PHOTOS -
              photos.length,
            maxPhotos:
              COMMUNITY_MAX_PHOTOS,
          });

        if (!picked.length) {
          return;
        }

        setCommunityGif(null);
        setPhotos(current =>
          [
            ...current,
            ...picked.map(item => ({
              id: item.id,
              uri: item.uri,
              sizeBytes: 0,
            })),
          ].slice(0, COMMUNITY_MAX_PHOTOS)
        );
        setReel(null);
        setWallVideo(null);
      }
      catch (e: any) {
        Alert.alert(
          'Photo',
          e?.message ||
            'Could not select photos.'
        );
      }
    };

  const acceptVideo =
    async (
      asset: any
    ) => {
      const durationSeconds =
        readVideoDurationSeconds(
          asset
        );

      if (
        durationSeconds >
        BUKLOD_REEL_MAX_DURATION_SECONDS
      ) {
        Alert.alert(
          'Reel Too Long',
          BUKLOD_REEL_TOO_LONG_MESSAGE
        );

        return;
      }

      const sizeBytes =
        await readVideoSizeBytes(
          asset,
          async (uri, options) =>
            FileSystem.getInfoAsync(
              uri,
              options as any
            )
        );

      const validationError =
        validateCommunityVideoUpload({
          durationSeconds,
          sizeBytes,
          isReel: true,
        });

      if (validationError) {
        Alert.alert(
          'Reel',
          validationError
        );
        return;
      }

      setReel(
        {
          uri:
            asset.uri,
          mimeType:
            inferVideoMime(
              asset
            ),
          sizeBytes,
          durationSeconds,
        }
      );

      setCommunityGif(null);

      setPhotos(
        []
      );

      setWallVideo(
        null
      );
};

  const acceptWallVideo =
    async (
      asset: any
    ) => {
      const durationSeconds =
        readVideoDurationSeconds(
          asset
        );

      if (
        durationSeconds >
        BUKLOD_WALL_VIDEO_MAX_DURATION_SECONDS
      ) {
        Alert.alert(
          'Video Too Long',
          BUKLOD_WALL_VIDEO_TOO_LONG_MESSAGE
        );

        return;
      }

      const sizeBytes =
        await readVideoSizeBytes(
          asset,
          async (uri, options) =>
            FileSystem.getInfoAsync(
              uri,
              options as any
            )
        );

      const validationError =
        validateCommunityVideoUpload({
          durationSeconds,
          sizeBytes,
          isReel: false,
        });

      if (validationError) {
        Alert.alert(
          'Video',
          validationError
        );

        return;
      }

      if (sizeBytes) {
        const quota = await assertCommunityVideoQuotaAvailable(sizeBytes);
        if (quota.allowed === false) {
          Alert.alert('Monthly Video Allowance','This video would exceed your current monthly Community Wall video allowance.');
          return;
        }
      }

      setWallVideo(
        {
          uri:
            asset.uri,
          mimeType:
            inferVideoMime(
              asset
            ),
          sizeBytes,
          durationSeconds,
        }
      );

      setCommunityGif(null);

      setReel(
        null
      );
    };

  const pickWallVideo =
    async () => {
      if (
        busy ||
        wallVideoBusy
      ) {
        return;
      }

      try {
        setWallVideoBusy(
          true
        );

        const permissionGranted =
          await ensureImagePickerLibraryAccess(
            ImagePicker.requestMediaLibraryPermissionsAsync
          );

        if (
          !permissionGranted
        ) {
          Alert.alert(
            'Video Permission',
            'Please allow BUKLOD to access your videos.'
          );

          return;
        }

        const result =
          await launchResilientMediaLibrary({
              mediaTypes: [
                'videos',
              ],
              allowsEditing:
                false,
              quality:
                1,
            });

        if (
          result.canceled ||
          !result.assets?.[0]
        ) {
          return;
        }

        await acceptWallVideo(
          result.assets[0]
        );
      }
      catch (e: any) {
        Alert.alert(
          'Video',
          e?.message ||
            'Could not select this video.'
        );
      }
      finally {
        setWallVideoBusy(
          false
        );
      }
    };

  const chooseGallery =
    async () => {
      if (!photoCapacity) return Alert.alert('Community', WALL_STORAGE_NOTICE);
      if (busy || wallVideoBusy) {
        return;
      }

      try {
        setWallVideoBusy(true);

        const picked = await pickCommunityGallery({
          photoRemaining: COMMUNITY_MAX_PHOTOS - photos.length,
          hasVideo: !!wallVideo,
        });

        if (!picked) {
          return;
        }

        if (picked.photos.length || picked.videoAsset) {
          setCommunityGif(null);
          setReel(null);
        }

        if (picked.photos.length) {
          setPhotos(current =>
            [
              ...current,
              ...picked.photos.map(photo => ({
                id: photo.id,
                uri: photo.uri,
                sizeBytes: 0,
              })),
            ].slice(0, COMMUNITY_MAX_PHOTOS)
          );
        }

        if (picked.videoAsset) {
          await acceptWallVideo(picked.videoAsset);
        }
      }
      catch (error: any) {
        Alert.alert(
          'Gallery',
          error?.message || 'Could not open the gallery.'
        );
      }
      finally {
        setWallVideoBusy(false);
      }
    };

  const chooseReel =
    async () => {
      if (
        busy
      ) {
        return;
      }

      const permissionGranted =
        await ensureImagePickerLibraryAccess(
          ImagePicker.requestMediaLibraryPermissionsAsync
        );

      if (
        !permissionGranted
      ) {
        Alert.alert(
          'Video Permission',
          'Please allow BUKLOD to access your videos.'
        );

        return;
      }

      const result =
        await launchResilientMediaLibrary(
            {
              mediaTypes:
                [
                  'videos',
                ],
              allowsEditing:
                false,
              quality:
                1,
            }
          );

      if (
        result.canceled ||
        !result.assets
          ?.length
      ) {
        return;
      }

      await acceptVideo(
        result.assets[0]
      );
    };

  const recordReel =
    async () => {
      if (
        busy
      ) {
        return;
      }

      const permission =
        await ImagePicker
          .requestCameraPermissionsAsync();

      if (
        !permission.granted
      ) {
        Alert.alert(
          'Camera Permission',
          'Camera access is required to record a Reel.'
        );

        return;
      }

      const result =
        await ImagePicker
          .launchCameraAsync(
            {
              mediaTypes:
                [
                  'videos',
                ],
              videoMaxDuration:
                BUKLOD_REEL_MAX_DURATION_SECONDS,
              quality:
                1,
            }
          );

      if (
        result.canceled ||
        !result.assets
          ?.length
      ) {
        return;
      }

      await acceptVideo(
        result.assets[0]
      );
    };

  const clearMedia =
    () => {
      setPhotos(
        []
      );

      setReel(
        null
      );

      setWallVideo(
        null
      );

      setCommunityGif(null);
    };

  const publish =
    async () => {
      if (
        !user?.id || postingSubmissionRef.current
      ) {
        return;
      }

      if (photos.length && !photoCapacity) return Alert.alert('Community', WALL_STORAGE_NOTICE);
      try { checkWallDraft(photos, !!wallVideo || !!communityGif || !!reel); }
      catch { return Alert.alert('Community', WALL_NOTICE); }
      if (
        mode === 'reels' ||
        !!reel ||
        !!wallVideo ||
        !!communityGif
      ) {
        Alert.alert(
          'Community',
          'Community accepts text and photos only. Video posting is disabled in this BUKLOD Main release.'
        );
        return;
      }

      const cleanBody =
        body.trim();

      const publishingReel = false;

      if (
        publishingReel &&
        !reel
      ) {
        Alert.alert(
          'Nothing to Post',
          'Select a Reel video first.'
        );

        return;
      }

      if (
        !publishingReel &&
        !cleanBody &&
        !photos.length &&
        !wallVideo &&
        !communityGif
      ) {
        Alert.alert(
          'Nothing to Post',
          'Write a message or add photos or a video first.'
        );

        return;
      }

      if (
        !publishingReel &&
          (
          (communityGif && (photos.length || wallVideo))
        )
      ) {
        Alert.alert(
          'BUKLOD',
          WALL_NOTICE
        );

        return;
      }

      postingSubmissionRef.current = true;
      const snapshot = {
        wallStyle:wallStyles.enabled?authorizeWallPostStyle(draftWallStyle,wallStyles.rankName,!!(photos.length||wallVideo||communityGif||publishingReel),wallStyles.redeemedBonusKeys):DEFAULT_WALL_POST_STYLE,
        photos: [...photos],
        collageLayout,
        wallVideo:
          wallVideo as SelectedVideo | null,
        reel:
          reel as SelectedVideo | null,
        communityGif:
          communityGif as BuklodCommunityGifFile | null,
        cleanBody,
        mentions: mentionsStillInText(cleanBody, mentions),
        publishingReel:
          publishingReel as boolean,
        userId: user.id,
        scopeId: scope.scope_id,
      };

      setBody('');
      setDraftWallStyle(DEFAULT_WALL_POST_STYLE);
      setMentions([]);
      clearMedia();
      setCollageLayout('grid');
      setWallComposerOpen(false);
      setScopedPostFeedback('Publishing to Community…');
      setBusy(false);
      setPublishNotice(
        snapshot.communityGif
          ? 'Uploading GIF in the background…'
          : snapshot.publishingReel || snapshot.wallVideo
          ? 'Uploading video… Keep BUKLOD open'
          : snapshot.photos.length
            ? 'Uploading photos… Keep BUKLOD open'
            : 'Posting in the background…'
      );

      void (async () => {
      let uploadedPath:
        string |
        null =
          null;
      let createdPostId:
        string |
        null =
          null;
      let createAttempted = false;
      let postConfirmed = false;
      const assertPublishAccount = async () => {
        const {data,error} = await supabase.auth.getSession();
        if(error || data.session?.user.id!==snapshot.userId) {
          throw new Error('Account changed during posting.');
        }
      };
      let extraMedia:
        Array<{
          media_path: string;
          media_mime_type: string;
          media_size_bytes: number;
          preview_path?: string;
          preview_bytes?: number;
        }> =
          [];

      try {
        let mediaMime:
          string |
          null =
            null;

        let mediaSize:
          number |
          null =
            null;

        let duration:
          number |
          null =
            null;

        let isReel =
          false;

        if (
          snapshot.communityGif &&
          !snapshot.publishingReel
        ) {
          uploadedPath =
            `scope/${snapshot.scopeId}/${snapshot.userId}/post-gif-${Date.now()}-${Math.random()
              .toString(36)
              .slice(2)}.gif`;

          setPublishNotice(
            'Uploading GIF in the background…'
          );

          const uploadedGif =
            await uploadCommunityGifFile({
              path: uploadedPath,
              uri: snapshot.communityGif.uri,
              sizeBytes: snapshot.communityGif.size,
            });

          mediaMime = 'image/gif';
          mediaSize = uploadedGif.sizeBytes;
          extraMedia = [
            {
              media_path: uploadedPath,
              media_mime_type: 'image/gif',
              media_size_bytes: uploadedGif.sizeBytes,
            },
          ];
        }

        if (
          snapshot.photos.length &&
          !snapshot.publishingReel
        ) {
          const photoUploads =
            await mapWithConcurrency(
              snapshot.photos,
              3,
              async (item, index) => {
                const path =
                  `scope/${snapshot.scopeId}/${snapshot.userId}/post-${Date.now()}-${index}-${Math.random()
                    .toString(36)
                    .slice(2)}.jpg`;

                const uploadedPhoto =
                  await uploadCommunityPhotoFile({
                    path,
                    uri: item.uri,
                    wallPreview: true,
                  });

                return {
                  media_path: uploadedPhoto.path,
                  media_mime_type: 'image/jpeg',
                  media_size_bytes:
                    uploadedPhoto.sizeBytes ||
                    item.sizeBytes ||
                    0,
                };
              }
            );

          uploadedPath =
            photoUploads[0]?.media_path ??
            null;

          mediaMime =
            photoUploads[0]?.media_mime_type ??
            null;

          mediaSize =
            photoUploads[0]?.media_size_bytes ??
            null;

          extraMedia = photoUploads;
          if (photoUploads[0]?.media_path) {
            rememberCommunityCollageLayout(photoUploads[0].media_path, snapshot.collageLayout);
          }
        }

        if (
          snapshot.wallVideo &&
          !snapshot.publishingReel
        ) {
          const extension =
            videoExtension(
              snapshot.wallVideo.mimeType
            );

          uploadedPath =
            `scope/${snapshot.scopeId}/${snapshot.userId}/post-video-${Date.now()}-${Math.random()
              .toString(
                36
              )
              .slice(
                2
              )}.${extension}`;

          setVideoUploadPercent(0);

          const videoPreview = await uploadCommunityVideoFile({
            path:
              uploadedPath,
            uri:
              snapshot.wallVideo.uri,
            contentType:
              snapshot.wallVideo.mimeType,
            generateWallPreview: true,
            onProgress: (progress) => {
              setVideoUploadPercent(
                progress.ratio
              );
              setPublishNotice(
                `Uploading video… Keep BUKLOD open ${Math.round(progress.ratio * 100)}%`
              );
            },
          });

          mediaMime =
            snapshot.wallVideo.mimeType;

          mediaSize =
            snapshot.wallVideo.sizeBytes ||
            null;

          duration =
            snapshot.wallVideo.durationSeconds;

          isReel =
            false;

          extraMedia = [
            {
              media_path: uploadedPath,
              media_mime_type: snapshot.wallVideo.mimeType,
              media_size_bytes: snapshot.wallVideo.sizeBytes || 0,
              ...videoPreview,
            },
            ...extraMedia.filter(
              item =>
                !String(item.media_mime_type ?? '')
                  .toLowerCase()
                  .startsWith('video/')
            ),
          ];
        }

        if (
          snapshot.reel &&
          snapshot.publishingReel
        ) {
          const extension =
            videoExtension(
              snapshot.reel.mimeType
            );

          uploadedPath =
            `scope/${snapshot.scopeId}/${snapshot.userId}/reel-${Date.now()}-${Math.random()
              .toString(
                36
              )
              .slice(
                2
              )}.${extension}`;
          setVideoUploadPercent(0);

          await uploadCommunityVideoFile({
            path:
              uploadedPath,
            uri:
              snapshot.reel.uri,
            contentType:
              snapshot.reel.mimeType,
            onProgress: (progress) => {
              setVideoUploadPercent(
                progress.ratio
              );
              setPublishNotice(
                `Uploading video… Keep BUKLOD open ${Math.round(progress.ratio * 100)}%`
              );
            },
          });

          mediaMime =
            snapshot.reel.mimeType;

          mediaSize =
            snapshot.reel.sizeBytes ||
            null;

          duration =
            snapshot.reel
              .durationSeconds;

          isReel =
            true;
        }

        const fallbackBody =
          isReel
            ? 'Shared a Reel.'
            : snapshot.wallVideo
            ? 'Shared a video.'
            : snapshot.communityGif
            ? 'Shared a GIF.'
            : snapshot.photos.length
            ? 'Shared photos.'
            : snapshot.cleanBody;

        // Check the current session, not the account captured before upload.
        await assertPublishAccount();
        // The server may commit even if its acknowledgement is lost.
        createAttempted = true;
        const {
          data: created,
          error:
            createError,
        } =
          await (
            supabase as any
          ).rpc(
            'buklod_scope_social_create_post_v1',
            {
              p_scope_id:
                snapshot.scopeId,
              p_body:
                snapshot.cleanBody ||
                fallbackBody,
              p_category:
                'discussion',
              p_media_path:
                snapshot.wallVideo &&
                !snapshot.publishingReel
                  ? null
                  : uploadedPath,
              p_media_mime_type:
                snapshot.wallVideo &&
                !snapshot.publishingReel
                  ? null
                  : mediaMime,
              p_media_size_bytes:
                snapshot.wallVideo &&
                !snapshot.publishingReel
                  ? null
                  : mediaSize,
              p_duration_seconds:
                snapshot.wallVideo &&
                !snapshot.publishingReel
                  ? null
                  : duration,
              p_is_reel:
                isReel,
            }
          );

        if (
          createError
        ) {
          throw createError;
        }
        postConfirmed = true;

        const createdId =
          extractCreatedRecordId(created);

        createdPostId = createdId;
        await assertPublishAccount();
        let styleSaveFailed=false;
        if(createdId&&!isDefaultWallPostStyle(snapshot.wallStyle)){
          try{await persistWallPostStyle(createdId,snapshot.userId,snapshot.wallStyle);wallStyles.remember(createdId,snapshot.wallStyle);}
          catch{styleSaveFailed=true;}
        }

        if (
          createdId &&
          extraMedia.length
        ) {
          await assertPublishAccount();
          await attachCommunityPostMedia(
            createdId,
            extraMedia
          );
        }

        if (
          createdId &&
          snapshot.mentions.length
        ) {
          await assertPublishAccount();
          void notifyBuklodCommunityMentions({
            postId: createdId,
            mentionedUserIds: snapshot.mentions.map(
              mention => mention.user_id
            ),
            context: 'post',
          });
        }

        if(publishMountedRef.current){
          await load();
          if(publishMountedRef.current)setScopedPostFeedback(styleSaveFailed?'Posted; optional design was not saved.':'Posted to this Community');
        }
      }
      catch (
        error: any
      ) {
        // After creation was attempted, an RPC timeout can hide a successful
        // commit. Do not delete a post or its media, and do not auto-repost it.
        if (
          !createAttempted &&
          (uploadedPath || extraMedia.length)
        ) {
          await discardIncompleteCommunityPost({
            postId: null,
            scopeId: snapshot.scopeId,
            mediaPaths: [
              ...(uploadedPath ? [uploadedPath] : []),
              ...extraMedia.map(item => item.media_path),
            ],
          }).catch(() => undefined);
        }

        // Old unmounted scope sessions must not restore private drafts or alert a new account.
        if(!publishMountedRef.current)return;
        try { await assertPublishAccount(); } catch { return; }
        if(!publishMountedRef.current)return;
        const saved = postConfirmed || Boolean(createdPostId);
        if (!saved) {
          setBody(current => current.trim() ? current : snapshot.cleanBody);
          setMentions(current => current.length ? current : snapshot.mentions);
          setPhotos(current => current.length ? current : snapshot.photos);
          setWallVideo(current => current ?? snapshot.wallVideo);
          setReel(current => current ?? snapshot.reel);
          setCommunityGif(current => current ?? snapshot.communityGif);
          setCollageLayout(snapshot.collageLayout);
          setDraftWallStyle(current=>isDefaultWallPostStyle(current)?snapshot.wallStyle:current);
          setWallComposerOpen(true);
        }
        setScopedPostFeedback(saved
          ? 'Post saved; a follow-up step needs attention'
          : 'Could not confirm posting — check your draft and feed');

        Alert.alert(
          saved ? 'Post Saved' : createAttempted ? 'Check Posting Status' : 'Could Not Post',
          saved
            ? 'Your post was saved, but a follow-up operation failed. Refresh the feed; do not submit it again.'
            : createAttempted
              ? 'We could not confirm whether the server saved the post. Check the feed before trying again to avoid a duplicate.'
              : (error?.message ?? 'Posting failed.')
        );
      }
      finally {
        postingSubmissionRef.current = false;
        if(publishMountedRef.current){
          setBusy(false);
          setVideoUploadPercent(null);
          setPublishNotice(null);
        }
      }
      })();
    };

  const react =
    async (
      post:
        SocialPost,
      reaction:
        Reaction
    ) => {
      const lockKey=JSON.stringify([reactionContext,post.id]);
      if(!user?.id || postReactBusyRef.current.has(lockKey))return;
      postReactBusyRef.current.add(lockKey);

      /*
       * PATCH_173E_SCOPE_OPTIMISTIC_REACTION
       *
       * Commit visual state before network I/O.
       * No post-RPC feed reload.
       */
      const before =
        post;

      const previous =
        post.my_reaction;

      const next =
        previous ===
          reaction
          ? null
          : reaction;

      const counts = {
        ...(
          post.reaction_counts ??
          {}
        ),
      };

      if (previous) {
        counts[previous] =
          Math.max(
            0,
            Number(
              counts[
                previous
              ] ??
              0
            ) - 1
          );
      }

      if (next) {
        counts[next] =
          Number(
            counts[next] ??
            0
          ) + 1;
      }

      setPosts(
        current =>
          current.map(
            item =>
              item.id ===
              post.id
                ? {
                    ...item,
                    my_reaction:
                      next,
                    reaction_counts:
                      counts,
                  }
                : item
          )
      );
      setFocusedPost(current =>
        current?.id === post.id
          ? { ...current, my_reaction: next, reaction_counts: counts }
          : current
      );

      try {
        const {
          error,
        } =
          await (
            supabase as any
          ).rpc(
            'buklod_scope_social_set_reaction_v1',
            {
              p_scope_id:
                scope.scope_id,
              p_post_id:
                post.id,
              p_reaction:
                reaction,
            }
          );

        if (error) {
          throw error;
        }
      }
      catch (error: any) {
        if(reactionContextRef.current!==reactionContext)return;
        const rollback=(item:SocialPost):SocialPost=>{
          if(item.id!==before.id || (item.my_reaction??null)!==(next??null))return item;
          const counts={...(item.reaction_counts??{})};
          if(next)counts[next]=Math.max(0,Number(counts[next]??0)-1);
          if(previous)counts[previous]=Number(counts[previous]??0)+1;
          return {...item,my_reaction:previous,reaction_counts:counts};
        };
        setPosts(
          current =>
            current.map(rollback)
        );
        setFocusedPost(current =>
          current ? rollback(current) : current
        );

        Alert.alert(
          'Reaction',
          error?.message ??
            'Could not save reaction.'
        );
      }finally{
        postReactBusyRef.current.delete(lockKey);
      }
    };
  const loadComments = useCallback(async (postId: string) => {
    if (commentActivePostRef.current !== postId) return;
    const requestId = ++commentLoadSeqRef.current;
    setCommentLoading(true);
    setCommentLoadError(null);

    try {
      const [commentsResult, reactionsResult] = await Promise.all([
        withBuklodTimeout<ScopedRpcResponse<ScopeComment[]>>(
          (supabase as any).rpc('buklod_scope_social_comments_v1', {
            p_scope_id: scope.scope_id,
            p_post_id: postId,
          }),
          9000,
          'Scoped comments',
        ),
        withBuklodTimeout<ScopedRpcResponse<ScopedCommentReactionRow[]>>(
          (supabase as any).rpc('get_buklod_comment_reactions_v1', {
            p_post_id: postId,
          }),
          7000,
          'Scoped comment reactions',
        ).catch(() => ({ data: [] })),
      ]);
      if (requestId !== commentLoadSeqRef.current) return;
      if (commentsResult.error) throw commentsResult.error;

      const reactionMap = new Map<string, any>();
      for (const row of reactionsResult.data ?? []) {
        reactionMap.set(String(row.comment_id), row);
      }
      const rows = (commentsResult.data ?? []) as ScopeComment[];
      setComments(rows.map(row => {
        const reaction = reactionMap.get(String(row.id));
        return {
          ...row,
          reaction_counts: reaction?.reaction_counts ?? {},
          my_reaction: reaction?.my_reaction ?? null,
        };
      }));
      setCommentLoading(false);

      // Names are a convenience lookup, not a dependency for displaying comments.
      void withBuklodTimeout(
        hydratePersonNamesOnRows(rows, 'user_id', 'commenter_name'),
        4000,
        'Scoped comment names',
      ).then(hydrated => {
        if (requestId !== commentLoadSeqRef.current) return;
        const names = new Map(
          hydrated.map(row => [String(row.id), row.commenter_name]),
        );
        setComments(current => current.map(row => ({
          ...row,
          commenter_name: names.get(String(row.id)) ?? row.commenter_name,
        })));
      }).catch(() => undefined);
    } catch (error: any) {
      if (requestId === commentLoadSeqRef.current) {
        setCommentLoadError(
          error?.message ?? 'Comments could not be loaded. Please retry.',
        );
      }
    } finally {
      if (requestId === commentLoadSeqRef.current) setCommentLoading(false);
    }
  }, [scope.scope_id]);

  const closeComments = () => {
    if (commentActivePostRef.current && user?.id) {
      void forgetActiveCommentGifTarget(
        user.id, commentActivePostRef.current, scope.scope_id,
      ).catch(() => undefined);
    }
    commentLoadSeqRef.current += 1;
    setCommentLoading(false);
    setCommentLoadError(null);
    setCommentOpen(false);
    const adAccount=String(user?.id??'');
    if(!commentSubmitRef.current && adAccount &&
       takePendingCommunityCommentAdBreak(adAccount)){
      void showBuklodAdOpportunity('community_comment_overage');
    }
    // Keep the draft when closing this post, including attachments and reply.
  };

  const openComments = (post: SocialPost) => {
    if (String(post.scope_id) !== String(scope.scope_id)) return;
    commentActivePostRef.current = post.id;
    if (user?.id) void rememberActiveCommentGifTarget(
      user.id, post.id, scope.scope_id,
    ).catch(() => undefined);
    const pending = pendingScopeGif.current;
    const attachGif = pending?.ownerId === user?.id &&
      pending?.scopeId === scope.scope_id;
    if (pending) {
      pendingScopeGif.current = null;
      if (!attachGif) void discardStagedSharedCommentGif(pending.uri);
    }
    if (commentPost?.id !== post.id) {
      setComments([]);
      setCommentText('');
      setCommentMentions([]);
      setCommentMedia(null);
      setCommentMediaPreview(null);
      setReplyTo(null);
    }
    if (attachGif && pending) {
      setCommentMedia({kind:'gif',ref:pending.uri});
      setCommentMediaPreview(pending.uri);
    }
    setScopeGifNotice(null);
    setCommentPost(post);
    setCommentOpen(true);
    void loadComments(post.id);
  };

  // Gboard keyboard GIFs use Android ACTION_SEND. Scoped destinations must
  // consume their own payload, never fall through to the mounted Public Wall.
  useEffect(() => {
    if (activeSharePath !== '/scope' || incomingShare.isResolving || !user?.id) return;
    const raw = incomingShare.sharedPayloads ?? [];
    const resolved = incomingShare.resolvedSharedPayloads ?? [];
    if (!raw.length && !resolved.length) {
      incomingGifSignature.current = '';
      return;
    }
    const normalized = resolved.length ? resolved : raw.map((item: any) => ({
      contentMimeType: item?.mimeType, contentUri: item?.value,
      originalName: item?.value, contentType: item?.shareType,
    }));
    const gifRows = normalized.filter((item: any) =>
      (String(item?.contentMimeType ?? '').split(';')[0].toLowerCase() === 'image/gif' ||
       /\.gif(?:[?#]|$)/i.test(String(item?.originalName ?? ''))) &&
      typeof item?.contentUri === 'string' && !!item.contentUri
    );
    if (!gifRows.length) return; // Non-GIF shares retain their own entrypoint.
    const signature = JSON.stringify(normalized.map((item:any) =>
      [item?.contentUri,item?.contentMimeType,item?.contentSize]));
    if (incomingGifSignature.current === signature) return;
    incomingGifSignature.current = signature;
    let current = true;
    void (async () => {
      if (gifRows.length !== 1 || normalized.length !== 1) {
        incomingShare.clearSharedPayloads();
        if (current) setScopeGifNotice('Select one GIF at a time.');
        return;
      }
      try {
        const uri = await stageSharedCommentGif(gifRows[0].contentUri);
        // Do not clear payload yet: that changes the effect's dependencies and
        // cancels the in-flight restoration before the comment sheet opens.
        if (!current) { void discardStagedSharedCommentGif(uri); return; }
        const previous = pendingScopeGif.current;
        if (previous) void discardStagedSharedCommentGif(previous.uri);
        if (scopedCommentOpenRef.current && commentActivePostRef.current && !commentSubmitRef.current) {
          if (commentMedia?.kind === 'gif' && commentMedia.ref !== uri) {
            void discardStagedSharedCommentGif(commentMedia.ref);
          }
          setCommentMedia({kind:'gif',ref:uri});
          setCommentMediaPreview(uri);
          setScopeGifNotice(null);
          incomingShare.clearSharedPayloads();
          return;
        }
        pendingScopeGif.current = {uri,ownerId:user.id,scopeId:scope.scope_id};
        const target = await getActiveCommentGifContext(user.id);
        if (!current || pendingScopeGif.current?.uri !== uri) return;
        if (!target || target.scopeId !== scope.scope_id) {
          setScopeGifNotice('GIF ready — choose Comments on a post in this community.');
          incomingShare.clearSharedPayloads();
          return;
        }
        const openIfAuthorized = (post:any) => {
          if (!current || !post || String(post.id) !== target.postId ||
              String(post.scope_id) !== scope.scope_id ||
              pendingScopeGif.current?.uri !== uri) return false;
          openComments(post as SocialPost);
          incomingShare.clearSharedPayloads();
          return true;
        };
        const cached = postsRef.current.find(post =>
          String(post.id) === target.postId && post.scope_id === scope.scope_id);
        if (cached && openIfAuthorized(cached)) return;
        try {
          const loaded = await loadBuklodNotificationPost(
            target.postId, user.id, openIfAuthorized,
          );
          if (openIfAuthorized(loaded)) return;
          // Callback may have already opened the exact post.
          if (pendingScopeGif.current?.uri !== uri) return;
        } catch (error) {
          console.warn('Scoped GIF comment could not reopen:', error);
        }
        if (current && pendingScopeGif.current?.uri === uri) {
          setScopeGifNotice('GIF ready — choose Comments on a post in this community.');
          incomingShare.clearSharedPayloads();
        }
      } catch {
        incomingShare.clearSharedPayloads();
        if (current) setScopeGifNotice('GIF unavailable. Please choose it again.');
      }
    })();
    return () => { current = false; };
  }, [
    activeSharePath, incomingShare.isResolving,
    incomingShare.sharedPayloads, incomingShare.resolvedSharedPayloads,
    user?.id, scope.scope_id,
  ]);

  // Scoped notifications land in this feed instead of a separate detail
  // screen. Only the requested scope's access-controlled post can be pinned.
  useEffect(() => {
    if (!focusId || !user?.id) {
      setFocusedPost(null);
      setFocusLoading(false);
      setFocusUnavailable(false);
      return;
    }
    let current = true;
    setMode('wall');
    setFocusedPost(null);
    setFocusLoading(true);
    setFocusUnavailable(false);
    let openedComments = false;
    void loadBuklodNotificationPost(focusId, user.id, post => {
        if (!current || String(post.scope_id) !== String(scope.scope_id)) return;
        setFocusedPost(post as SocialPost);
        setFocusLoading(false);
        if (focusComments) {
          openedComments = true;
          openComments(post as SocialPost);
        }
      })
      .then(post => {
        if (!current) return;
        const sameScope = post && String(post.scope_id) === String(scope.scope_id);
        if (!sameScope) {
          setFocusUnavailable(true);
          return;
        }
        setFocusedPost(post as SocialPost);
        if (focusComments && !openedComments) openComments(post as SocialPost);
      })
      .catch(error => {
        if (!current) return;
        console.warn('Scoped notification post:', error);
        setFocusUnavailable(true);
      })
      .finally(() => {
        if (current) setFocusLoading(false);
      });
    return () => { current = false; };
  }, [focusId, focusComments, scope.scope_id, user?.id]);

  useEffect(() => {
    if (!focusedPost || focusedPost.id !== focusId || mode !== 'wall') return;
    const timer = setTimeout(() => {
      try {
        feedRef.current?.scrollToIndex({
          index: 0, animated: true, viewPosition: 0,
        });
      } catch {
        feedRef.current?.scrollToOffset({ offset: 0, animated: true });
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [focusedPost?.id, focusId, mode]);

  useEffect(
  () => {
    if (
      !commentOpen ||
      !commentPost?.id
    ) {
      return;
    }

    const postId =
      commentPost.id;

    return acquireSharedRealtimeSubscription(
      `exclusive-scope-comments:${postId}`,
      () => {
        void loadComments(postId);
      },
      emit => {
        const channel = supabase
          .channel(`exclusive-scope-comments:${postId}`)
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'comments',
              filter: `post_id=eq.${postId}`,
            },
            () => emit(undefined)
          )
          .subscribe();

        return () => {
          void supabase.removeChannel(channel);
        };
      }
    );
  },
  [commentOpen, commentPost?.id, loadComments]
);

  const addComment = async () => {
    const postId = commentPost?.id;
    const originalText = commentText;
    const originalMentions = commentMentions;
    const originalMedia = commentMedia;
    const originalMediaPreview = commentMediaPreview;
    const originalReply = replyTo;
    if (
      !postId ||
      !buklodCommentHasSendableContent(originalText, originalMedia) ||
      commentSubmitRef.current
    ) return;

    commentSubmitRef.current = true;
    setCommentBusy(true);
    const mentionIds = mentionsStillInText(
      originalText,
      commentMentions,
    ).map(mention => mention.user_id);

    try {
      let finalBody = originalText.trim();
      if (originalReply) {
        const replyName = String(resolvePersonDisplayName(
          originalReply.commenter_name,
          originalReply.user_id,
        ));
        const mention = `@${replyName}`;
        if (!finalBody.toLowerCase().startsWith(mention.toLowerCase())) {
          finalBody = `${mention} ${finalBody}`.trim();
        }
        if (
          originalReply.user_id &&
          !mentionIds.includes(String(originalReply.user_id))
        ) mentionIds.push(String(originalReply.user_id));
      }

      let mediaForBody = originalMedia;
      if (
        originalMedia?.kind === 'image' &&
        originalMedia.ref &&
        !/^https?:\/\//i.test(originalMedia.ref)
      ) {
        if (!user?.id) throw new Error('Please sign in to add a photo.');
        // Exact-scope storage paths are protected by membership-based RLS.
        const path = `scope/${scope.scope_id}/${user.id}/comment-photo-${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`;
        await uploadCommunityPhotoFile({
          path,
          uri: originalMedia.ref,
        });
        mediaForBody = { kind: 'image', ref: path };
      }
      if (originalMedia?.kind === 'gif' && isLocalMediaUri(originalMedia.ref)) {
        if (!user?.id) throw new Error('Please sign in to add a GIF.');
        // Scope/media RLS uses the authorized scope and owner path.
        const path = `scope/${scope.scope_id}/${user.id}/comment-gif-${Date.now()}-${Math.random().toString(36).slice(2)}.gif`;
        await uploadCommunityGifFile({ path, uri: originalMedia.ref });
        mediaForBody = { kind: 'gif', ref: path };
      }

      if (originalMedia?.kind === 'video') {
         if (!user?.id) throw new Error('Please sign in to post a short video.');
         if (isLocalMediaUri(originalMedia.ref)) {
           mediaForBody = await uploadBuklodCommentVideo(
             originalMedia,
             `scope/${scope.scope_id}/${user.id}/comment-video-${Date.now()}-${Math.random().toString(36).slice(2)}`,
           );
         }
       }
       finalBody = encodeBuklodCommentMediaBody(mediaForBody, finalBody);
      const { error } = await withBuklodTimeout<ScopedRpcResponse<string>>(
        (supabase as any).rpc('buklod_scope_social_add_comment_v1', {
          p_scope_id: scope.scope_id,
          p_post_id: postId,
          p_body: finalBody,
          p_parent_id: originalReply
            ? (originalReply.parent_id ?? originalReply.id)
            : null,
        }),
        12000,
        'Post scoped comment',
      );
      if (error) throw error;
      if (originalMedia?.kind === 'gif') {
        void discardStagedSharedCommentGif(originalMedia.ref);
      }
      if(user?.id){
        const adCount=recordConfirmedCommunityComment(String(user.id));
        if(adCount.shouldWarm)warmBuklodAdOpportunity('community_comment_overage');
      }

      // A late response must never clear a draft on another post.
      if (commentActivePostRef.current === postId) {
        setCommentText(current => current === originalText ? '' : current);
        setCommentMentions(current =>
          current === originalMentions ? [] : current,
        );
        setCommentMedia(current => current === originalMedia ? null : current);
        setCommentMediaPreview(current =>
          current === originalMediaPreview ? null : current,
        );
        setReplyTo(current =>
          current?.id === originalReply?.id ? null : current,
        );
      }
      setPosts(current => current.map(post =>
        post.id === postId
          ? { ...post, comment_count: Number(post.comment_count ?? 0) + 1 }
          : post,
      ));
      // Refresh only this post's visible preview after a confirmed comment.
      void fetchBuklodPostCommentPreviews([postId], [postId])
        .then(previews => {
          if (!previews[postId]) return;
          setPosts(current => current.map(post =>
            post.id === postId && post.scope_id === scope.scope_id
              ? { ...post, comment_preview: previews[postId] }
              : post
          ));
        })
        .catch(error => console.warn('Scoped new comment preview:', error?.message ?? error));
      setCommentPost(current => current?.id === postId
        ? { ...current, comment_count: Number(current.comment_count ?? 0) + 1 }
        : current,
      );

      void notifyBuklodCommunityMentions({
        postId: String(postId),
        mentionedUserIds: mentionIds,
        context: 'comment',
      });
      // Refresh only this thread. Reloading the entire wall after every comment
      // creates unnecessary requests and lag for all users.
      if (commentActivePostRef.current === postId) void loadComments(postId);
    } catch (error: any) {
      Alert.alert(
        'Comment not confirmed',
        error?.message ??
          'Please check the comments before sending again.',
      );
    } finally {
      commentSubmitRef.current = false;
      setCommentBusy(false);
    }
  };

  const openOwnPostActions =
    (
      post:
        SocialPost
    ) => {
      if (
        !post.is_owner &&
        !post.can_manage
      ) {
        return;
      }

      Alert.alert(
        'Your post',
        undefined,
        [
          {
            text:
              post.author_only
                ? 'Show to everyone'
                : 'Ako lang (only me)',
            onPress:
              () => {
                void (
                  async () => {
                    try {
                      await setCommunityPostAuthorOnly(
                        post.id,
                        !post.author_only
                      );

                      setPosts(
                        current =>
                          current.map(
                            item =>
                              item.id ===
                              post.id
                                ? {
                                    ...item,
                                    author_only:
                                      !post.author_only,
                                  }
                                : item
                          )
                      );
                    } catch (
                      error: any
                    ) {
                      Alert.alert(
                        'Post',
                        error?.message ||
                          'Could not update visibility.'
                      );
                    }
                  }
                )();
              },
          },
          {
            text:
              'Delete',
            style:
              'destructive',
            onPress:
              () => {
                void (
                  async () => {
                    try {
                      const {
                        error,
                      } =
                        await (
                          supabase as any
                        ).rpc(
                          'buklod_scope_social_delete_post_v1',
                          {
                            p_scope_id:
                              scope.scope_id,
                            p_post_id:
                              post.id,
                          }
                        );

                      if (
                        error
                      ) {
                        throw error;
                      }

                      await load();
                    } catch (
                      error: any
                    ) {
                      Alert.alert(
                        'Delete Post',
                        error?.message ||
                          'Could not delete this post.'
                      );
                    }
                  }
                )();
              },
          },
          {
            text:
              'Cancel',
            style:
              'cancel',
          },
        ]
      );
    };

  const openPostMenu =
    (
      post:
        SocialPost
    ) => {
      if (
        post.is_owner ||
        post.can_manage
      ) {
        openOwnPostActions(post);
        return;
      }

      Alert.alert(
        'Report this post?',
        'Choose a reason on the next screen. Moderators will review it.',
        [
          {
            text: 'Report',
            style: 'destructive',
            onPress: () => {
              openReport('post', post.id);
            },
          },
          {
            text: 'Cancel',
            style: 'cancel',
          },
        ]
      );
    };

  const deletePost = openPostMenu;

  const renderPostOverflow = (
    item: SocialPost
  ) => {
    const canManage =
      item.is_owner ||
      item.can_manage;

    return (
      <BuklodContentOverflowMenu
        title={
          item.is_owner
            ? 'Your post'
            : canManage ? 'Manage post' : 'Post'
        }
        body={repairMojibakeText(item.body)}
        authorOnly={!!item.author_only}
        iconColor={colors.muted}
        iconSize={18}
        style={styles.deleteButton}
        allowPhotoEdit={
          item.is_owner &&
          !isScopedReelPost(item) &&
          !communityPostIsVideo(item)
        }
        maxChars={12000}
        maxPhotos={COMMUNITY_MAX_PHOTOS}
        photos={communityPostEditPhotos(item)}
        onEdit={
          item.is_owner
            ? async (nextBody, nextPhotos) => {
       checkWallPhotoCapacity(photoCapacity, nextPhotos);
                const saved =
                  await saveCommunityPostEdit({
                    postId: item.id,
                    userId: String(user?.id ?? ''),
                    body: nextBody,
                    photos: nextPhotos,
                  });
                setPosts(current =>
                  current.map(post =>
                    post.id === item.id
                      ? {
                          ...post,
                          ...saved,
                        }
                      : post
                  )
                );
              }
            : undefined
        }
        onDelete={
          canManage
            ? async () => {
                const { error } =
                  await (supabase as any).rpc(
                    'buklod_scope_social_delete_post_v1',
                    {
                      p_scope_id:
                        scope.scope_id,
                      p_post_id: item.id,
                    }
                  );

                if (error) {
                  throw error;
                }

                // The backend has confirmed deletion. Avoid a full feed
                // reload here: it can fail after success or jump scroll.
                setPosts(current =>
                  current.filter(post => post.id !== item.id)
                );
              }
            : undefined
        }
        onToggleAuthorOnly={
          item.is_owner
            ? async () => {
                await setCommunityPostAuthorOnly(
                  item.id,
                  !item.author_only
                );
                setPosts(current =>
                  current.map(post =>
                    post.id === item.id
                      ? {
                          ...post,
                          author_only:
                            !item.author_only,
                        }
                      : post
                  )
                );
              }
            : undefined
        }
        onReport={
          canManage
            ? undefined
            : () => {
                openReport('post', item.id);
              }
        }
      />
    );
  };

  const removeScopedComment =
    async (
      comment:
        ScopeComment
    ) => {
      const {
        error,
      } =
        await (
          supabase as any
        ).rpc(
          'buklod_scope_social_delete_comment_v1',
          {
            p_scope_id:
              scope.scope_id,
            p_comment_id:
              comment.id,
          }
        );

      if (
        error
      ) {
        throw error;
      }

      if (
        commentPost?.id
      ) {
        await Promise.all(
          [
            loadComments(
              commentPost.id
            ),
            load(),
          ]
        );
      }
    };

  const reactToComment =
    async (
      target:
        ScopeComment,
      reaction:
        Reaction
    ) => {
      const targetId=String(target.id);
      const targetPostId=commentActivePostRef.current;
      const lockKey=JSON.stringify([reactionContext,targetId]);
      if(!user?.id || !targetPostId || commentReactBusyRef.current.has(lockKey))return;
      commentReactBusyRef.current.add(lockKey);

      const previous =
        (
          target.my_reaction ??
          null
        ) as Reaction | null;

      const nextReaction =
        previous ===
          reaction
          ? null
          : reaction;

      setComments(
        current =>
          current.map(
            item => {
              if (
                String(
                  item.id
                ) !==
                targetId
              ) {
                return item;
              }

              const counts = {
                ...(
                  item.reaction_counts ??
                  {}
                ),
              };

              if (
                previous
              ) {
                counts[previous] =
                  Math.max(
                    0,
                    Number(
                      counts[
                        previous
                      ] ??
                      0
                    ) - 1
                  );
              }

              if (
                nextReaction
              ) {
                counts[
                  nextReaction
                ] =
                  Number(
                    counts[
                      nextReaction
                    ] ??
                    0
                  ) + 1;
              }

              return {
                ...item,
                my_reaction:
                  nextReaction,
                reaction_counts:
                  counts,
              };
            }
          )
      );

      try{
      const {error}=await (
          supabase as any
        ).rpc(
          'set_buklod_comment_reaction_v1',
          {
            p_comment_id:
              targetId,
            p_reaction:
              reaction,
          }
        );

      if(error)throw error;
      }catch(error:any){
        if(reactionContextRef.current!==reactionContext || commentActivePostRef.current!==targetPostId)return;
        setComments(current=>current.map(item=>{
          if(String(item.id)!==targetId || (item.my_reaction??null)!==nextReaction)return item;
          const counts={...(item.reaction_counts??{})};
          if(nextReaction)counts[nextReaction]=Math.max(0,Number(counts[nextReaction]??0)-1);
          if(previous)counts[previous]=Number(counts[previous]??0)+1;
          return {...item,my_reaction:previous,reaction_counts:counts};
        }));
        Alert.alert('Reaction',String(error?.message??'Could not save reaction.'));
      }finally{
        commentReactBusyRef.current.delete(lockKey);
      }
    };

  const updateScopedComment =
    async (
      commentId:
        string,
      body:
        string
    ) => {
      const {
        error,
      } =
        await (
          supabase as any
        ).rpc(
          'buklod_scope_social_update_comment_v1',
          {
            p_scope_id:
              scope.scope_id,
            p_comment_id:
              commentId,
            p_body:
              body,
          }
        );

      if (
        error
      ) {
        throw error;
      }

      if (
        commentPost?.id
      ) {
        await loadComments(
          commentPost.id
        );
      }
    };

  const renderPost =
    ({
      item,
    }: {
      item:
        SocialPost;
    }) => {
      const total =
        reactionTotal(
          item
        );

      const selected =
        RX.find(
          rx =>
            rx.key ===
            item.my_reaction
        );

      const videoMedia = scopedCommunityVideoMedia(item);
      const isVideo = Boolean(videoMedia) ||
        // Older scope uploads use this exact generated caption while the
        // sidecar RPC is pending; show a retry tile instead of blank space.
        (!item.media_path && !item.media_items?.length &&
          String(item.body ?? '').trim() === 'Shared a video.');

            /*
       * PATCH_173F_R2_REEL_CARD
       *
       * Reels get a dedicated card instead of the generic
       * Wall post/video card. Wall posts continue below unchanged.
       */
      if (
        mode === 'reels' &&
        isVideo
      ) {
        return (
          <View
            style={
              styles.publicReelCard
            }
          >
            <View
              style={
                styles.publicReelHeader
              }
            >
              <BuklodTappableAvatar
                userId={item.user_id}
                name={resolvePersonDisplayName(
                  item.author_name,
                  item.user_id,
                )}
                size={39}
              />

              <View
                style={{
                  flex: 1,
                }}
              >
                <Text
                  style={
                    styles.publicReelAuthor
                  }
                  numberOfLines={1}
                >
                  {resolvePersonDisplayName(
                    item.author_name,
                    item.user_id,
                  )}
                </Text>

                
                <ProfileAvatarNoteChip userId={item.user_id} />
<Text
                  style={
                    styles.publicReelMeta
                  }
                  numberOfLines={1}
                >
                  {scope.name}
                  {'  '}·{'  '}
                  {formatTime(
                    item.created_at
                  )}
                </Text>
              </View>

              {!!item
                .media_duration_seconds && (
                <View
                  style={
                    styles.publicReelDuration
                  }
                >
                  <MaterialCommunityIcons
                    name="movie-play-outline"
                    size={13}
                    color={
                      '#0A63D8'
                    }
                  />

                  <Text
                    style={
                      styles.publicReelDurationText
                    }
                  >
                    {Math.round(
                      Number(
                        item
                          .media_duration_seconds
                      )
                    )}s
                  </Text>
                </View>
              )}

              {renderPostOverflow(item)}
            </View>

            {!!item.media_url ? (
              <View
                ref={(node: View | null) => registerVideoFrame(String(item.id), node)}
                collapsable={false}
                onLayout={onVideoFrameLayout}
              >
                <ScopePublicReelVideo
                  uri={item.media_url}
                  active={visibleVideoPostId === String(item.id)}
                />
              </View>
            ) : (
              <View
                style={
                  styles.publicReelUnavailable
                }
              >
                <MaterialCommunityIcons
                  name="movie-open-outline"
                  size={28}
                  color={
                    colors.muted
                  }
                />

                <Text
                  style={
                    styles.publicReelUnavailableText
                  }
                >
                  Reel video is unavailable.
                </Text>
              </View>
            )}

            {!!item.body &&
              item.body !==
                'Shared a Reel.' && (
                <Text
                  style={
                    styles.publicReelCaption
                  }
                >
                  {item.body}
                </Text>
              )}

            <View
              style={
                styles.publicReelStats
              }
            >
              <View
                style={
                  styles.publicReelStat
                }
              >
                <MaterialCommunityIcons
                  name="heart-outline"
                  size={16}
                  color={
                    '#0A63D8'
                  }
                />

                <Text
                  style={
                    styles.publicReelStatText
                  }
                >
                  {total}{' '}
                  {total === 1
                    ? 'reaction'
                    : 'reactions'}
                </Text>
              </View>

              <BuklodPressable
                nested
                compact
                onPress={() =>
                  void openComments(
                    item
                  )
                }
                style={
                  styles.publicReelStat
                }
              >
                <MaterialCommunityIcons
                  name="comment-outline"
                  size={16}
                  color={
                    '#0A63D8'
                  }
                />

                <Text
                  style={
                    styles.publicReelStatText
                  }
                >
                  {Number(
                    item.comment_count ??
                      0
                  )}{' '}
                  {Number(
                    item.comment_count ??
                      0
                  ) === 1
                    ? 'comment'
                    : 'comments'}
                </Text>
              </BuklodPressable>
            </View>

            <BuklodCommunityPostEngagement
              reactionOptions={
                BUKLOD_SCOPE_COMMUNITY_REACTIONS
              }
              reactionCounts={
                item.reaction_counts
              }
              myReaction={
                item.my_reaction
              }
              commentCount={
                item.comment_count
              }
              commentPreview={
                item.comment_preview
                  ? {
                      comment_id:
                        item.comment_preview.comment_id,
                      user_id:
                        item.comment_preview.user_id,
                      author_name:
                        item.comment_preview.author_name,
                      body:
                        item.comment_preview.body,
                      created_at:
                        item.comment_preview.created_at,
                    }
                  : null
              }
              onReactionSummaryPress={key =>
                openReactionDetails(
                  item,
                  key
                )
              }
              onReact={key =>
                react(
                  item,
                  key as Reaction
                )
              }
              onOpenComments={() =>
                void openComments(item)
              }
              onReport={
                user?.id &&
                item.user_id !== user.id
                  ? () =>
                      openReport(
                        'post',
                        item.id
                      )
                  : undefined
              }
            />

            {!!selected && (
              <Text
                style={
                  styles.publicReelMyReaction
                }
              >
                Your reaction:{' '}
                {selected.emoji}{' '}
                {selected.label}
              </Text>
            )}

            <View
              style={
                styles.publicReelBottomActions
              }
            >
              <BuklodPressable
                nested
                compact
                onPress={() =>
                  void openComments(
                    item
                  )
                }
                style={
                  styles.publicReelCommentButton
                }
              >
                <MaterialCommunityIcons
                  name="comment-outline"
                  size={18}
                  color={
                    '#0A63D8'
                  }
                />

                <Text
                  style={
                    styles.publicReelCommentText
                  }
                >
                  Comment / Reply
                </Text>
              </BuklodPressable>

              <BuklodPostInternalShare
                postId={
                  item.id
                }
                compact
              />
            </View>
          </View>
        );
      }

return (
        <BuklodCommunityWallPostCard
          containerStyle={focusId === item.id ? { borderColor: colors.green, borderWidth: 2 } : undefined}
        >
          <View
            style={
              styles.postHeader
            }
          >
            <BuklodTappableAvatar
              userId={item.user_id}
              name={resolvePersonDisplayName(
                item.author_name,
                item.user_id,
              )}
              size={39}
            />

            <View
              style={
                styles.postIdentity
              }
            >
              <Text
                style={[styles.author, { color: theme.textPrimary }]}
                numberOfLines={
                  1
                }
              >
                {resolvePersonDisplayName(
                  item.author_name,
                  item.user_id,
                )}
              </Text>

              
              <ProfileAvatarNoteChip userId={item.user_id} />
<Text
                style={[styles.meta, { color: theme.textMuted }]}
              >
                {formatTime(
                  item.created_at
                )}
                {item.author_only
                  ? '  ·  Ako lang'
                  : ''}
                {'  '}·{'  '}
                🔒 {scope.name}
              </Text>
            </View>

            {renderPostOverflow(item)}
          </View>

          {!!item.body && (
            <BuklodExpandableWallCaption
              key={String(item.id)}
              designId={wallStyles.styles[String(item.id)]?.designId}
              fontId={wallStyles.styles[String(item.id)]?.fontId}
              bonusKey={wallStyles.styles[String(item.id)]?.bonusKey}
              alignment={wallStyles.styles[String(item.id)]?.alignment}
              animationActive={styleScreenFocused&&!wallComposerOpen&&!commentOpen&&mode==='wall'&&styleVisibleIds.find(id=>wallStyles.styles[id]?.animated)===String(item.id)}
              text={repairMojibakeText(item.body)}
              style={[styles.body, { color: theme.textPrimary }]}
              hasMedia={Boolean(
                item.media_path ||
                item.media_url ||
                (Array.isArray(item.media_items) && item.media_items.length > 0)
              )}
            />
          )}

          {communityPhotoCollageItems(
              item.media_items,
              {
                media_path: item.media_path,
                media_url: item.media_url,
                media_mime_type: item.media_mime_type,
              }
            ).length > 0 && (
              <View style={styles.postPhotos}>
              <BuklodCommunityPhotoCollage
                showLayoutPicker
                stableFeedFrame
                items={communityPhotoCollageItems(
                  item.media_items,
                  {
                    media_path: item.media_path,
                    media_url: item.media_url,
                    media_mime_type: item.media_mime_type,
                  }
                )}
                preserveSinglePhotoAspectRatio
                onPressPhoto={(index, photos) =>
                  setPhotoViewer({
                    uris: photos.map(photo =>
                      String(photo.media_url ?? '')
                    ),
                    paths: photos.map(photo =>
                      String(photo.media_path ?? '')
                    ),
                    index,
                  })
                }
              />
              </View>
            )}

          {!!videoMedia?.media_url &&
            isVideo && (
              <>
                <View
                  ref={(node: View | null)=>registerVideoFrame(String(item.id),node)}
                  collapsable={false}
                  onLayout={onVideoFrameLayout}
                  style={
                    styles.videoWrap
                  }
                >
                  <CommunityVideo
                    uri={
                      videoMedia.media_url
                    }
                    playbackKey={String(item.id)}
                    posterUri={videoMedia.preview_url ?? null}
                    onPosterGenerated={thumbnail => {
                      const videoMedia = item.media_items?.find((media:any) =>
                        String(media.media_mime_type ?? '').toLowerCase().startsWith('video/')
                      );
                      if (!user?.id || String(item.user_id ?? '') !== String(user.id) || !videoMedia?.media_path) return;
                      return persistCommunityVideoPoster({
                        postId:String(item.id),
                        mediaPosition:Number(videoMedia.media_position ?? 0),
                        mediaPath:String(videoMedia.media_path),
                        viewerUserId:String(user.id),
                        thumbnail,
                      });
                    }}
                    height={
                      470
                    }
                    fitFrame
                    autoPlay
                    active={
                      visibleVideoPostId ===
                      String(item.id)
                    }
                    retainPaused={visibleVideoPostId===null && retainedVideoPostId===String(item.id)}
                    preload={
                      preloadVideoPostId ===
                      String(item.id)
                    }
                    onPlaybackError={() => {
                      void recoverScopedWallVideo(item);
                    }}
                  />

                  <View
                    style={
                      styles.reelBadge
                    }
                  >
                    <MaterialCommunityIcons
                      name="movie-play-outline"
                      size={14}
                      color={
                        colors.white
                      }
                    />

                    <Text
                      style={
                        styles.reelBadgeText
                      }
                    >
                      {isScopedReelPost(
                        item
                      )
                        ? 'REEL'
                        : 'VIDEO'}
                      {item.media_duration_seconds
                        ? ` · ${Math.round(
                            Number(
                              item.media_duration_seconds
                            )
                          )}s`
                        : ''}
                    </Text>
                  </View>
                </View>
                {mode === 'wall' ? (
                  <BuklodVideoCompanionAd
                    contentId={String(item.id)}
                    expectedDurationSeconds={item.media_duration_seconds}
                  />
                ) : null}
              </>
            )}

          {isVideo && !videoMedia?.media_url && (
            <BuklodPressable
              nested
              onPress={() => void recoverScopedWallVideo(item, true)}
              accessibilityRole="button"
              accessibilityLabel="Retry loading Community video"
              style={[
                styles.videoWrap,
                { minHeight: 176, justifyContent: 'center', alignItems: 'center', backgroundColor: '#13231D' },
              ]}
            >
              <MaterialCommunityIcons name="video-off-outline" size={28} color={theme.textMuted} />
              <Text style={{ color: theme.textMuted, marginTop: 8 }}>
                Video unavailable. Tap to retry.
              </Text>
            </BuklodPressable>
          )}

          <View
            style={[styles.summaryRow, { borderBottomColor: theme.border }]}
          >
            <Text
              style={[styles.summaryText, { color: theme.textMuted }]}
            >
              {total
                ? `${total} reaction${
                    total === 1
                      ? ''
                      : 's'
                  }`
                : 'Be first to react'}
            </Text>

            <BuklodPressable
              nested
              compact
              onPress={() =>
                void openComments(
                  item
                )
              }
            >
              <Text
                style={[styles.summaryText, { color: theme.textMuted }]}
              >
                {Number(
                  item.comment_count ??
                    0
                )}{' '}
                comment
                {Number(
                  item.comment_count ??
                    0
                ) === 1
                  ? ''
                  : 's'}
              </Text>
            </BuklodPressable>
          </View>

          <BuklodCommunityPostEngagement
            reactionOptions={
              BUKLOD_SCOPE_COMMUNITY_REACTIONS
            }
            reactionCounts={
              item.reaction_counts
            }
            myReaction={
              item.my_reaction
            }
            commentCount={
              item.comment_count
            }
            commentPreview={
              item.comment_preview
                ? {
                    comment_id:
                      item.comment_preview.comment_id,
                    user_id:
                      item.comment_preview.user_id,
                    author_name:
                      item.comment_preview.author_name,
                    body:
                      item.comment_preview.body,
                    created_at:
                      item.comment_preview.created_at,
                  }
                : null
            }
            onReactionSummaryPress={key =>
              openReactionDetails(
                item,
                key
              )
            }
            onReact={key =>
              react(
                item,
                key as Reaction
              )
            }
            onOpenComments={() =>
              void openComments(item)
            }
            showCommentAction
            socialActions
            rightAction={<BuklodPostInternalShare postId={item.id} compact social />}
            onReport={
              user?.id &&
              item.user_id !== user.id
                ? () =>
                    openReport(
                      'post',
                      item.id
                    )
                : undefined
            }
          />

        </BuklodCommunityWallPostCard>
      );
    };

  const Header =
    (
      <View>
        {!!focusId && (focusLoading || focusUnavailable) && (
          <Text style={{
            color: focusUnavailable ? '#9A3F22' : colors.greenDark,
            fontWeight: '700', marginBottom: 10,
          }}>
            {focusUnavailable
              ? 'This post is unavailable, deleted, or outside this community.'
              : 'Opening the selected post in this Wall…'}
          </Text>
        )}
        {mode === 'wall' ? (
          <BuklodFirstViewAd
            placement={
              scope.scope_type === 'CLUSTER'
                ? 'cluster'
                : scope.scope_type === 'ORGANIZATION'
                  ? 'org'
                  : 'content'
            }
            placementId={
              scope.scope_type === 'CLUSTER'
                ? 'cluster_wall_entry'
                : scope.scope_type === 'ORGANIZATION'
                  ? 'org_wall_entry'
                  : 'scope_wall_entry'
            }
          />
        ) : null}

        {isGenesisPreviewBuild() && mode === 'wall' && scope.show_faith_content ? (
          <BuklodSeason2ProverbsDailyVerse enabled />
        ) : null}

        {/* PATCH_172F_HIDE_ORG_EXCLUSIVE_CARD */}
        {scope.scope_type !== 'ORGANIZATION' && (
          <View
                    style={[styles.scopeNotice, scope.scope_type === 'CLUSTER' && { display: 'none' }]}
                  >
                    <MaterialCommunityIcons
                      name="lock-outline"
                      size={19}
                      color={
                        '#0A63D8'
                      }
                    />
          
                    <View
                      style={
                        styles.scopeNoticeCopy
                      }
                    >
                      <Text
                        style={
                          styles.scopeNoticeTitle
                        }
                      >
                        Exclusive{' '}
                        {scopeLabel(
                          scope
                        )}{' '}
                        Community
                      </Text>
          
                      <Text
                        style={
                          styles.scopeNoticeText
                        }
                      >
                        Posts, photos, reactions,
                        comments and replies stay
                        inside this exact community.
                        Nothing here is mixed with
                        Public or another scope.
                      </Text>
                    </View>
                  </View>
        )}
<View
          style={
            styles.modeRow
          }
        >

        </View>

        <View
          style={
            styles.composerCard
          }
        >
          {mode === 'wall' && !wallComposerOpen && !body.trim() && !photos.length && !wallVideo && !communityGif ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Write a post to this community"
                onPress={() => {
                  focusScopedComposerRef.current = true;
                  setWallComposerOpen(true);
                }}
                style={({ pressed }) => ({
                  flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row',
                  alignItems: 'center', gap: 9, paddingHorizontal: 11,
                  borderRadius: 24, borderWidth: 1, borderColor: colors.line,
                  backgroundColor: colors.white, opacity: pressed ? 0.78 : 1,
                })}
              >
                <MaterialCommunityIcons name="account-circle-outline" size={25} color={colors.greenDark} />
                <Text numberOfLines={1} style={{ flex: 1, color: colors.muted, fontSize: 16 }}>
                  Share something with this community...
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add one photo to scoped community post"
                disabled={busy || wallVideoBusy}
                onPress={() => {
                  setWallComposerOpen(true);
                  void chooseGallery();
                }}
                style={({ pressed }) => ({
                  width: 42, height: 42, borderRadius: 13,
                  alignItems: 'center', justifyContent: 'center',
                  backgroundColor: colors.background, opacity: pressed ? 0.72 : 1,
                })}
              >
                <MaterialCommunityIcons name="image-multiple-outline" size={22} color={colors.greenDark} />
              </Pressable>
            </View>
          ) : (
            <>
          <View
            style={
              styles.audienceLine
            }
          >
            <MaterialCommunityIcons
              name="lock"
              size={14}
              color={
                '#0A63D8'
              }
            />

            <Text
              style={
                styles.audienceText
              }
              numberOfLines={
                1
              }
            >
              Visible to {exactAudience}
            </Text>
          </View>

          <BuklodMentionField
            focusRef={scopedComposerInputRef}
            value={body}
            onChangeText={setBody}
            mentions={mentions}
            onMentionsChange={setMentions}
            audience={
              scope.scope_type === 'LOCAL' ||
              scope.scope_type === 'CHURCH'
                ? 'local'
                : 'public'
            }
            groupId={null}
            excludeUserId={user?.id}
            placeholder={
              mode === 'reels'
                ? 'Add a Reel caption...'
                : 'Share something with this community...'
            }
            placeholderTextColor={colors.muted}
            maxLength={5000}
            style={[styles.composer, largeScopedText && { fontSize:25, lineHeight:33, fontWeight:'800', minHeight:96 }]}
          />
          {wallStyles.enabled&&mode==='wall'&&!photos.length&&!wallVideo&&!communityGif&&body.trim()?<WallPostStyleEditor rankName={wallStyles.rankName} value={draftWallStyle} onChange={setDraftWallStyle} previewText={body} redeemedBonusKeys={wallStyles.redeemedBonusKeys} disabled={busy}/>:null}
          {!!body.trim() && (
            <Text style={{marginTop:3,fontSize:12,color:colors.muted}}>
              {largeScopedText ? 'Large text · big letters after publishing' : 'Regular caption'}
            </Text>
          )}

          {photos.length > 0 && (
            <View style={styles.composerPhotos}>
              {photos.length > 1 && (
                <View style={{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:7,marginBottom:8}}>
                  <Text style={{fontSize:11,fontWeight:'800',color:colors.muted}}>Collage layout</Text>
                  {(['grid','highlight','swipe'] as const).map(choice=>(
                    <Pressable key={choice} accessibilityRole="button"
                      accessibilityLabel={`Choose ${choice} collage`}
                      onPress={()=>setCollageLayout(choice)}
                      style={{minHeight:34,borderRadius:16,paddingHorizontal:12,borderWidth:1,justifyContent:'center',
                        borderColor:collageLayout===choice?colors.green:colors.line,
                        backgroundColor:collageLayout===choice?colors.greenSoft:colors.white}}>
                      <Text style={{fontSize:11,fontWeight:'800',
                        color:collageLayout===choice?colors.greenDark:colors.muted,
                        textTransform:'capitalize'}}>{choice}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
              <BuklodCommunityPhotoCollage
                items={photos.map(item => ({
                  media_url: item.uri,
                }))}
                height={220}
                layoutMode={collageLayout}
                showLayoutPicker={false}
                onPressPhoto={(index, items) =>
                  setPhotoViewer({
                    uris: items.map(photo =>
                      String(photo.media_url ?? '')
                    ),
                    index,
                  })
                }
                onLongPressPhoto={index =>
                  setPhotos(current =>
                    current.filter((_, itemIndex) => itemIndex !== index)
                  )
                }
              />
            </View>
          )}

          {mode === 'wall' && communityGif && (
            <BuklodCommunityGifPreview
              file={communityGif}
              onRemove={() => setCommunityGif(null)}
            />
          )}

          {mode === 'reels' && (
            <View
              style={{
                minHeight: 44,
                marginBottom: 8,
                paddingHorizontal: 11,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderRadius: 13,
                borderWidth: 1,
                borderColor: colors.line,
                backgroundColor: colors.background,
              }}
            >
              <View
                style={{
                  flex: 1,
                  paddingRight: 10,
                }}
              >
                <Text
                  style={{
                    fontSize: 10,
                    fontWeight: '900',
                    color: '#0A63D8',
                  }}
                >
                  AUTO PLAY PREVIEW
                </Text>

                <Text
                  style={{
                    marginTop: 1,
                    fontSize: 8,
                    color: colors.muted,
                  }}
                >
                  Play selected Reel automatically before publishing.
                </Text>
              </View>

              <Pressable
                onPress={() =>
                  setAutoPlayPreview(
                    current =>
                      !current
                  )
                }
                accessibilityRole="button"
                accessibilityLabel="Toggle auto play Reel preview"
                style={{
                  minWidth: 58,
                  minHeight: 30,
                  paddingHorizontal: 10,
                  borderRadius: 99,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor:
                    autoPlayPreview
                      ? '#0A63D8'
                      : colors.line,
                }}
              >
                <Text
                  style={{
                    fontSize: 9,
                    fontWeight: '900',
                    color:
                      autoPlayPreview
                        ? colors.white
                        : colors.muted,
                  }}
                >
                  {autoPlayPreview
                    ? 'ON'
                    : 'OFF'}
                </Text>
              </Pressable>
            </View>
          )}
          {mode === 'reels' && !!reel && (
            <View
              style={{
                marginBottom: 10,
              }}
            >
              {/*
               * PATCH_173F_R6_REEL_PREVIEW_BEFORE_PUBLISH
               * Preview the actual local video immediately after
               * Choose Video / Record, before any upload occurs.
               */}
              <View
                style={{
                  position: 'relative',
                }}
              >
                <CommunityVideo
                  uri={
                    reel.uri
                  }
                  height={320}
                  autoPlay={autoPlayPreview}
                />

                <Pressable
                  onPress={
                    clearMedia
                  }
                  hitSlop={BUKLOD_HIT_SLOP}
                  accessibilityRole="button"
                  accessibilityLabel="Remove selected Reel"
                  style={{
                    position: 'absolute',
                    top: 20,
                    right: 8,
                    width: 34,
                    height: 34,
                    borderRadius: 17,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor:
                      'rgba(0,0,0,0.68)',
                  }}
                >
                  <MaterialCommunityIcons
                    name="close"
                    size={20}
                    color={
                      colors.white
                    }
                  />
                </Pressable>
              </View>

              <View
                style={[
                  styles.reelDraft,
                  {
                    marginTop: 8,
                    marginBottom: 0,
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name="movie-play-outline"
                  size={24}
                  color={
                    '#0A63D8'
                  }
                />

                <View
                  style={
                    styles.reelDraftCopy
                  }
                >
                  <Text
                    style={
                      styles.reelDraftTitle
                    }
                  >
                    Reel ready to publish
                  </Text>

                  <Text
                    style={
                      styles.reelDraftText
                    }
                  >
                    {
                      reel.durationSeconds
                    }
                    s ·{' '}
                    {reel.sizeBytes
                      ? formatVideoBytes(
                          reel.sizeBytes
                        )
                      : 'size unavailable'}
                  </Text>
                </View>
              </View>
            </View>
          )}

          {mode === 'wall' && !!wallVideo && (
            <View
              style={{
                marginBottom: 10,
              }}
            >
              <View
                style={{
                  position: 'relative',
                }}
              >
                <CommunityVideo
                  uri={
                    wallVideo.uri
                  }
                  height={320}
                />

                <Pressable
                  onPress={
                    clearMedia
                  }
                  hitSlop={BUKLOD_HIT_SLOP}
                  accessibilityRole="button"
                  accessibilityLabel="Remove selected video"
                  style={{
                    position: 'absolute',
                    top: 20,
                    right: 8,
                    width: 34,
                    height: 34,
                    borderRadius: 17,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor:
                      'rgba(0,0,0,0.68)',
                  }}
                >
                  <MaterialCommunityIcons
                    name="close"
                    size={20}
                    color={
                      colors.white
                    }
                  />
                </Pressable>
              </View>

              <View
                style={[
                  styles.reelDraft,
                  {
                    marginTop: 8,
                    marginBottom: 0,
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name="video-outline"
                  size={24}
                  color={
                    '#0A63D8'
                  }
                />

                <Pressable
                  style={styles.reelDraftCopy}
                  onPress={() => setComposerVideoOpen(true)}
                >
                  <Text
                    style={
                      styles.reelDraftTitle
                    }
                  >
                    Video ready to publish
                  </Text>

                  <Text
                    style={
                      styles.reelDraftText
                    }
                  >
                    {
                      wallVideo.durationSeconds
                    }
                    s ·{' '}
                    {wallVideo.sizeBytes
                      ? formatVideoBytes(
                          wallVideo.sizeBytes
                        )
                      : 'size unavailable'}
                  </Text>
                </Pressable>
              </View>
            </View>
          )}

          <View
            style={
              styles.composerActions
            }
          >
            {mode === 'wall' ? (
              <>
                <Pressable
                  disabled={busy || wallVideoBusy}
                  onPress={() => void chooseGallery()}
                  style={styles.mediaButton}
                >
                  <MaterialCommunityIcons
                    name="image-multiple-outline"
                    size={19}
                    color={'#0A63D8'}
                  />
                  <Text style={styles.mediaButtonText}>
                    {wallVideoBusy
                      ? 'Preparing...'
                      : 'Gallery'}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Browse GIF library for this community"
                  disabled={busy || wallVideoBusy}
                  onPress={() => setCommunityGifPickerOpen(true)}
                  style={styles.mediaButton}
                >
                  <MaterialCommunityIcons
                    name="file-gif-box"
                    size={19}
                    color={colors.greenDark}
                  />
                  <Text style={styles.mediaButtonText}>GIFs</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Pressable
                  disabled={
                    busy
                  }
                  onPress={() =>
                    void chooseReel()
                  }
                  style={
                    styles.mediaButton
                  }
                >
                  <MaterialCommunityIcons
                    name="movie-open-outline"
                    size={19}
                    color={
                      '#0A63D8'
                    }
                  />
                  <Text
                    style={
                      styles.mediaButtonText
                    }
                  >
                    Choose Video
                  </Text>
                </Pressable>

                <Pressable
                  disabled={
                    busy
                  }
                  onPress={() =>
                    void recordReel()
                  }
                  style={
                    styles.mediaButton
                  }
                >
                  <MaterialCommunityIcons
                    name="camera-outline"
                    size={19}
                    color={
                      '#0A63D8'
                    }
                  />
                  <Text
                    style={
                      styles.mediaButtonText
                    }
                  >
                    Record
                  </Text>
                </Pressable>
              </>
            )}
          </View>

          <BuklodCommunityGifPicker
            visible={communityGifPickerOpen}
            onClose={() => setCommunityGifPickerOpen(false)}
            onPick={file => {
              clearMedia();
              setCommunityGif(file);
              setCommunityGifPickerOpen(false);
            }}
          />

          <Pressable
            disabled={
              busy ||
              (
                mode === 'reels'
                  ? !reel
                  : (
                      !body.trim() &&
                      !photo &&
                      !wallVideo &&
                      !communityGif
                    )
              )
            }
            onPress={() =>
              void publish()
            }
            style={[
              styles.publish,
              (
                busy ||
                (
                  mode === 'reels'
                  ? !reel
                  : (
                      !body.trim() &&
                      !photo &&
                      !wallVideo &&
                      !communityGif
                    )
                )
              ) &&
                styles.publishDisabled,
            ]}
          >
            {publishNotice ? (
              <Text
                style={
                  styles.publishText
                }
              >
                {publishNotice}
              </Text>
            ) : busy ? (
              videoUploadPercent != null ? (
                <Text
                  style={
                    styles.publishText
                  }
                >
                  {`Uploading video… ${Math.round(
                    videoUploadPercent * 100
                  )}%`}
                </Text>
              ) : (
                <ActivityIndicator
                  color={
                    colors.white
                  }
                />
              )
            ) : (
              <>
                <MaterialCommunityIcons
                  name={
                    mode === 'reels'
                      ? 'movie-play'
                      : 'send'
                  }
                  size={18}
                  color={
                    colors.white
                  }
                />

                <Text
                  style={
                    styles.publishText
                  }
                >
                  {mode === 'reels'
                    ? 'PUBLISH REEL'
                    : 'POST TO THIS COMMUNITY'}
                </Text>
              </>
            )}
          </Pressable>
            </>
          )}
        </View>
        {!!scopeGifNotice && (
          <View style={{marginBottom:8,padding:10,borderRadius:12,
            backgroundColor:colors.greenSoft,flexDirection:'row',alignItems:'center',gap:8}}>
            <Text style={{flex:1,fontSize:12,color:colors.greenDark}}>{scopeGifNotice}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Dismiss shared GIF"
              onPress={()=>{
                const pending=pendingScopeGif.current;
                pendingScopeGif.current=null;
                if(pending)void discardStagedSharedCommentGif(pending.uri);
                setScopeGifNotice(null);
              }}>
              <MaterialCommunityIcons name="close" color={colors.greenDark} size={20}/>
            </Pressable>
          </View>
        )}
        {(publishNotice || scopedPostFeedback) && (
          <View accessibilityRole="alert"
            style={{marginTop:5,marginBottom:6,borderRadius:12,paddingHorizontal:12,
              paddingVertical:9,backgroundColor:colors.greenSoft}}>
            <Text style={{fontSize:12,fontWeight:'700',color:colors.greenDark}}>
              {publishNotice || scopedPostFeedback}
            </Text>
          </View>
        )}

        <View
          style={[
              styles.feedHeading,
              (
                mode === 'reels' ||
                scope.scope_type === 'ORGANIZATION' ||
                scope.scope_type === 'CLUSTER'
              ) && { display: 'none' },
            ]}
        >
          <Text
            style={
              styles.feedTitle
            }
          >
            {mode ===
              'reels'
              ? `${scope.name} Reels`
              : `${scope.name} Wall`}
          </Text>

          <Text
            style={
              styles.feedCount
            }
          >
            {
              visiblePosts.length
            }
          </Text>
        </View>
      </View>
    );

  return (
    <>
      <FlatList<any>
        ref={feedRef}
        // Reveal the official Creation sky instead of an opaque white feed canvas.
        style={isGenesisPreviewBuild() && mode === 'wall' ? { backgroundColor: 'transparent' } : undefined}
        onScroll={event => { reportBuklodDashboardScroll('scope', event.nativeEvent.contentOffset.y); noteBuklodVideoScroll(); }}
        scrollEventThrottle={64}
        onScrollBeginDrag={() => { feedUserScrolledRef.current = true; }}
        onEndReachedThreshold={0.25}
        onEndReached={() => {
          if (!feedUserScrolledRef.current || !hasMoreFeed || feedError || feedFlightRef.current === scopeMediaLoadSeqRef.current) return;
          feedUserScrolledRef.current = false;
          feedLimitRef.current = Math.min(120, feedLimitRef.current + 20);
          void load();
        }}
        data={
          listData
        }
        keyExtractor={
          item =>
            item.id
        }
        extraData={
          scopedStyleExtraData
        }
        viewabilityConfigCallbackPairs={
          communityViewabilityPairs
        }
        renderItem={
          ({ item }) => {
            if (
              isCommunityFeedInlineAdRow(
                item,
              )
            ) {
              return (
                <BuklodCommunityInlineAd
                  slotId={item.id}
                  prefetch={preloadAdId===item.id}
                  // Preserve a measurable probe until in-viewport ad eligibility.
                  inventory={
                    scope.scope_type === 'CLUSTER'
                      ? 'cluster'
                      : scope.scope_type === 'ORGANIZATION'
                        ? 'org'
                        : 'public'
                  }
                />
              );
            }

            return renderPost({
              item:
                item as SocialPost,
            });
          }
        }
        initialNumToRender={
          FLATLIST_TUNING.scopedCommunity.initialNumToRender
        }
        maxToRenderPerBatch={
          FLATLIST_TUNING.scopedCommunity.maxToRenderPerBatch
        }
        updateCellsBatchingPeriod={
          FLATLIST_TUNING.scopedCommunity.updateCellsBatchingPeriod
        }
        windowSize={
          FLATLIST_TUNING.scopedCommunity.windowSize
        }
        removeClippedSubviews={
          Platform.OS === 'android'
        }
        ListHeaderComponent={
          Header
        }
        ListFooterComponent={
          feedError || hasMoreFeed ? (
            <Pressable accessibilityRole="button" onPress={() => {
              if (feedFlightRef.current === scopeMediaLoadSeqRef.current) return;
              feedRetryUsedRef.current = false;
              if (!feedError) feedLimitRef.current = Math.min(120, feedLimitRef.current + 20);
              void load();
            }} style={{padding:16, alignItems:'center'}}>
              <Text style={styles.emptyText}>{feedError ? `${feedError} Tap to retry.` : 'Load more posts'}</Text>
            </Pressable>
          ) : null
        }
        ListEmptyComponent={
          feedError ? null : loading ? (
            <View
              style={
                styles.empty
              }
            >
              <ActivityIndicator
                color={
                  '#0A63D8'
                }
              />

              <Text
                style={
                  styles.emptyText
                }
              >
                Loading community...
              </Text>
            </View>
          ) : (
            <View
              style={
                styles.empty
              }
            >
              <MaterialCommunityIcons
                name={
                  mode ===
                    'reels'
                    ? 'movie-open-outline'
                    : 'post-outline'
                }
                size={38}
                color={
                  colors.muted
                }
              />

              <Text
                style={
                  styles.emptyTitle
                }
              >
                {mode ===
                  'reels'
                  ? 'No Reels yet'
                  : 'No posts yet'}
              </Text>

              <Text
                style={
                  styles.emptyText
                }
              >
                Be the first member to
                share inside this exact
                community.
              </Text>
            </View>
          )
        }
        refreshControl={
          <RefreshControl
            refreshing={
              loading
            }
            onRefresh={
              load
            }
          />
        }
        contentContainerStyle={[
          styles.content,
          {
            paddingBottom:
              scrollBottomInset,
          },
          isGenesisPreviewBuild() && mode === 'wall' ? { backgroundColor: 'transparent' } : undefined,
        ]}
        keyboardShouldPersistTaps="handled"
      />

      <Modal
        visible={commentOpen}
        transparent
        animationType="slide"
        onRequestClose={closeComments}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={0}
        >
          <Pressable
            style={styles.commentBackdropTap}
            onPress={closeComments}
            accessibilityLabel="Close comments"
          />
          <View style={styles.commentSheet}>
            <View style={styles.commentHandle} />
            <View style={styles.commentSheetHeader}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={styles.commentHeadingRow}>
                  <Text style={styles.commentSheetTitle}>Comments</Text>
                  <View style={styles.commentCountBadge}>
                    <Text style={styles.commentCountText}>
                      {commentLoading && !comments.length
                        ? '…'
                        : comments.length}
                    </Text>
                  </View>
                </View>
                <Text numberOfLines={1} style={styles.commentSheetSub}>
                  🔒 {scope.name} · Members only
                </Text>
              </View>
              <Pressable
                onPress={closeComments}
                hitSlop={BUKLOD_HIT_SLOP}
                style={styles.commentCloseButton}
                accessibilityLabel="Close comments"
              >
                <MaterialCommunityIcons
                  name="close"
                  size={23}
                  color={colors.text}
                />
              </Pressable>
            </View>

            <ScrollView
              ref={focusCommentScrollRef}
              style={styles.commentsScroll}
              onScrollBeginDrag={stopBuklodCommentVideos}
              contentContainerStyle={styles.commentsContent}
              keyboardShouldPersistTaps="handled"
            >
              {!!commentLoadError && (
                <View style={styles.commentError}>
                  <MaterialCommunityIcons
                    name="wifi-alert"
                    size={18}
                    color="#9D4B15"
                  />
                  <Text style={styles.commentErrorText}>
                    Comments could not be refreshed. {commentLoadError}
                  </Text>
                  <Pressable
                    onPress={() => commentPost?.id && void loadComments(commentPost.id)}
                    style={styles.commentRetry}
                  >
                    <Text style={styles.commentRetryText}>Retry</Text>
                  </Pressable>
                </View>
              )}

              {commentLoading && !comments.length ? (
                <View style={styles.commentEmptyState}>
                  <ActivityIndicator size="small" color={colors.green} />
                  <Text style={styles.commentEmptyDescription}>
                    Loading comments…
                  </Text>
                </View>
              ) : comments.length ? (
                <BuklodCommunityCommentThread
                  focusCommentId={focusComment}
                  onFocusedCommentLayout={y=>{
                    requestAnimationFrame(()=>focusCommentScrollRef.current?.scrollTo({
                      y:Math.max(0,y-45),animated:true,
                    }));
                  }}
                  comments={comments.map(comment => ({
                    ...comment,
                    body: repairMojibakeText(comment.body),
                  }))}
                  currentUserId={user?.id}
                  reactionOptions={BUKLOD_SCOPE_COMMUNITY_REACTIONS}
                  formatTime={formatTime}
                  onReply={(target) => {
                    const replyName = String(resolvePersonDisplayName(
                      target.commenter_name,
                      target.user_id,
                    ));
                    setReplyTo(target as ScopeComment);
                    if (!commentText.trim()) {
                      setCommentText(`@${replyName} `);
                      setCommentMentions([{
                        user_id: String(target.user_id),
                        full_name: replyName,
                      }]);
                    }
                  }}
                  onReact={(comment, key) =>
                    reactToComment(comment as ScopeComment, key as Reaction)
                  }
                  onReactionSummaryPress={(comment, key) =>
                    openCommentReactionDetails(comment as ScopeComment, key)
                  }
                  onEdit={(commentId, body) =>
                    updateScopedComment(commentId, body)
                  }
                  onDelete={async commentId => {
                    const target = comments.find(item =>
                      String(item.id) === commentId
                    );
                    if (target) await removeScopedComment(target);
                  }}
                  onReport={commentId => openReport('comment', commentId)}
                />
              ) : !commentLoadError ? (
                <View style={styles.commentEmptyState}>
                  <View style={styles.commentEmptyIcon}>
                    <MaterialCommunityIcons
                      name="comment-text-multiple-outline"
                      size={30}
                      color={colors.green}
                    />
                  </View>
                  <Text style={styles.commentEmptyTitle}>
                    Start the conversation
                  </Text>
                  <Text style={styles.commentEmptyDescription}>
                    Be the first to comment in this community.
                  </Text>
                </View>
              ) : null}
            </ScrollView>

            {!!replyTo && (
              <View style={styles.replyingTo}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.replyingText}>
                    Replying to {resolvePersonDisplayName(
                      replyTo.commenter_name,
                      replyTo.user_id,
                    )}
                  </Text>
                  <Text numberOfLines={1} style={styles.replySnippet}>
                    {repairMojibakeText(String(replyTo.body || ''))}
                  </Text>
                </View>
                <Pressable
                  accessibilityLabel="Cancel reply"
                  hitSlop={BUKLOD_HIT_SLOP}
                  onPress={() => {
                    const replyName = String(resolvePersonDisplayName(
                      replyTo.commenter_name,
                      replyTo.user_id,
                    ));
                    const prefix = `@${replyName} `;
                    setCommentText(current =>
                      current.startsWith(prefix)
                        ? current.slice(prefix.length)
                        : current
                    );
                    setCommentMentions(current => current.filter(
                      mention => mention.user_id !== String(replyTo.user_id),
                    ));
                    setReplyTo(null);
                  }}
                >
                  <MaterialCommunityIcons
                    name="close-circle"
                    size={20}
                    color={colors.green}
                  />
                </Pressable>
              </View>
            )}

            <BuklodCommunityCommentComposer
              value={commentText}
              onChangeText={setCommentText}
              mentions={commentMentions}
              onMentionsChange={setCommentMentions}
              audience={
                scope.scope_type === 'LOCAL' ||
                scope.scope_type === 'CHURCH'
                  ? 'local'
                  : 'public'
              }
              excludeUserId={user?.id}
              placeholder={replyTo ? 'Write a reply…' : 'Write a comment…'}
              busy={commentBusy}
              layout="stacked"
              focusRequestKey={replyTo?.id ?? null}
              media={commentMedia}
              mediaPreviewUri={commentMediaPreview}
              onMediaChange={(next, preview) => {
                if (commentMedia?.kind === 'gif' && commentMedia.ref !== next?.ref) {
                  void discardStagedSharedCommentGif(commentMedia.ref);
                }
                setCommentMedia(next);
                setCommentMediaPreview(preview ?? null);
              }}
              onSend={() => void addComment()}
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* PATCH_186B_PHOTO_EDITOR_SCOPE_MODAL */}
      {/* PATCH_186B_R3_MAIN_ROOT_INSERTION */}
      <BuklodPhotoEditor
        visible={!!scopePhotoEditorUri}
        sourceUri={scopePhotoEditorUri}
        onCancel={() =>
          setScopePhotoEditorUri(null)
        }
        onDone={edited => {
          if (
            edited.sizeBytes >
            10 * 1024 * 1024
          ) {
            Alert.alert(
              'Photo Too Large',
              'Please use a smaller edited photo.'
            );

            return;
          }

          setPhotos(current =>
            [
              ...current,
              {
                uri: edited.uri,
                base64: edited.base64,
                sizeBytes: edited.sizeBytes,
              },
            ].slice(0, COMMUNITY_MAX_PHOTOS)
          );

          setReel(null);
          setWallVideo(null);
          setScopePhotoEditorUri(null);
        }}
      />

      <ConnectPhotoViewer
        visible={!!photoViewer}
        uris={photoViewer?.uris ?? []}
        mediaPaths={photoViewer?.paths}
        initialIndex={photoViewer?.index ?? 0}
        onClose={() => setPhotoViewer(null)}
      />

      <BuklodCommunityReactionDetailsSheet
        visible={!!reactionDetailsPost}
        target={reactionDetailsPost}
        initialFilter={reactionDetailsFilter}
        onClose={() => {
          setReactionDetailsPost(null);
          setReactionDetailsFilter(null);
        }}
      />
      <Modal
        visible={composerVideoOpen && !!wallVideo}
        animationType="fade"
        onRequestClose={() => setComposerVideoOpen(false)}
      >
        <View style={{ flex: 1, backgroundColor: '#000', justifyContent: 'center' }}>
          {!!wallVideo && (
            <CommunityVideo
              uri={wallVideo.uri}
              height={420}
            />
          )}
          <Pressable
            onPress={() => setComposerVideoOpen(false)}
            style={{ position: 'absolute', top: 48, right: 16 }}
          >
            <MaterialCommunityIcons name="close" size={28} color="#FFFFFF" />
          </Pressable>
        </View>
      </Modal>
      {reportSheet}
</>
  );
}


const styles =
  StyleSheet.create(
    {
      content: {
        paddingHorizontal:
          6,
        paddingTop:
          8,
        paddingBottom:
          120,
        gap:
          7,
        backgroundColor:
          '#F5F8FD',
      },

      scopeNotice: {
        flexDirection:
          'row',
        alignItems:
          'flex-start',
        gap:
          10,
        padding:
          12,
        borderRadius:
          16,
        borderWidth:
          1,
        borderColor:
          colors.line,
        backgroundColor:
          '#EAF2FF',
        marginBottom:
          10,
      },

      scopeNoticeCopy: {
        flex:
          1,
      },

      scopeNoticeTitle: {
        color:
          '#0A63D8',
        fontSize:
          13,
        fontWeight:
          '900',
      },

      scopeNoticeText: {
        color:
          colors.muted,
        marginTop:
          3,
        fontSize:
          10,
        lineHeight:
          15,
        fontWeight:
          '700',
      },

      modeRow: {
        flexDirection:
          'row',
        gap:
          8,
        marginBottom:
          10,
      },

      modeButton: {
        flex:
          1,
        minHeight:
          44,
        borderRadius:
          13,
        borderWidth:
          1,
        borderColor:
          colors.line,
        backgroundColor:
          colors.white,
        flexDirection:
          'row',
        alignItems:
          'center',
        justifyContent:
          'center',
        gap:
          7,
      },

      modeButtonOn: {
        backgroundColor:
          '#0A63D8',
        borderColor:
          '#0A63D8',
      },

      modeText: {
        color:
          '#0A63D8',
        fontSize:
          11,
        fontWeight:
          '900',
      },

      modeTextOn: {
        color:
          colors.white,
      },

      composerCard: {
        borderRadius:
          19,
        backgroundColor:
          colors.white,
        borderWidth:
          1,
        borderColor:
          colors.line,
        padding:
          8,
        marginBottom:
          8,
      },

      audienceLine: {
        flexDirection:
          'row',
        alignItems:
          'center',
        gap:
          5,
        paddingBottom:
          9,
        borderBottomWidth:
          1,
        borderBottomColor:
          colors.line,
      },

      audienceText: {
        flex:
          1,
        color:
          '#0A63D8',
        fontSize:
          12,
        fontWeight:
          '900',
      },

      composer: {
        minHeight:
          104,
        maxHeight:
          220,
        color:
          colors.text,
        fontSize:
          16,
        lineHeight:
          23,
        textAlignVertical:
          'top',
        paddingTop:
          8,
        paddingBottom:
          8,
      },

      preview: {
        position:
          'relative',
        borderRadius:
          14,
        overflow:
          'hidden',
        backgroundColor:
          '#111',
        marginBottom:
          10,
      },

      previewImage: {
        width:
          '100%',
        height:
          260,
      },

      previewClose: {
        position:
          'absolute',
        top:
          9,
        right:
          9,
        width:
          32,
        height:
          32,
        borderRadius:
          16,
        backgroundColor:
          'rgba(0,0,0,0.68)',
        alignItems:
          'center',
        justifyContent:
          'center',
      },

      reelDraft: {
        flexDirection:
          'row',
        alignItems:
          'center',
        gap:
          10,
        borderRadius:
          13,
        borderWidth:
          1,
        borderColor:
          colors.line,
        backgroundColor:
          '#EAF2FF',
        padding:
          11,
        marginBottom:
          10,
      },

      reelDraftCopy: {
        flex:
          1,
      },

      reelDraftTitle: {
        color:
          '#0A63D8',
        fontWeight:
          '900',
        fontSize:
          12,
      },

      reelDraftText: {
        color:
          colors.muted,
        marginTop:
          2,
        fontWeight:
          '700',
        fontSize:
          9.5,
      },

      composerActions: {
        flexDirection:
          'row',
        flexWrap:
          'wrap',
        gap:
          7,
        marginBottom:
          10,
      },

      mediaButton: {
        flexGrow:
          1,
        minWidth:
          92,
        minHeight:
          40,
        paddingHorizontal:
          10,
        borderRadius:
          12,
        borderWidth:
          1,
        borderColor:
          colors.line,
        backgroundColor:
          colors.background,
        flexDirection:
          'row',
        alignItems:
          'center',
        justifyContent:
          'center',
        gap:
          6,
      },

      mediaButtonText: {
        color:
          '#0A63D8',
        fontSize:
          13,
        fontWeight:
          '900',
      },

      publish: {
        minHeight:
          46,
        borderRadius:
          13,
        backgroundColor:
          '#0A63D8',
        flexDirection:
          'row',
        alignItems:
          'center',
        justifyContent:
          'center',
        gap:
          8,
      },

      publishDisabled: {
        opacity:
          0.42,
      },

      publishText: {
        color:
          colors.white,
        fontSize:
          13,
        fontWeight:
          '900',
        letterSpacing:
          0.35,
      },

      feedHeading: {
        flexDirection:
          'row',
        alignItems:
          'center',
        marginBottom:
          8,
      },

      feedTitle: {
        flex:
          1,
        color:
          colors.text,
        fontSize:
          17,
        fontWeight:
          '900',
      },

      feedCount: {
        minWidth:
          28,
        textAlign:
          'center',
        paddingVertical:
          4,
        paddingHorizontal:
          7,
        borderRadius:
          99,
        overflow:
          'hidden',
        color:
          '#0A63D8',
        backgroundColor:
          '#EAF2FF',
        fontSize:
          10,
        fontWeight:
          '900',
      },

      postPhotos: {
        width:
          '100%',
        maxWidth:
          '100%',
        marginTop:
          4,
        overflow:
          'hidden',
      },

      composerPhotos: {
        width:
          '100%',
        maxWidth:
          '100%',
        marginTop:
          10,
        overflow:
          'hidden',
      },

      postHeader: {
        flexDirection:
          'row',
        alignItems:
          'center',
        gap:
          6,
      },

      avatar: {
        width:
          39,
        height:
          39,
        borderRadius:
          20,
        backgroundColor:
          '#0A63D8',
        alignItems:
          'center',
        justifyContent:
          'center',
      },

      postIdentity: {
        flex:
          1,
      },

      author: {
        color:
          colors.text,
        fontSize:
          16,
        fontWeight:
          '900',
      },

      meta: {
        marginTop:
          2,
        color:
          colors.muted,
        fontSize:
          12,
        fontWeight:
          '700',
      },

      deleteButton: {
        width:
          34,
        height:
          34,
        borderRadius:
          17,
        alignItems:
          'center',
        justifyContent:
          'center',
      },

      body: {
        marginTop:
          4,
        color:
          colors.text,
        fontSize:
          17,
        lineHeight:
          25,
        fontWeight:
          '500',
      },
      photo: {
        width:
          '100%',
        alignSelf:
          'stretch',
        borderRadius:
          14,
        height:
          290,
        marginTop:
          12,
        backgroundColor:
          '#EEF3F9',
      },

      videoWrap: {
        position:
          'relative',
        marginTop:
          2,
      },

      reelBadge: {
        position:
          'absolute',
        top:
          23,
        left:
          10,
        flexDirection:
          'row',
        alignItems:
          'center',
        gap:
          5,
        paddingVertical:
          6,
        paddingHorizontal:
          9,
        borderRadius:
          99,
        backgroundColor:
          'rgba(0,0,0,0.68)',
      },

      reelBadgeText: {
        color:
          colors.white,
        fontSize:
          9,
        fontWeight:
          '900',
      },

      summaryRow: {
        flexDirection:
          'row',
        justifyContent:
          'space-between',
        alignItems:
          'center',
        minHeight:
          34,
        marginTop:
          6,
        borderBottomWidth:
          1,
        borderBottomColor:
          colors.line,
      },

      summaryText: {
        color:
          colors.muted,
        fontSize:
          12,
        fontWeight:
          '800',
      },

      actionRow: {
        flexDirection:
          'row',
        gap:
          5,
        paddingTop:
          8,
      },

      reactionButton: {
        flex:
          1,
        minHeight:
          39,
        borderRadius:
          11,
        borderWidth:
          1,
        borderColor:
          colors.line,
        backgroundColor:
          colors.background,
        alignItems:
          'center',
        justifyContent:
          'center',
        paddingHorizontal:
          2,
      },

      reactionButtonOn: {
        borderColor:
          '#0A63D8',
        backgroundColor:
          '#EAF2FF',
      },

      reactionEmoji: {
        fontSize:
          17,
      },

      reactionLabel: {
        color:
          colors.muted,
        fontSize:
          7.5,
        fontWeight:
          '900',
        marginTop:
          1,
      },

      reactionLabelOn: {
        color:
          '#0A63D8',
      },

      myReaction: {
        color:
          '#0A63D8',
        marginTop:
          7,
        textAlign:
          'center',
        fontSize:
          8.5,
        fontWeight:
          '900',
      },

      commentButton: {
        minHeight:
          42,
        marginTop:
          8,
        borderRadius:
          11,
        backgroundColor:
          '#EAF2FF',
        flexDirection:
          'row',
        alignItems:
          'center',
        justifyContent:
          'center',
        gap:
          7,
      },

      commentButtonText: {
        color:
          '#0A63D8',
        fontSize:
          13,
        fontWeight:
          '900',
      },

      empty: {
        paddingVertical:
          42,
        alignItems:
          'center',
        justifyContent:
          'center',
        gap:
          7,
      },

      emptyTitle: {
        color:
          colors.text,
        fontSize:
          14,
        fontWeight:
          '900',
      },

      emptyText: {
        maxWidth:
          280,
        color:
          colors.muted,
        textAlign:
          'center',
        fontSize:
          10,
        lineHeight:
          15,
        fontWeight:
          '700',
      },

      modalBackdrop: {
        flex: 1,
        justifyContent: 'flex-end',
        backgroundColor: 'rgba(5,20,35,0.5)',
      },
      commentBackdropTap: {
        ...StyleSheet.absoluteFillObject,
      },
      commentHandle: {
        alignSelf: 'center',
        width: 42,
        height: 5,
        borderRadius: 3,
        backgroundColor: '#CCD6DB',
        marginTop: 10,
      },
      commentHeadingRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
      },
      commentCountBadge: {
        minWidth: 24,
        paddingHorizontal: 6,
        height: 22,
        borderRadius: 11,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#E6F4EB',
      },
      commentCountText: {
        color: '#176534',
        fontSize: 11,
        fontWeight: '800',
      },
      commentCloseButton: {
        width: 38,
        height: 38,
        borderRadius: 19,
        backgroundColor: colors.background,
        alignItems: 'center',
        justifyContent: 'center',
      },
      commentError: {
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 8,
        padding: 10,
        borderRadius: 12,
        backgroundColor: '#FFF3E8',
        marginBottom: 12,
      },
      commentErrorText: {
        flex: 1,
        minWidth: 180,
        fontSize: 12,
        color: '#86400F',
      },
      commentRetry: {
        paddingHorizontal: 12,
        paddingVertical: 7,
        borderRadius: 10,
        backgroundColor: '#FFFFFF',
      },
      commentRetryText: {
        fontSize: 12,
        color: '#86400F',
        fontWeight: '800',
      },
      commentEmptyState: {
        minHeight: 230,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
        paddingHorizontal: 20,
      },
      commentEmptyIcon: {
        height: 58,
        width: 58,
        borderRadius: 29,
        backgroundColor: '#EAF6EF',
        justifyContent: 'center',
        alignItems: 'center',
      },
      commentEmptyTitle: {
        color: colors.text,
        fontSize: 16,
        fontWeight: '800',
      },
      commentEmptyDescription: {
        color: colors.muted,
        fontSize: 13,
        textAlign: 'center',
      },
      replySnippet: {
        marginTop: 3,
        color: colors.muted,
        fontSize: 11,
      },

      commentSheet: {
        height: '90%',
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        backgroundColor: colors.white,
        overflow: 'hidden',
      },

      commentSheetHeader: {
        minHeight: 76,
        paddingHorizontal: 18,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.line,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
      },

      commentSheetTitle: {
        color: colors.text,
        fontSize: 19,
        fontWeight: '900',
      },

      commentSheetSub: {
        color: '#236D4B',
        marginTop: 4,
        fontSize: 11,
        fontWeight: '700',
      },

      commentsScroll: {
        flex:
          1,
      },

      commentsContent: {
        paddingHorizontal: 16,
        paddingTop: 14,
        paddingBottom: 24,
      },

      emptyComments: {
        paddingVertical:
          35,
        alignItems:
          'center',
      },

      commentThread: {
        marginBottom:
          10,
      },

      commentBubble: {
        borderRadius:
          14,
        backgroundColor:
          colors.background,
        padding:
          10,
      },

      replyWrap: {
        flexDirection:
          'row',
        marginLeft:
          22,
        marginTop:
          7,
      },

      replyLine: {
        width:
          2,
        marginRight:
          8,
        borderRadius:
          2,
        backgroundColor:
          colors.line,
      },

      replyBubble: {
        flex:
          1,
      },

      commentTop: {
        flexDirection:
          'row',
        alignItems:
          'center',
        justifyContent:
          'space-between',
        gap:
          8,
      },

      commentAuthor: {
        flex:
          1,
        color:
          colors.text,
        fontSize:
          10.5,
        fontWeight:
          '900',
      },

      commentBody: {
        marginTop:
          5,
        color:
          colors.text,
        fontSize:
          16,
        lineHeight:
          23,
      },

      commentFooter: {
        flexDirection:
          'row',
        alignItems:
          'center',
        gap:
          12,
        marginTop:
          6,
      },

      commentTime: {
        color:
          colors.muted,
        fontSize:
          12,
        fontWeight:
          '700',
      },

      replyLink: {
        color:
          '#0A63D8',
        fontSize:
          13,
        fontWeight:
          '900',
      },

      replyingTo: {
        minHeight:
          35,
        paddingHorizontal:
          12,
        borderTopWidth:
          1,
        borderTopColor:
          colors.line,
        backgroundColor:
          '#EAF2FF',
        flexDirection:
          'row',
        alignItems:
          'center',
        gap:
          8,
      },

      replyingText: {
        flex:
          1,
        color:
          '#0A63D8',
        fontSize:
          13,
        fontWeight:
          '900',
      },

      commentComposer: {
        padding:
          10,
        paddingBottom:
          14,
        borderTopWidth:
          1,
        borderTopColor:
          colors.line,
        backgroundColor:
          colors.white,
        flexDirection:
          'row',
        alignItems:
          'flex-end',
        gap:
          8,
      },

      commentInput: {
        flex:
          1,
        minHeight:
          48,
        maxHeight:
          150,
        borderRadius:
          13,
        borderWidth:
          1,
        borderColor:
          colors.line,
        backgroundColor:
          colors.background,
        color:
          colors.text,
        paddingHorizontal:
          8,
        paddingVertical:
          9,
        fontSize:
          16,
        textAlignVertical:
          'top',
      },

      commentSend: {
        width:
          43,
        height:
          43,
        borderRadius:
          22,
        backgroundColor:
          '#0A63D8',
        alignItems:
          'center',
        justifyContent:
          'center',
      },

            publicReelsHeading: {
        marginBottom: 12,
        paddingHorizontal: 2,
      },

      publicReelsEyebrow: {
        fontSize: 9,
        lineHeight: 12,
        fontWeight: '900',
        letterSpacing: 0.8,
        color: '#0A63D8',
      },

      publicReelsTitle: {
        marginTop: 2,
        fontSize: 24,
        lineHeight: 29,
        fontWeight: '900',
        color: colors.text,
      },

      publicReelsSubtitle: {
        marginTop: 2,
        fontSize: 10,
        lineHeight: 14,
        color: colors.muted,
      },

      publicReelsPrivacy: {
        marginTop: 5,
        fontSize: 8.5,
        lineHeight: 12,
        fontWeight: '800',
        color: '#0A63D8',
      },

      publicReelCard: {
        overflow: 'hidden',
        borderRadius: 18,
        borderWidth: 1,
        borderColor: colors.line,
        backgroundColor: colors.white,
        marginBottom: 12,
      },

      publicReelHeader: {
        minHeight: 60,
        paddingHorizontal: 12,
        paddingVertical: 10,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 9,
      },

      publicReelAuthor: {
        fontSize: 12.5,
        lineHeight: 16,
        fontWeight: '900',
        color: colors.text,
      },

      publicReelMeta: {
        marginTop: 2,
        fontSize: 8.5,
        lineHeight: 11,
        fontWeight: '700',
        color: colors.muted,
      },

      publicReelDuration: {
        minHeight: 28,
        paddingHorizontal: 8,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        borderRadius: 99,
        backgroundColor: '#EAF2FF',
      },

      publicReelDurationText: {
        fontSize: 8.5,
        fontWeight: '900',
        color: '#0A63D8',
      },

      publicReelVideoFrame: {
        width: '100%',
        aspectRatio: 9 / 14,
        overflow: 'hidden',
        backgroundColor: '#111111',
      },

      publicReelVideo: {
        width: '100%',
        height: '100%',
      },

      publicReelUnavailable: {
        width: '100%',
        minHeight: 320,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 7,
        backgroundColor: '#111111',
      },

      publicReelUnavailableText: {
        fontSize: 9,
        fontWeight: '800',
        color: '#FFFFFF',
      },

      publicReelCaption: {
        paddingHorizontal: 12,
        paddingTop: 11,
        fontSize: 13,
        lineHeight: 19,
        fontWeight: '600',
        color: colors.text,
      },

      publicReelStats: {
        minHeight: 39,
        paddingHorizontal: 12,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        borderBottomWidth: 1,
        borderBottomColor: colors.line,
      },

      publicReelStat: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
      },

      publicReelStatText: {
        fontSize: 8.5,
        lineHeight: 11,
        fontWeight: '800',
        color: colors.muted,
      },

      publicReelReactionRow: {
        paddingHorizontal: 8,
        paddingTop: 9,
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 5,
      },

      publicReelReaction: {
        minHeight: 34,
        paddingHorizontal: 8,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        borderRadius: 99,
        borderWidth: 1,
        borderColor: colors.line,
        backgroundColor: '#FFFFFF',
      },

      publicReelReactionOn: {
        borderColor: '#0A63D8',
        backgroundColor: '#EAF2FF',
      },

      publicReelReactionEmoji: {
        fontSize: 15,
      },

      publicReelReactionText: {
        fontSize: 7.8,
        fontWeight: '900',
        color: colors.muted,
      },

      publicReelReactionTextOn: {
        color: '#0A63D8',
      },

      publicReelMyReaction: {
        paddingHorizontal: 12,
        paddingTop: 6,
        fontSize: 8,
        fontWeight: '800',
        color: '#0A63D8',
      },

      publicReelBottomActions: {
        padding: 9,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 7,
      },

      publicReelCommentButton: {
        flex: 1,
        minHeight: 38,
        paddingHorizontal: 9,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        borderRadius: 13,
        borderWidth: 1,
        borderColor: colors.line,
        backgroundColor: '#FFFFFF',
      },

      publicReelCommentText: {
        fontSize: 9,
        fontWeight: '900',
        color: '#0A63D8',
      },
commentSendDisabled: {
        opacity:
          0.4,
      },
    }
  );

