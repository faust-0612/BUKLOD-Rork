import React, {
  useMemo,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Image,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  MaterialCommunityIcons,
} from '@expo/vector-icons';

import {
  connectTypography,
  type ConnectThemeRoles,
} from '@/lib/connectTheme';
import {
  useConnectTheme,
} from '@/providers/ConnectThemeProvider';
import {
  ConnectPressable,
} from '@/components/connect/ConnectPressable';
import {
  ConnectTappableAvatar,
} from '@/components/connect/ConnectTappableAvatar';
import {useBuklodScopePhoto} from '@/hooks/useBuklodScopePhoto';

import { ScopedConnectToolbar } from '@/components/connect/ScopedConnectToolbar';

type Props = {
  onWorkspaceSection?: (section: 'home' | 'community' | 'connect') => void;
  onOpenScopeFiles?: () => void;
  title: string;
  subtitle?: string;
  showSubtitle?: boolean;
  /** When true, renders a compact action row for embedded workspace Connect. */
  compactEmbedded?: boolean;
  paddingTop: number;
  otherUserId?: string | null;
  scopeId?: string | null;
  showDirectCalls?: boolean;
  callStarting?: 'audio' | 'video' | null;
  onBack: () => void;
  onOpenLibrary?: () => void;
  onAudioCall?: () => void;
  onVideoCall?: () => void;
  rightSlot?: React.ReactNode;
  /** Appearance / background controls shown in header actions. */
  appearanceSlot?: React.ReactNode;
};

function createStyles(theme: ConnectThemeRoles) {
  return StyleSheet.create({
    header: {
      paddingHorizontal: 12,
      paddingBottom: 8,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      borderBottomLeftRadius: 24,
      borderBottomRightRadius: 24,
      backgroundColor: theme.headerSurface,
      overflow: 'visible',
      zIndex: 40,
    },
    headerButton: {
      width: 38,
      height: 42,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'transparent',
    },
    callButton: {
      width: 40,
      height: 42,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'transparent',
      zIndex: 20,
      elevation: 20,
    },
    copy: {
      flex: 1,
      minWidth: 0,
    },
    title: {
      ...connectTypography.headerTitle,
      color: theme.textPrimary,
      fontSize: 17,
      lineHeight: 21,
      fontFamily: undefined,
    },
    sub: {
      marginTop: 5,
      ...connectTypography.headerSub,
      color: theme.textSecondary,
      fontSize: 11,
      letterSpacing: 0.7,
    },
    actions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      flexShrink: 0,
      marginLeft: 'auto',
      zIndex: 30,
      elevation: 30,
    },
    disabled: {
      opacity: 0.45,
    },
    compactEmbedded: {
      justifyContent: 'flex-end',
      paddingHorizontal: 12,
      minHeight: 44,
      borderRadius: 0,
      backgroundColor: theme.headerSurface,
    },
    arc: {
      position: 'absolute',
      width: 180,
      height: 150,
      top: -58,
      right: -60,
      borderRadius: 90,
      borderWidth: 1,
      borderColor: theme.border,
    },
    arcGold: {
      right: -72,
      top: -40,
      borderColor: theme.accentMuted,
    },
    menuPopover: {
      position: 'absolute',
      right: 12,
      top: '100%',
      padding: 12,
      minWidth: 150,
      borderRadius: 15,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      elevation: 16,
      zIndex: 90,
    },
    menuLabel: {
      color: theme.textPrimary,
      fontSize: 12,
      fontWeight: '800',
      marginBottom: 7,
    },
  });
}

export function ConnectThreadHeader({
  title,
  subtitle,
  showSubtitle = true,
  compactEmbedded = false,
  onWorkspaceSection,
  onOpenScopeFiles,
  paddingTop,
  otherUserId,
  scopeId,
  showDirectCalls = false,
  callStarting = null,
  onBack,
  onOpenLibrary,
  onAudioCall,
  onVideoCall: _onVideoCall,
  rightSlot,
  appearanceSlot,
}: Props) {
  const { theme } = useConnectTheme();
  const styles = useMemo(
    () => createStyles(theme),
    [theme]
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const scopePhoto=useBuklodScopePhoto(scopeId);

  const callBusy = callStarting !== null;

  if (compactEmbedded && onWorkspaceSection) {
    return <ScopedConnectToolbar onSection={onWorkspaceSection} onSearch={onOpenLibrary} onFiles={onOpenScopeFiles} callSlot={rightSlot} appearanceSlot={appearanceSlot} />;
  }

  if (compactEmbedded) {
    return (
      <View
        style={[
          styles.header,
          styles.compactEmbedded,
          {
            paddingTop,
            minHeight: 44 + paddingTop,
          },
        ]}
      >
        <View style={styles.actions}>
          {onOpenLibrary ? <ConnectPressable accessibilityRole="button" accessibilityLabel="Search and shared media" onPress={onOpenLibrary} style={styles.headerButton}>
            <MaterialCommunityIcons name="magnify" size={22} color={theme.textPrimary} />
          </ConnectPressable> : null}
          {appearanceSlot}
          {rightSlot}
        </View>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.header,
        {
          paddingTop,
          minHeight: 56 + paddingTop,
        },
      ]}
    >
      <View pointerEvents="none" style={styles.arc} />
      <View pointerEvents="none" style={[styles.arc, styles.arcGold]} />
      <ConnectPressable
        accessibilityLabel="Back"
        onPress={onBack}
        style={styles.headerButton}
      >
        <MaterialCommunityIcons
          name="arrow-left"
          size={23}
          color={theme.textPrimary}
        />
      </ConnectPressable>

      {!!otherUserId && (
        <ConnectTappableAvatar
          userId={otherUserId}
          name={title}
          size={46}
          shape="rounded"
        />
      )}

      {!!scopePhoto && <Image source={{uri:scopePhoto}} style={{width:38,height:38,borderRadius:12}} resizeMode="cover"/>}
      <View style={styles.copy}>
        <Text numberOfLines={2} style={styles.title}>
          {title}
        </Text>
        {showSubtitle && !!subtitle && (
          <Text numberOfLines={1} style={styles.sub}>
            {subtitle}
          </Text>
        )}
      </View>

      {onOpenLibrary ? <ConnectPressable accessibilityRole="button" accessibilityLabel="Search and shared media" onPress={onOpenLibrary} style={styles.headerButton}>
            <MaterialCommunityIcons name="magnify" size={22} color={theme.textPrimary} />
          </ConnectPressable> : null}
      {showDirectCalls ? (
        <View style={styles.actions}>
          <ConnectPressable
            accessibilityRole="button"
            accessibilityLabel="Start voice call"
            testID="buklod-direct-audio-call"
            instant
            nested={false}
            hitSlop={8}
            disabled={callBusy || !onAudioCall}
            onPress={onAudioCall}
            style={[
              styles.callButton,
              (callBusy || !onAudioCall) && styles.disabled,
            ]}
          >
            {callStarting === 'audio' ? (
              <ActivityIndicator
                size="small"
                color={theme.textPrimary}
              />
            ) : (
              <MaterialCommunityIcons
                name="phone"
                size={22}
                color={theme.textPrimary}
              />
            )}
          </ConnectPressable>

        </View>
      ) : rightSlot ? (
        <View style={styles.actions}>
          {rightSlot}
        </View>
      ) : null}

      <ConnectPressable
        accessibilityRole="button"
        accessibilityLabel="Conversation options and appearance"
        onPress={() => setMenuOpen(current => !current)}
        style={styles.headerButton}
      >
        <MaterialCommunityIcons name="dots-vertical" size={25} color={theme.textPrimary} />
      </ConnectPressable>
      {menuOpen && !!appearanceSlot && (
        <View style={styles.menuPopover}>
          <Text style={styles.menuLabel}>Chat appearance</Text>
          {appearanceSlot}
        </View>
      )}
    </View>
  );
}

