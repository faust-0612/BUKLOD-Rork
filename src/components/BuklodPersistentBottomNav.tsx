import React from 'react';

import {
  Alert,
  Keyboard,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  MaterialCommunityIcons,
} from '@expo/vector-icons';

import {
  usePathname,
} from 'expo-router';

import BuklodPressable from '@/components/BuklodPressable';
import {isGenesisPreviewBuild} from '@/features/season2/genesis/genesisContract';
import {
  buklodInstantNavigate,
} from '@/lib/buklodInstantNavigation';
import { rememberBuklodRoute } from '@/lib/buklodRouteDiagnostics';
import { beginDashboardNavigation, currentDashboardNavigation, finishDashboardNavigation } from '@/lib/buklodDashboardNavigationTiming';

import {
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import {
  useAuth,
} from '@/providers/AuthProvider';

import {
  useBuklodScope,
} from '@/providers/BuklodScopeProvider';

import {
  useBuklodTheme,
} from '@/providers/BuklodThemeProvider';

import {
  normalizeBuklodPathname,
  shouldShowBuklodPublicBottomNav,
} from '@/lib/buklodSafeArea';

/* PATCH_167I_R2_PROFILE_SLOT_TO_NOTIFICATIONS */

type NavKey = 'home' | 'cluster' | 'community' | 'connect' | 'profile';
type NavItem = {
  key: NavKey;
  route: '/hub' | '/clusters' | '/buklod' | '/messages' | '/me';
  icon: 'home-variant-outline' | 'account-group-outline' | 'forum-outline' | 'message-outline' | 'account-outline';
  label: string;
};
const BASE_ITEMS: NavItem[] = [
  { key: 'home', route: '/hub', icon: 'home-variant-outline', label: 'Home' },
  { key: 'cluster', route: '/clusters', icon: 'account-group-outline', label: 'Cluster' },
  { key: 'community', route: '/buklod', icon: 'forum-outline', label: 'Wall' },
  { key: 'connect', route: '/messages', icon: 'message-outline', label: 'Connect' },
  { key: 'profile', route: '/me', icon: 'account-outline', label: 'Profile' },
];

function routeKey(pathname: string): NavKey | null {
  if (pathname === '/hub') return 'home';
  if (pathname === '/clusters') return 'cluster';
  if (pathname === '/buklod' || pathname.startsWith('/post/')) return 'community';
  if (pathname === '/messages' || pathname.startsWith('/messages/')) return 'connect';
  if (pathname === '/me') return 'profile';
  return null;
}
function isOnGlobalNavDestination(pathname: string, route: NavItem['route']) {
  return pathname === route;
}

export default function
BuklodPersistentBottomNav() {
  /* PATCH_167K_HIDE_NAV_ON_KEYBOARD */
  const [keyboardVisible, setKeyboardVisible] =
    React.useState(false);
  const [navigationSequence, setNavigationSequence] = React.useState(0);
  const [pendingRoute, setPendingRoute] =
    React.useState<
      NavItem['route'] | null
    >(null);

  React.useEffect(() => {
    const showSubscription =
      Keyboard.addListener(
        'keyboardDidShow',
        () => {
          setKeyboardVisible(true);
        }
      );

    const hideSubscription =
      Keyboard.addListener(
        'keyboardDidHide',
        () => {
          setKeyboardVisible(false);
        }
      );

    return () => {
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, []);
  const pathname =
    usePathname();

  const normalizedPath =
    normalizeBuklodPathname(pathname);

  React.useEffect(() => {
    if (
      pendingRoute &&
      isOnGlobalNavDestination(
        normalizedPath,
        pendingRoute
      )
    ) {
      setPendingRoute(null);
    }
  }, [
    normalizedPath,
    pendingRoute,
  ]);

  // Measure a committed route plus two animation frames, not a network response.
  // The sample is a JS paint proxy, not physical frame timing.
  React.useEffect(() => {
    if (!navigationSequence) return;
    const id = currentDashboardNavigation(normalizedPath);
    if (id !== navigationSequence) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => finishDashboardNavigation(id, 'route-frame'));
    });
    return () => { cancelAnimationFrame(first); if (second) cancelAnimationFrame(second); };
  }, [normalizedPath, navigationSequence]);

  React.useEffect(() => {
    if (!navigationSequence) return;
    const timer = setTimeout(() => {
      finishDashboardNavigation(navigationSequence, 'timeout');
      setPendingRoute(null);
    }, 8000);
    return () => clearTimeout(timer);
  }, [navigationSequence]);

  const insets =
    useSafeAreaInsets();

  const {
    session,
    profile,
  } =
    useAuth();

  const {
    activeScope,
    scopes,
    selectScope,
  } =
    useBuklodScope();

  const { theme } = useBuklodTheme();

  // Season 2 uses the owner-approved five-slot order. Season 1 keeps its original order.
  const genesisNav = isGenesisPreviewBuild();
  const items = genesisNav
    ? [BASE_ITEMS[0],BASE_ITEMS[2],BASE_ITEMS[3],BASE_ITEMS[1],BASE_ITEMS[4]]
    : BASE_ITEMS;

  /*
   * PATCH_172E_GLOBAL_BOTTOM_NAV
   *
   * Bottom navigation always means the user's global/personal
   * BUKLOD environment. If the active scope is a parent Organization
   * or child Organization/Sub-organization, leave it first by
   * restoring Public, then open the normal destination.
   *
   * Scoped Organization navigation stays in the TOP bar.
   */
  const navigationInFlight = React.useRef(false);
  const lastRequestedRoute = React.useRef<NavItem['route'] | null>(null);
  const openGlobalDestination = async (route: NavItem['route']) => {
    // A new tap supersedes any older request, even during a scope transition.
    // Keep global navigation behind the authorized Public scope switch.
    lastRequestedRoute.current = route;
    if (navigationInFlight.current) {
      setPendingRoute(route);
      return;
    }
    const needsScopeReset = activeScope?.scope_type === 'ORGANIZATION' || activeScope?.scope_type === 'CLUSTER';
    // A global destination cannot be skipped when a scope reset is still needed.
    if (isOnGlobalNavDestination(normalizedPath, route) && !needsScopeReset) {
      setPendingRoute(null);
      return;
    }
    navigationInFlight.current = true;
    setPendingRoute(route);
    try {
      if (needsScopeReset) {
        const publicScope = scopes.find(scope => scope.scope_type === 'PUBLIC');
        if (!publicScope) throw new Error('Hindi pa ma-load ang Public community. Subukang muli.');
        // selectScope applies the local scope immediately; server persistence is non-blocking.
        await selectScope(publicScope.scope_id);
      }
      buklodInstantNavigate(lastRequestedRoute.current ?? route);
    } catch (error) {
      setPendingRoute(null);
      Alert.alert('Hindi mabuksan', error instanceof Error ? error.message : 'Subukang muli.');
    } finally {
      navigationInFlight.current = false;
      lastRequestedRoute.current = null;
    }
  };

  if (
    keyboardVisible ||
    !session ||
    !profile ||
    !shouldShowBuklodPublicBottomNav(pathname)
  ) {
    return null;
  }
  /*
   * Global bottom nav stays visible in Cluster. Tapping it restores
   * Public and opens the personal BUKLOD destination.
   */
  /* PATCH_173A_R4_GATE_NAV_HIDE */
  if (
    normalizedPath === '/privacy' ||
    normalizedPath.startsWith('/privacy/') ||
    normalizedPath === '/delete-account' ||
    normalizedPath.startsWith('/delete-account/')
  ) {
    return null;
  }

  const active =
    pendingRoute
      ? routeKey(pendingRoute)
      : routeKey(normalizedPath);

  /* PATCH_177A_R5_VERIFIED_MODERN_NAV */
  return (
    <View
      style={[
        styles.shell,
        {
          paddingBottom:
            Math.max(
              insets.bottom,
              7
            ),
          backgroundColor: theme.navBackground,
          borderTopColor: theme.navBorder,
          shadowColor: theme.navShadow,
        },
      ]}
    >
      {items.map(item => {
        const displayLabel = genesisNav && item.key === 'community' ? 'Community' : item.label;
        const selected =
          active === item.key;

        return (
          <BuklodPressable
            key={item.key}
            accessibilityRole="button"
            accessibilityLabel={displayLabel}
            accessibilityHint={`Open ${displayLabel}`}
            instant
            microMotion="none"
            onPress={() => {
              // Capture the attempted route before React can render the destination.
              rememberBuklodRoute(item.route);
              if (normalizedPath !== item.route || activeScope?.scope_type === 'ORGANIZATION' || activeScope?.scope_type === 'CLUSTER') {
                setNavigationSequence(beginDashboardNavigation(item.route));
              }
              void openGlobalDestination(item.route);
            }}
            style={({ pressed }) => [
              styles.item,
              pressed &&
                styles.itemPressed,
            ]}
            android_ripple={{
              color: 'transparent',
            }}
          >
            <View
              style={[
                styles.capsule,
                selected && {
                  backgroundColor: theme.navActive,
                },
              ]}
            >
              <MaterialCommunityIcons
                name={item.icon}
                size={
                  selected
                    ? 25
                    : 26
                }
                color={
                  selected
                    ? theme.navIconActive
                    : theme.navIconInactive
                }
              />


            </View>
            <Text allowFontScaling numberOfLines={2} style={{ fontSize: 12, lineHeight: 16, textAlign: 'center', color: selected ? theme.navIconActive : theme.navIconInactive }}>{displayLabel}</Text>
          </BuklodPressable>
        );
      })}
    </View>
  );
}

const styles =
  StyleSheet.create({
    shell: {
      minHeight: 61,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-around',
      paddingTop: 6,
      paddingHorizontal: 7,
      borderTopWidth:
        StyleSheet.hairlineWidth,
      shadowOffset: {
        width: 0,
        height: -2,
      },
      shadowOpacity: 0.045,
      shadowRadius: 7,
      elevation: 7,
    },

    item: {
      flex: 1,
      minHeight: 48,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 2,
    },

    itemPressed: {
      opacity: 0.82,
    },

    capsule: {
      position: 'relative',
      minWidth: 48,
      height: 40,
      borderRadius: 20,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 10,
    },

    badge: {
      position: 'absolute',
      right: -4,
      top: -5,
      minWidth: 18,
      height: 18,
      paddingHorizontal: 4,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
    },

    badgeText: {
      color: '#FFFFFF',
      fontSize: 8,
      lineHeight: 10,
      fontWeight: '900',
    },
  });
