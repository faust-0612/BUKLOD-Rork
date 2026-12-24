import { buklodDashboardRoute, isBuklodDashboardScrollCompact, subscribeBuklodDashboardScroll } from '@/lib/buklodDashboardScroll';
import BuklodDashboardContextBar from '@/components/BuklodDashboardContextBar';
import { GENESIS_IDENTITY, GENESIS_PALETTE, isGenesisPreviewBuild } from '@/features/season2/genesis/genesisContract';
import BuklodDashboardAdWarmup from '@/components/BuklodDashboardAdWarmup';
import BuklodAndroidDashboardTabs from '@/components/BuklodAndroidDashboardTabs';
import BuklodHeaderSponsor from '@/components/BuklodHeaderSponsor';
import BuklodNavigationSideMenu from '@/components/BuklodNavigationSideMenu';
import {
  Redirect,
  Stack,
  router,
  usePathname,
} from 'expo-router';
import React, {
  useEffect,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  StatusBar,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBuklodTheme } from '@/providers/BuklodThemeProvider';

import { useAuth } from '@/providers/AuthProvider';
import { useBuklodScope } from '@/providers/BuklodScopeProvider';
import { useNotifications } from '@/providers/NotificationProvider';
import { useCompliance } from '@/providers/ComplianceProvider';
import { useRuntimeConfig } from '@/providers/RuntimeConfigProvider';
import { isBuklodScopedWorkspacePath, normalizeBuklodPathname } from '@/lib/buklodSafeArea';
import {
  BUKLOD_DESKTOP_PUBLIC_FEED_MAX_WIDTH,
  shouldUseBuklodDesktopPublicFeed,
  shouldUseBuklodPublicDesktopShell,
} from '@/lib/buklodWebResponsivePolicy';
import { buildScopedWorkspacePath, isManagedCommunityScope } from '@/lib/buklodScopeRoute';

/*
 * BUKLOD_PUBLIC_CANONICAL_LANDING_R23
 *
 * When the tab group itself is restored (for example after an OTA reload),
 * Community Wall must be the first route instead of the retired Public Home.
 * Organization/Cluster workspaces remain route-owned by /scope.
 */
export const unstable_settings = isGenesisPreviewBuild()
  ? { initialRouteName: 'hub' }
  : { initialRouteName: 'buklod' };

function SwipeDashboardHeader() {
  const pathname =
    usePathname();

  const insets =
    useSafeAreaInsets();
  // The restored header owns the device status bar, including the Android
  // cutout case where the safe-area provider briefly returns zero on OTA boot.
  // Keep the normal production header inset unchanged.
  const genesisPreview = isGenesisPreviewBuild();
  const headerTopInset = genesisPreview && Platform.OS === 'android'
    ? Math.max(insets.top, StatusBar.currentHeight ?? 0)
    : insets.top;
  const { width: headerWidth, fontScale: headerFontScale } = useWindowDimensions();
  const showTagline = headerWidth >= 460 && headerFontScale <= 1.25;
  const { theme, paletteId } = useBuklodTheme();
  const genesisLight = genesisPreview && paletteId === 'cloudWhite';
  const headerForeground = genesisLight ? theme.textPrimary : '#FFFFFF';
  const { unreadCount, refreshUnread } = useNotifications();
  const [navigationMenuOpen, setNavigationMenuOpen] = useState(false);
  const route = buklodDashboardRoute(pathname);
  const [scrollCompact, setScrollCompact] = useState(() => isBuklodDashboardScrollCompact(route));
  useEffect(() => {
    setScrollCompact(isBuklodDashboardScrollCompact(route));
    return subscribeBuklodDashboardScroll((r, compact) => {
      if (r === route) setScrollCompact(compact);
    });
  }, [route]);
  const publicMinimal =
    !isBuklodScopedWorkspacePath(pathname);
  const badgeText =
    unreadCount > 99
      ? '99+'
      : String(unreadCount);

  useEffect(() => {
    if (publicMinimal) {
      void refreshUnread();
    }
  }, [publicMinimal, refreshUnread]);

  let title = 'Buklod';

  let placement:
    | 'home'
    | 'messages'
    | 'learn'
    | 'community'
    | 'me'
    | null = null;

  if (
    pathname === '/home' ||
    pathname.startsWith('/home/') ||
    pathname === '/hub'
  ) {
    title = 'Buklod';
    placement = 'home';
  } else if (
    pathname === '/messages' ||
    pathname.startsWith('/messages/')
  ) {
    title = 'Buklod';
    placement = null;
  } else if (
    pathname === '/learn' ||
    pathname.startsWith('/learn/')
  ) {
    title = 'Buklod';
    placement = 'learn';
  } else if (
    pathname === '/buklod' ||
    pathname.startsWith('/buklod/')
  ) {
    title = 'Buklod';
    placement = 'community';
  } else if (
    pathname === '/prayer' ||
    pathname.startsWith('/prayer/')
  ) {
    title = 'Buklod';
  } else if (
    pathname === '/me' ||
    pathname.startsWith('/me/')
  ) {
    title = 'Buklod';
  }

  return (
    <>
    <View
      style={{
        paddingTop: headerTopInset,
        minHeight: (scrollCompact ? 48 : 56) + headerTopInset,
        backgroundColor: genesisLight ? theme.headerSurface : genesisPreview ? GENESIS_PALETTE.cosmos : (publicMinimal ? '#0B2048' : theme.headerSurface),
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingLeft: publicMinimal ? 4 : 12,
        borderBottomWidth: 1,
        borderBottomColor: genesisLight ? theme.border : genesisPreview ? GENESIS_PALETTE.line : (publicMinimal ? '#1D3D70' : theme.border),
      }}
    >
      <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 7 }}>
        {publicMinimal && (
          <Pressable accessibilityRole="button" accessibilityLabel="Open navigation menu"
            accessibilityHint="Shows BUKLOD destinations" onPress={() => setNavigationMenuOpen(true)}
            style={({ pressed }) => ({ minWidth: 48, minHeight: 48, borderRadius: 12,
              justifyContent: 'center', alignItems: 'center', opacity: pressed ? 0.75 : 1 })}>
            <MaterialCommunityIcons name="menu" size={26} color={headerForeground} />
          </Pressable>
        )}
        <View
          accessibilityLabel="BUKLOD Green B logo"
          style={{width:scrollCompact?31:35,height:scrollCompact?31:35,
            borderRadius:10,overflow:'hidden',backgroundColor:genesisLight?theme.headerSurface:genesisPreview?GENESIS_PALETTE.cosmos:(publicMinimal?'#0B2048':theme.headerSurface)}}>
          <Image
            source={require('../../../assets/release/buklod-main-canonical.png')}
            resizeMode="contain"
            // Crop the existing full app icon to its Green B mark: the separate
            // header title already supplies the BUKLOD wordmark.
            style={{position:'absolute',width:scrollCompact?55:59,
              height:scrollCompact?55:59,left:scrollCompact?-12:-12,
              top:scrollCompact?-6:-6}}
          />
        </View>
        <View style={{flex:1,minWidth:0}}>
          <Text numberOfLines={1} style={{color:genesisLight?theme.textPrimary:genesisPreview?GENESIS_PALETTE.textOnDark:(publicMinimal?'#FFFFFF':theme.accent),fontSize:scrollCompact?19:21,
            lineHeight:scrollCompact?26:29,fontWeight:'900'}}>{title}</Text>
          {genesisPreview ? (
            <Text accessibilityLabel={GENESIS_IDENTITY.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}
              style={{color:genesisLight?theme.warning:GENESIS_PALETTE.goldLight,fontSize:9,lineHeight:12,fontWeight:'900',letterSpacing:0.2}}>
              {GENESIS_IDENTITY.title}
            </Text>
          ) : !scrollCompact && showTagline ? <Text numberOfLines={1} style={{color:publicMinimal?'#D6E5FF':theme.textMuted,fontSize:10,
            fontWeight:'800',letterSpacing:0.8}}>KOMUNIDAD · KAIBIGAN · PAGLAGO</Text> : null}
        </View>
      </View>

      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 2,
          paddingRight: 4,
        }}
      >
        {placement ? (
          <BuklodHeaderSponsor
            placement={placement}
          />
        ) : (
          <View style={{ width: 12 }} />
        )}

        {publicMinimal ? (
          <>
            <Pressable accessibilityRole="button" accessibilityLabel="Find a BUKLOD feature"
              accessibilityHint="Search BUKLOD features and see suggestions" onPress={() => router.push('/feature-search' as any)}
              style={({ pressed }) => ({ minWidth: 46, minHeight: 48, borderRadius: 13,
                alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.72 : 1 })}>
              <MaterialCommunityIcons name="magnify" size={25} color={headerForeground} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                unreadCount > 0
                  ? `Notifications, ${unreadCount} unread`
                  : 'Notifications'
              }
              accessibilityHint="Opens the BUKLOD Notification Center"
              hitSlop={8}
              onPress={() =>
                router.push(
                  '/notifications' as any
                )
              }
              style={({ pressed }) => ({
                position: 'relative',
                width: 46,
                height: 48,
                borderRadius: 14,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: pressed ? (genesisLight ? theme.accentSoft : 'rgba(255,255,255,0.14)') : 'transparent',
                opacity: pressed ? 0.72 : 1,
              })}
            >
              <MaterialCommunityIcons
                name="bell-outline"
                size={23}
                color={headerForeground}
              />

              {unreadCount > 0 ? (
                <View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    right: -4,
                    top: -5,
                    minWidth: 18,
                    height: 18,
                    paddingHorizontal: 4,
                    borderRadius: 10,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: theme.danger,
                    borderWidth: 2,
                    borderColor: genesisLight ? theme.headerSurface : '#0B2048',
                  }}
                >
                  <Text
                    style={{
                      color: '#FFFFFF',
                      fontSize: 8,
                      lineHeight: 10,
                      fontWeight: '900',
                    }}
                  >
                    {badgeText}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          </>
        ) : null}
      </View>
    </View>
    <BuklodNavigationSideMenu visible={navigationMenuOpen} onClose={() => setNavigationMenuOpen(false)} />
    </>
  );
}

export default function TabsLayout() {
  const { theme } = useBuklodTheme();
  const pathname = usePathname();
  const { width } = useWindowDimensions();
  const { activeScope } = useBuklodScope();
  const showPrayer = Boolean(
    activeScope?.show_faith_content
  );

  const {
    session,
    loading,
    profile,
    membershipState,
  } = useAuth();
  const {
    requiresAcceptance,
  } = useCompliance();
  const {
    config,
  } = useRuntimeConfig();

  /*
   * BUKLOD_OFFLINE_RUNTIME_R1
   *
   * A full-screen boot indicator is reserved for the one state where BUKLOD
   * has no usable local identity yet. Runtime/compliance refreshes continue
   * behind the cached shell instead of blocking the entire tab workspace.
   */
  if (loading && !session) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.canvas,
        }}
      >
        <ActivityIndicator color={theme.accent} />
      </View>
    );
  }
  if (!session) {
    return <Redirect href="/(auth)/login" />;
  }
  if (config?.maintenance_mode) {
    return <Redirect href="/system/maintenance" />;
  }
  if (config?.update_required) {
    return <Redirect href="/system/update-required" />;
  }
  if (
    config?.pilot_access_required &&
    !config?.pilot_access_granted
  ) {
    return <Redirect href="/system/pilot-access" />;
  }
  if (requiresAcceptance) {
    return <Redirect href="/privacy/consent" />;
  }

  /*
   * BUKLOD_LEGACY_VERIFICATION_REMOVAL_R22
   * Keep the authenticated tab shell aligned with src/app/index.tsx:
   * account/admin verification is not a global application gate.
   * Organization/Cluster membership and feature permissions stay local to
   * the features that require them. A missing profile still goes to the
   * actionable onboarding/profile-completion flow below.
   */
  if (!profile) {
    if (isGenesisPreviewBuild() && (loading || membershipState === 'loading')) {
      return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.canvas }}>
        <ActivityIndicator color={theme.accent} />
      </View>;
    }
    return <Redirect href="/onboarding" />;
  }

  /*
   * The old /home screen must never render again. Keep this alias so legacy
   * buttons, saved navigation state and OTA history reach one canonical Home.
   * Managed workspaces keep their scope-isolated Home destination.
   */
  if (pathname === '/home') {
    const destination = activeScope && isManagedCommunityScope(activeScope)
      ? buildScopedWorkspacePath('home', activeScope.scope_id)
      : '/(tabs)/hub';
    return <Redirect href={destination as any} />;
  }

  /*
   * Retired PUBLIC routes are compatibility aliases only. If an older OTA,
   * saved navigation state, or deep link restores Public Home/Prayer, send
   * the user to the canonical Community Wall. Do not apply this redirect to
   * Organization/Cluster scopes.
   */
  const publicLegacyRoute =
    activeScope?.scope_type === 'PUBLIC' &&
    (
      pathname === '/prayer' ||
      pathname.startsWith('/prayer/')
    );

  if (publicLegacyRoute) {
    return (
      <Redirect
        href="/(tabs)/buklod"
      />
    );
  }

  const tabSceneStyle = {
    backgroundColor: theme.surface,
    marginHorizontal: Platform.OS === 'web' ? 5 : 0,
    marginVertical: 0,
    borderRadius: Platform.OS === 'web' ? 18 : 0,
    overflow: 'hidden' as const,
  };

  // Public Home/Wall use a centered feed, without faux empty desktop rails.
  // Only the browser can enter this mode; APK/native layout is unchanged.
  const desktopWebShell = Platform.OS === 'web' &&
    shouldUseBuklodPublicDesktopShell(normalizeBuklodPathname(pathname), width);
  const desktopHome =
    Platform.OS === 'web' &&
    shouldUseBuklodDesktopPublicFeed(
      normalizeBuklodPathname(pathname),
      width,
    );

  // The shared dashboard top bar is restored for Genesis native screens.
  // It owns top status-bar clearance; never add a second scene inset.

  // Non-auth Train A: Android reuses frozen dashboard instances; Web/iOS keep Stack.
  // Session, compliance and existing profile checks above remain exactly as main.
  const workspaceStack = Platform.OS === 'android' ? (
    <BuklodAndroidDashboardTabs showPrayer={showPrayer} sceneStyle={tabSceneStyle} />
  ) : (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: 'none',
        freezeOnBlur: true,
        contentStyle: tabSceneStyle,
      }}
    >
      <Stack.Screen name="buklod" />
      <Stack.Screen name="home" />
      <Stack.Screen name="hub" />
      <Stack.Screen name="messages" />
      {showPrayer ? (
        <Stack.Screen name="prayer" />
      ) : null}
      <Stack.Screen name="me" />
      <Stack.Screen name="learn" />
    </Stack>
  );

  /*
   * BUKLOD_DESKTOP_PUBLIC_FEED_SOURCE_R1
   * The public web shell deliberately owns the minimal global navigation;
   * this route layer owns only the Home/Community feed content width.
   *
   * Legacy 3-column placeholders were empty Views, not functional sidebars,
   * and could squeeze or duplicate desktop chrome. The workspace Stack stays
   * mounted exactly once across routes and screen sizes.
   */
  return (
    <View style={{ flex: 1 }}>
      <View
        style={{
          flex: 1,
          backgroundColor: theme.canvas,
        }}
      >
        {!desktopWebShell ? <SwipeDashboardHeader /> : null}

        <View
          style={
            desktopHome
              ? {
                  flex: 1,
                  width: '100%',
                  maxWidth: BUKLOD_DESKTOP_PUBLIC_FEED_MAX_WIDTH,
                  alignSelf: 'center',
                  paddingHorizontal: 18,
                }
              : {
                  flex: 1,
                }
          }
        >
          <View
            key="workspace-center"
            style={{
              flex: 1,
              minWidth: 0,
            }}
          >
            <BuklodDashboardAdWarmup />
            {!isGenesisPreviewBuild() ? <BuklodDashboardContextBar /> : null}
            {workspaceStack}
          </View>
        </View>
      </View>
    </View>
  );
}
