import React, {
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  MaterialCommunityIcons,
} from '@expo/vector-icons';
import {
  Image as ExpoImage,
} from 'expo-image';

import {
  connectRadii,
  connectTypography,
  type ConnectThemeRoles,
} from '@/lib/connectTheme';
import {
  useConnectTheme,
} from '@/providers/ConnectThemeProvider';
import {
  ConnectTappableAvatar,
} from '@/components/connect/ConnectTappableAvatar';
import {
  ConnectReactionPicker,
  type ConnectReactionOption,
} from '@/components/connect/ConnectReactionPicker';
import { router } from 'expo-router';
import { parseClusterInviteLink } from '@/lib/buklodClusterInviteUrl';
import { splitConnectMessageLinks } from '@/lib/connectMessageLinks';
import {
  type ConnectMessageActionAnchor,
} from '@/components/connect/ConnectMessageActionSheet';
import {
  BUKLOD_LONG_PRESS_MS,
} from '@/lib/buklodTouch';
import {
  connectCollageTiles,
  connectSinglePhotoFrame,
  connectMediaOnlyMessage,
  visibleReaderAvatars,
  latestConnectReaderReadAt,
} from '@/lib/connectChatWindow';

export type ConnectPhotoSlot = {
  key: string;
  uri: string | null;
  failed?: boolean;
  cacheKey?: string;
};

export type ConnectSeenReader = {
  userId: string;
  name: string;
  avatarUrl?: string | null;
  /** Authorized room-read cursor; not a separate per-message receipt. */
  lastReadAt?: string | null;
};

type AvatarReaction = {
  emoji: string;
  label: string;
} | null;

type Props = {
  own: boolean;
  showSenderAvatar: boolean;
  senderUserId: string;
  senderName: string;
  senderLabel?: string | null;
  standaloneReaction: boolean;
  avatarReaction: AvatarReaction;
  standaloneEmoji?: string | null;
  bodyText?: string | null;
  sharedPostSlot?: React.ReactNode;
  photoUrl?: string | null;
  photoUrls?: string[];
  photoSlots?: ConnectPhotoSlot[];
  onRetryPhoto?: (index: number) => void;
  seenReaders?: ConnectSeenReader[];
  onPressSeenReaders?: () => void;
  /** Cluster: show the reader report only after confirmed read, not on send. */
  showSeenReport?: boolean;
  seenReportAvailable?: boolean;
  compact?: boolean;
  showTime?: boolean;
  isGif?: boolean;
  fileName?: string | null;
  fileSizeLabel?: string | null;
  timeLabel: string;
  deliveryLabel?: string | null;
  deliveryNotSent?: boolean;
  stampEmoji?: string;
  totalReactions: number;
  pickerOpen: boolean;
  reactionOptions: ConnectReactionOption[];
  replyQuote?: {
    senderName: string;
    text: string;
  } | null;
  deleted?: boolean;
  onLongPress: (
    anchor: ConnectMessageActionAnchor
  ) => void;
  onReact: (key: string) => void;
  onOpenPhoto?: (index?: number) => void;
  onOpenFile?: () => void;
};

function createStyles(theme: ConnectThemeRoles) {
  return StyleSheet.create({
    wrap: {
      width: '100%',
      marginBottom: 3,
      position: 'relative',
      overflow: 'visible',
    },
    wrapCompact: {
      marginBottom: 1,
    },
    own: {
      alignItems: 'flex-end',
    },
    other: {
      alignItems: 'flex-start',
    },
    senderAvatar: {
      position: 'absolute',
      left: 0,
      top: 2,
      zIndex: 20,
      elevation: 20,
    },
    senderAvatarOwn: {
      left: undefined,
      right: 0,
    },
    bubble: {
      paddingHorizontal: 11,
      paddingVertical: 6,
      borderRadius: 19,
      overflow: 'visible',
    },
    bubbleColumn: {
      position: 'relative',
      maxWidth: '90%',
      overflow: 'visible',
    },
    bubbleColumnOwn: {
      alignSelf: 'flex-end',
    },
    bubbleColumnOther: {
      alignSelf: 'flex-start',
    },
    bubbleAnchor: {
      position: 'relative',
      overflow: 'visible',
    },
    bubbleOwn: {
      backgroundColor: theme.bubbleSent,
      borderBottomRightRadius: 9,
    },
    bubbleOther: {
      backgroundColor: theme.bubbleReceived,
      borderBottomLeftRadius: 9,
      borderWidth: 0,
    },
    bubbleWithAvatar: {
      marginLeft: 29,
    },
    bubbleWithAvatarOwn: {
      marginRight: 29,
    },
    standaloneBubble: {
      maxWidth: '92%',
      paddingHorizontal: 0,
      paddingVertical: 0,
      borderRadius: 0,
      backgroundColor: 'transparent',
      borderWidth: 0,
      overflow: 'visible',
      elevation: 0,
      shadowOpacity: 0,
    },
    mediaOnlyBubble: {
      paddingHorizontal: 0,
      paddingVertical: 0,
      borderWidth: 0,
      backgroundColor: 'transparent',
      elevation: 0,
      shadowOpacity: 0,
    },
    mediaOnlyMeta: {
      paddingHorizontal: 4,
    },
    sender: {
      marginBottom: 4,
      color: theme.accent,
      fontSize: 12,
      fontWeight: '800',
    },
    body: {
      ...connectTypography.bubbleBody,
      color: theme.textPrimary,
    },
    bodyOwn: {
      color: theme.textOnSentBubble,
    },
    bodyLink: {
      color: theme.textSecondary,
      textDecorationLine: 'underline',
      fontWeight: '700',
    },
    bodyLinkOwn: {
      color: theme.textOnSentBubble,
    },
    timeRow: {
      marginTop: 2,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    time: {
      ...connectTypography.bubbleMeta,
      color: theme.textMuted,
    },
    timeOwn: {
      color: theme.textOnSentBubble,
    },
    delivery: {
      color: theme.textOnSentBubble,
      fontSize: 11,
      lineHeight: 14,
      fontWeight: '800',
    },
    deliveryStandalone: {
      color: theme.textMuted,
    },
    deliveryNotSent: {
      color: theme.deliveryFailed,
    },
    inlineMediaPress: {
      maxWidth: '100%',
      marginTop: 5,
      borderRadius: 15,
      overflow: 'hidden',
      position: 'relative',
      backgroundColor: 'rgba(0,0,0,0.24)',
    },
    inlineMedia: {
      width: '100%',
      height: '100%',
    },
    mediaFallback: {
      width: '100%',
      height: '100%',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingHorizontal: 8,
    },
    mediaFallbackText: {
      color: theme.white,
      fontSize: 12,
      fontWeight: '800',
      textAlign: 'center',
    },
    collage: {
      maxWidth: '100%',
      marginTop: 5,
      borderRadius: 15,
      overflow: 'hidden',
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 2,
      backgroundColor: 'rgba(0,0,0,0.18)',
    },
    seenRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      flexWrap: 'wrap',
      gap: 4,
      marginTop: 3,
      minHeight: 24,
    },
    seenRowOwn: {
      alignSelf: 'flex-end',
    },
    seenLabel: {
      color: theme.textMuted,
      fontSize: 11,
      fontWeight: '700',
      marginRight: 2,
    },
    seenTime: {
      color: theme.textMuted,
      fontSize: 10,
      fontWeight: '600',
      marginLeft: 3,
    },
    seenRowOther: {
      alignSelf: 'flex-start',
    },
    seenAvatar: {
      width: 36,
      height: 30,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 0,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: theme.canvas,
    },
    seenExtra: {
      marginLeft: 0,
      minWidth: 28,
      height: 22,
      borderRadius: 11,
      paddingHorizontal: 6,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.surface,
    },
    seenExtraText: {
      color: theme.textPrimary,
      fontSize: 11,
      fontWeight: '800',
    },
    collageTile: {
      overflow: 'hidden',
      backgroundColor: 'rgba(0,0,0,0.24)',
      position: 'relative',
    },
    collageImage: {
      width: '100%',
      height: '100%',
    },
    collageMore: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(0,0,0,0.46)',
    },
    collageMoreText: {
      color: theme.white,
      fontSize: 22,
      fontWeight: '900',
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
      backgroundColor: 'rgba(0,0,0,0.68)',
    },
    gifBadgeText: {
      color: theme.white,
      fontSize: 12,
      fontWeight: '900',
    },
    fileChip: {
      minWidth: 190,
      marginTop: 4,
      padding: 9,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      borderRadius: 11,
      backgroundColor: theme.fileChipOther,
    },
    fileChipOwn: {
      backgroundColor: theme.fileChipOwn,
    },
    fileName: {
      color: theme.accent,
      fontSize: 12.5,
      fontWeight: '900',
    },
    fileNameOwn: {
      color: theme.textOnSentBubble,
    },
    fileSize: {
      marginTop: 2,
      color: theme.textMuted,
      fontSize: 12,
    },
    fileSizeOwn: {
      color: theme.textOnSentBubble,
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
    standaloneEmoji: {
      fontSize: 42,
      lineHeight: 50,
      textAlign: 'center',
      includeFontPadding: false,
    },
    replyQuote: {
      marginBottom: 6,
      paddingLeft: 8,
      borderLeftWidth: 3,
      borderLeftColor: theme.accent,
    },
    replyQuoteName: {
      color: theme.accent,
      fontSize: 11,
      fontWeight: '800',
    },
    replyQuoteText: {
      marginTop: 2,
      color: theme.textMuted,
      fontSize: 12,
      fontStyle: 'italic',
    },
    deletedText: {
      color: theme.textMuted,
      fontSize: 13,
      fontStyle: 'italic',
    },
  });
}

export function ConnectMessageBubble({
  own,
  showSenderAvatar,
  senderUserId,
  senderName,
  senderLabel,
  standaloneReaction,
  avatarReaction,
  standaloneEmoji,
  bodyText,
  sharedPostSlot,
  photoUrl,
  photoUrls,
  photoSlots,
  onRetryPhoto,
  seenReaders,
  onPressSeenReaders,
  showSeenReport = false,
  seenReportAvailable = true,
  compact = false,
  showTime = true,
  isGif,
  fileName,
  fileSizeLabel,
  timeLabel,
  deliveryLabel,
  deliveryNotSent,
  stampEmoji,
  totalReactions,
  pickerOpen,
  reactionOptions,
  replyQuote,
  deleted = false,
  onLongPress,
  onReact,
  onOpenPhoto,
  onOpenFile,
}: Props) {
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [photoDimensions, setPhotoDimensions] = useState<{ uri: string; aspect: number } | null>(null);
  const { theme } = useConnectTheme();
  const styles = useMemo(
    () => createStyles(theme),
    [theme]
  );
  const albumUrls =
    photoUrls && photoUrls.length
      ? photoUrls
      : photoUrl
      ? [photoUrl]
      : [];
  const slots: ConnectPhotoSlot[] =
    photoSlots ??
    albumUrls.map((uri, index) => ({
      key: `${uri}-${index}`,
      uri,
      failed: false,
    }));
  const { width: windowWidth } = useWindowDimensions();
  // Size collage media within the 82%-width bubble, not the full screen.
  const chatWidth = Math.max(
    180,
    Math.floor((Math.min(windowWidth, 840) - (showSenderAvatar ? 40 : 20)) * 0.90) - 20
  );
  const singleUri = slots.length === 1 ? slots[0].uri : null;
  const aspect = singleUri && photoDimensions?.uri === singleUri ? photoDimensions.aspect : undefined;
  const frame = connectSinglePhotoFrame(chatWidth, aspect);
  const collageTiles = connectCollageTiles(
    Math.max(slots.length, 2),
    frame.width
  );
  const seen = visibleReaderAvatars(seenReaders ?? []);
  const latestReadAt = latestConnectReaderReadAt(seenReaders ?? []);
  const latestReadTime = latestReadAt?.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  // A standalone photo, GIF, album, or attachment owns its frame. Do not
  // surround it with an extra white/green bordered message card.
  const mediaOnly = connectMediaOnlyMessage({
    deleted,
    bodyText,
    hasReply: Boolean(replyQuote),
    hasSharedPost: Boolean(sharedPostSlot),
    hasReaction: Boolean(standaloneEmoji || avatarReaction),
    hasMedia: slots.length > 0 || Boolean(fileName),
  });

  const bubbleRef =
    useRef<View>(null);

  // The outer bubble only owns long-press actions. A tapped URL is handled
  // independently so old BUKLOD invitation messages work without re-sending.
  const openMessageLink = (href: string) => {
    const clusterId = parseClusterInviteLink(href);
    if (clusterId) {
      router.push({
        pathname: '/clusters/[id]',
        params: { id: clusterId, fromInvite: '1' },
      } as any);
      return;
    }
    if (/^https?:\/\//i.test(href)) {
      void Linking.openURL(href).catch(() => {
        Alert.alert('Link unavailable', 'Could not open this link. Please try again.');
      });
    }
  };

  const handleLongPress =
    () => {
      bubbleRef.current?.measureInWindow(
        (
          x,
          y,
          width,
          height,
        ) => {
          onLongPress({
            x,
            y,
            width,
            height,
          });
        },
      );
    };

  function renderSlot(
    slot: ConnectPhotoSlot,
    index: number,
    width: number,
    height: number
  ) {
    const showMore =
      slots.length > 4 && index === 3;
    const extraCount = slots.length - 4;

    return (
      <Pressable
        key={slot.key}
        accessibilityLabel={
          slot.failed
            ? 'Photo failed to load. Retry.'
            : showMore
              ? `Open photos, ${extraCount} more`
              : slot.uri
                ? `Open photo ${index + 1}`
                : 'Photo is loading'
        }
        onPress={() => {
          if (slot.failed) {
            onRetryPhoto?.(index);
            return;
          }
          if (slot.uri) {
            onOpenPhoto?.(index);
          }
        }}
        onLongPress={handleLongPress}
        delayLongPress={BUKLOD_LONG_PRESS_MS}
        style={[
          styles.collageTile,
          { width, height },
        ]}
      >
        {slot.uri && !slot.failed ? (
          <ExpoImage
            source={{ uri: slot.uri, cacheKey: slot.cacheKey }}
            cachePolicy="disk"
            style={styles.collageImage}
            contentFit="cover"
            transition={120}
            onError={() => onRetryPhoto?.(index)}
          />
        ) : (
          <View style={styles.mediaFallback}>
            {slot.failed ? (
              <Text style={styles.mediaFallbackText}>
                Tap to retry
              </Text>
            ) : (
              <ActivityIndicator color="#ffffff" />
            )}
          </View>
        )}
        {showMore && (
          <View style={styles.collageMore} pointerEvents="none">
            <Text style={styles.collageMoreText}>
              +{extraCount}
            </Text>
          </View>
        )}
      </Pressable>
    );
  }

  return (
    <View
      style={[
        styles.wrap,
        compact && styles.wrapCompact,
        own ? styles.own : styles.other,
      ]}
    >
      {showSenderAvatar && (
        <View
          style={[
            styles.senderAvatar,
            own && styles.senderAvatarOwn,
          ]}
        >
          <ConnectTappableAvatar
            userId={senderUserId}
            name={senderName}
            size={24}
            shape="rounded"
          />
        </View>
      )}

      <View
        style={[
          styles.bubbleColumn,
          own
            ? styles.bubbleColumnOwn
            : styles.bubbleColumnOther,
          !own && styles.bubbleWithAvatar,
          own && showSenderAvatar && styles.bubbleWithAvatarOwn,
        ]}
      >
        <View style={styles.bubbleAnchor}>
          <Pressable
            ref={bubbleRef}
            style={[
              styles.bubble,
              own ? styles.bubbleOwn : styles.bubbleOther,
              standaloneReaction && styles.standaloneBubble,
               mediaOnly && styles.mediaOnlyBubble,
            ]}
            onPress={() => setDetailsExpanded(current => !current)}
            onLongPress={handleLongPress}
            delayLongPress={BUKLOD_LONG_PRESS_MS}
            accessibilityLabel={[
              senderName,
              timeLabel,
              bodyText,
              deliveryLabel,
            ].filter(Boolean).join('. ')}
            accessibilityHint="Tap for date and time; long press for reactions and message actions."
          >
        {!!senderLabel && (
          <Text style={styles.sender}>{senderLabel}</Text>
        )}

        {!!replyQuote && !deleted && (
          <View style={styles.replyQuote}>
            <Text
              numberOfLines={1}
              style={styles.replyQuoteName}
            >
              {replyQuote.senderName}
            </Text>
            <Text
              numberOfLines={2}
              style={styles.replyQuoteText}
            >
              {replyQuote.text}
            </Text>
          </View>
        )}

        {deleted ? (
          <Text
            style={[
              styles.body,
              styles.deletedText,
              own && styles.bodyOwn,
            ]}
          >
            This message was deleted.
          </Text>
        ) : (
          <>
        {!!avatarReaction && (
          <View style={styles.avatarSticker}>
            <View style={styles.avatarStickerVisual}>
              <ConnectTappableAvatar
                userId={senderUserId}
                name={senderName}
                size={58}
              />
              <Text style={styles.avatarStickerEmoji}>
                {avatarReaction.emoji}
              </Text>
            </View>
            <Text
              style={[
                styles.avatarStickerLabel,
                own && styles.avatarStickerLabelOwn,
              ]}
            >
              {avatarReaction.label}
            </Text>
          </View>
        )}

        {!!standaloneEmoji && (
          <Text style={styles.standaloneEmoji}>
            {standaloneEmoji}
          </Text>
        )}

        {!avatarReaction && !standaloneEmoji && !!bodyText && (
          <>
            {sharedPostSlot}
            <Text
              style={[
                styles.body,
                own && styles.bodyOwn,
              ]}
            >
              {splitConnectMessageLinks(bodyText).map((part, index) =>
                part.href ? (
                  <Text
                    key={index}
                    accessibilityRole="link"
                    style={[styles.bodyLink, own && styles.bodyLinkOwn]}
                    onPress={() => openMessageLink(part.href!)}
                  >
                    {part.text}
                  </Text>
                ) : (
                  <Text key={index}>{part.text}</Text>
                )
              )}
            </Text>
          </>
        )}

        {slots.length === 1 && (
          <Pressable
            accessibilityLabel={
              slots[0].failed
                ? 'Photo failed to load. Retry.'
                : isGif
                  ? 'Open animated GIF'
                  : slots[0].uri
                    ? 'Open photo'
                    : 'Photo is loading'
            }
            onPress={() => {
              if (slots[0].failed) {
                onRetryPhoto?.(0);
                return;
              }
              if (slots[0].uri) {
                onOpenPhoto?.(0);
              }
            }}
            onLongPress={handleLongPress}
            delayLongPress={BUKLOD_LONG_PRESS_MS}
            style={[
              styles.inlineMediaPress,
              mediaOnly && { marginTop: 0 },
              { width: frame.width, height: frame.height },
            ]}
          >
            {slots[0].uri && !slots[0].failed ? (
              <ExpoImage
                source={{ uri: slots[0].uri, cacheKey: slots[0].cacheKey }}
                cachePolicy="disk"
                style={styles.inlineMedia}
                contentFit="contain"
                onLoad={({ source }) => {
                  const uri = slots[0].uri;
                  if (!uri || !source.width || !source.height) return;
                  const nextAspect = source.width / source.height;
                  if (!Number.isFinite(nextAspect) || nextAspect <= 0) return;
                  setPhotoDimensions(previous => previous?.uri === uri && previous.aspect === nextAspect
                    ? previous : { uri, aspect: nextAspect });
                }}
                transition={120}
                onError={() => onRetryPhoto?.(0)}
              />
            ) : (
              <View style={styles.mediaFallback}>
                {slots[0].failed ? (
                  <Text style={styles.mediaFallbackText}>
                    Tap to retry
                  </Text>
                ) : (
                  <ActivityIndicator color="#ffffff" />
                )}
              </View>
            )}
            {isGif && slots[0].uri && !slots[0].failed && (
              <View style={styles.gifBadge}>
                <Text style={styles.gifBadgeText}>GIF</Text>
              </View>
            )}
          </Pressable>
        )}

        {slots.length > 1 && (
          <View style={[styles.collage, mediaOnly && { marginTop: 0 }, { width: frame.width }]}>
            {slots.slice(0, 4).map((slot, index) => {
              const tile = collageTiles[index] ?? collageTiles[0];
              return renderSlot(slot, index, tile.width, tile.height);
            })}
          </View>
        )}

        {!!fileName && (
          <Pressable
            accessibilityLabel="Open attachment"
            onPress={onOpenFile}
            onLongPress={handleLongPress}
            delayLongPress={BUKLOD_LONG_PRESS_MS}
            style={[
              styles.fileChip,
              own && styles.fileChipOwn,
            ]}
          >
            <MaterialCommunityIcons
              name="paperclip"
              size={18}
              color={
                own
                  ? theme.textOnSentBubble
                  : theme.accent
              }
            />
            <View style={{ flex: 1 }}>
              <Text
                numberOfLines={2}
                ellipsizeMode="middle"
                style={[
                  styles.fileName,
                  own && styles.fileNameOwn,
                ]}
              >
                {fileName}
              </Text>
              {!!fileSizeLabel && (
                <Text
                  style={[
                    styles.fileSize,
                    own && styles.fileSizeOwn,
                  ]}
                >
                  {fileSizeLabel}
                </Text>
              )}
            </View>
          </Pressable>
        )}
          </>
        )}

        {(detailsExpanded || !!deliveryLabel) && (
        <View style={[styles.timeRow, mediaOnly && styles.mediaOnlyMeta]}>
          {detailsExpanded && (
          <Text
            style={[
              styles.time,
              own &&
                !standaloneReaction && !mediaOnly &&
                styles.timeOwn,
            ]}
          >
            {timeLabel}
          </Text>
          )}
          {!!deliveryLabel && (
            <Text
              style={[
                styles.delivery,
                (standaloneReaction || mediaOnly) && styles.deliveryStandalone,
                deliveryNotSent && styles.deliveryNotSent,
              ]}
            >
              {deliveryLabel}
            </Text>
          )}
        </View>
        )}
      </Pressable>

          <ConnectReactionPicker
            own={own}
            stampEmoji={stampEmoji}
            totalReactions={totalReactions}
            pickerOpen={pickerOpen}
            options={reactionOptions}
            onSelect={onReact}
          />
        </View>
      </View>
      {(seen.shown.length > 0 || (own && showSeenReport)) && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            !seenReportAvailable ? 'Seen report unavailable' :
            seen.shown.length === 0 ? 'Open seen report, no readers yet' :
            seen.extra > 0
              ? `Seen by ${seen.shown.length + seen.extra} people`
              : `Seen by ${seen.shown.map(reader => reader.name).join(', ')}`
          }
          onPress={onPressSeenReaders}
          style={[
            styles.seenRow,
            own ? styles.seenRowOwn : styles.seenRowOther,
            showSenderAvatar &&
              (own
                ? styles.bubbleWithAvatarOwn
                : styles.bubbleWithAvatar),
          ]}
        >
          {own && showSeenReport ? (
            <Text style={styles.seenLabel}>
              {seenReportAvailable ? (seen.shown.length + seen.extra > 0 ? `Seen ${seen.shown.length + seen.extra}` : 'Sent · Tap for seen') : 'Seen unavailable'}
            </Text>
          ) : null}
          {seen.shown.map(reader => (
            <View key={reader.userId} style={styles.seenAvatar}>
              <ConnectTappableAvatar
                userId={reader.userId}
                name={reader.name}
                uri={reader.avatarUrl}
                size={22}
                onPress={onPressSeenReaders}
              />
            </View>
          ))}
          {seen.extra > 0 && (
            <View style={styles.seenExtra}>
              <Text style={styles.seenExtraText}>+{seen.extra}</Text>
            </View>
          )}
          {latestReadTime && seen.shown.length > 0 ? (
            <Text style={styles.seenTime} accessibilityLabel={`Latest room read at ${latestReadTime}`}>
              {latestReadTime}
            </Text>
          ) : null}
        </Pressable>
      )}
    </View>
  );
}


