import { buklodVisual } from '@/lib/buklodVisual';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  ActivityIndicator,
  BackHandler,
  Platform,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  Image,
  View,
} from 'react-native';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import BuklodPortalScrollView from '@/components/BuklodPortalScrollView';
import BuklodFirstViewAd from '@/components/BuklodFirstViewAd';

import {
  ClusterSummary,
  discoverClusters,
  getMyClusters,
  joinCluster,
  respondClusterInvite,
} from '@/lib/buklodClusters';
import { clusterScopeManageRoute } from '@/lib/buklodCluster';
import { enterScopedWorkspace } from '@/lib/buklodScopeRoute';
import { isSubOrganizationScope } from '@/lib/buklodScope';
import { isActiveMembershipStatus, organizationScopeManageRoute } from '@/lib/buklodOrganization';
import { useBuklodScope } from '@/providers/BuklodScopeProvider';
import { useAuth } from '@/providers/AuthProvider';
import { useNetwork } from '@/providers/NetworkProvider';
import {useBuklodScopePhoto} from '@/hooks/useBuklodScopePhoto';
import { getBuklodCardTone, getStableBuklodCardTone, isBuklodDarkPaletteId, type BuklodCardToneName } from '@/lib/buklodCardTones';
import { useBuklodTheme } from '@/providers/BuklodThemeProvider';
import { isGenesisPreviewBuild } from '@/features/season2/genesis/genesisContract';
import { GenesisCosmosBackground } from '@/features/season2/genesis/GenesisVisuals';

import { createClusterOpenHistory, rankOpenedClusters, type ClusterOpenHistory } from '@/lib/buklodClusterOpenHistory';

const clusterOpenHistory = createClusterOpenHistory(AsyncStorage);

import { createClusterOpenHistory, rankOpenedClusters, type ClusterOpenHistory } from '@/lib/buklodClusterOpenHistory';

const clusterOpenHistory = createClusterOpenHistory(AsyncStorage);

function messageOf(error: unknown) {
  if (error && typeof error === 'object' && 'code' in error &&
      (error as { code?: unknown }).code === 'PGRST303') {
    return 'Temporary server authentication delay. Your Cluster information is safe. Please retry shortly.';
  }
  if (
    error &&
    typeof error === 'object' &&
    'message' in error
  ) {
    return String(
      (error as { message?: unknown }).message ||
        'Unknown error'
    );
  }

  return String(error || 'Unknown error');
}


function StatusBadge({
  text,
}: {
  text: string;
}) {
  const { paletteId } = useBuklodTheme();
  const badgeTone = getBuklodCardTone(text.toUpperCase() === 'PRIVATE' ? 'lavender' : 'mint', isBuklodDarkPaletteId(paletteId));
  return (
    <View style={[styles.badge, { backgroundColor: badgeTone.soft }]}>
      <Text style={[styles.badgeText, { color: badgeTone.ink }]}>
        {text}
      </Text>
    </View>
  );
}

function ActionButton({
  title,
  onPress,
  disabled,
  danger,
  outline,
  tone,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
  outline?: boolean;
  tone?: BuklodCardToneName;
}) {
  const { paletteId } = useBuklodTheme();
  const accent = tone ? getBuklodCardTone(tone, isBuklodDarkPaletteId(paletteId)) : null;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionButton,
        outline && styles.actionButtonOutline,
        outline && accent && { backgroundColor: accent.soft, borderColor: accent.action },
        !outline && accent && { backgroundColor: accent.action },
        danger && styles.actionButtonDanger,
        pressed && { opacity: 0.8 },
        disabled && styles.disabled,
      ]}
    >
      <Text
        style={[
          styles.actionText,
          outline && styles.actionTextOutline,
          outline && accent && { color: accent.ink },
        ]}
      >
        {title}
      </Text>
    </Pressable>
  );
}


/** Compact navigation card: title opens an ACTIVE workspace; management is a
 * separate action so tapping Manage cannot accidentally navigate twice. */
function ClusterCard({
  item,
  children,
  onOpen,
}: {
  item: ClusterSummary;
  onOpen?: (id: string) => void;
  children?: React.ReactNode;
}) {
  const { theme, paletteId } = useBuklodTheme();
  const accent = getBuklodCardTone(getStableBuklodCardTone(item.scope_id), isBuklodDarkPaletteId(paletteId));
  const scopePhoto=useBuklodScopePhoto(item.scope_id);
  const canOpen = item.membership_status === 'ACTIVE' && Boolean(onOpen);
  const role = item.is_admin ? 'Admin' : 'Member';
  const status = item.membership_status === 'ACTIVE'
    ? role
    : item.membership_status === 'PENDING'
      ? 'Awaiting approval'
      : item.membership_status === 'INVITED'
        ? 'Invitation received'
        : null;
  return (
    <View style={[styles.card, { backgroundColor: theme.cardSurface, borderColor: theme.border }]}>
      <View pointerEvents="none" style={[styles.cardColorLayer, { backgroundColor: accent.surface, borderColor: accent.border }]} />
      <View pointerEvents="none" style={[styles.cardAccentBar, { backgroundColor: accent.action }]} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={canOpen ? 'Open cluster ' + item.name : 'Cluster ' + item.name}
        accessibilityState={{ disabled: !canOpen }}
        disabled={!canOpen}
        onPress={() => onOpen?.(item.scope_id)}
        style={({ pressed }) => [styles.cardHeadPress, pressed && { opacity: 0.75 }]}
      >
        <View style={[styles.clusterIcon, { backgroundColor: accent.soft }]}>
          {scopePhoto?<Image source={{uri:scopePhoto}} style={styles.clusterIconPhoto} resizeMode="cover"/>:
            <MaterialCommunityIcons name="account-group-outline" size={23} color={accent.ink} />}
        </View>
        <View style={styles.cardBody}>
          <Text allowFontScaling numberOfLines={2} style={[styles.cardTitle, { color: theme.textPrimary }]}>{item.name}</Text>
          <Text allowFontScaling numberOfLines={1} style={[styles.cardMeta, { color: theme.textSecondary }]}>
            {item.category || 'Community Cluster'} · {Number(item.member_count || 0).toLocaleString()} members
          </Text>
        </View>
        <View style={styles.cardRight}>
          <StatusBadge text={item.visibility.replace('_', ' ')} />
          {canOpen ? <MaterialCommunityIcons name="chevron-right" size={21} color="#61756B" /> : null}
        </View>
      </Pressable>
      {item.description ? (
        <Text allowFontScaling numberOfLines={1} style={[styles.description, { color: theme.textSecondary }]}>{item.description}</Text>
      ) : null}
      {(status || children) ? (
        <View style={styles.cardBottom}>
          {status ? (
            <View style={styles.roleRow}>
              <View style={[
                styles.statusDot,
                { backgroundColor: item.membership_status === 'ACTIVE' ? '#269766' : '#D29443' },
              ]}/>
              <Text style={[styles.membership, { color: accent.ink }]}>{status}</Text>
            </View>
          ) : <View style={styles.roleRow}/>}
          {children ? <View style={styles.actions}>{children}</View> : null}
        </View>
      ) : null}
    </View>
  );
}

function DashboardMetric({
  count,
  title,
  icon,
  onPress,
  selected,
}: {
  count: number;
  title: string;
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  onPress: () => void;
  selected?: boolean;
}) {
  const { theme } = useBuklodTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title + ': ' + count + ', open section'}
      accessibilityState={{ selected: Boolean(selected) }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.metricTile,
        selected && styles.metricTileActive,
        !selected && { backgroundColor: theme.cardSurface, borderColor: theme.border },
        pressed && { opacity: 0.75 },
      ]}
    >
      <MaterialCommunityIcons name={icon} size={18}
        color={selected ? '#F0FFF6' : theme.accent} />
      <View style={styles.metricTextColumn}>
        <Text style={[styles.metricCount, { color: theme.textPrimary }, selected && styles.metricTextActive]}>{count}</Text>
        <Text style={[styles.metricTitle, { color: theme.textSecondary }, selected && styles.metricTextActive]}>{title}</Text>
      </View>
    </Pressable>
  );
}

type ClusterDirectorySection = 'mine' | 'organizations' | 'suborganizations' | 'discover' | 'invitations' | 'pending';

// Session-memory cache: never persist private membership across app restarts.
// A successful mutation invalidates it before any follow-up read.
const CLUSTER_CACHE_TTL_MS = 60_000;
type ClusterMemory = {
  owner: string;
  mine: ClusterSummary[] | null;
  found: ClusterSummary[] | null;
  query: string;
  foundAt: number;
  at: number;
};

function emptyClusterMemory(owner: string): ClusterMemory {
  return { owner, mine: null, found: null, query: '', foundAt: 0, at: 0 };
}

let clusterMemory = emptyClusterMemory('');

export default function ClustersScreen() {
  const { user } = useAuth();
  const owner = user?.id ?? '';
  // Do not reset same-user data on token refresh or repeated SIGNED_IN.
  // Account change remounts screen and immediately discards prior-user cache.
  if (clusterMemory.owner !== owner) {
    clusterMemory = emptyClusterMemory(owner);
  }
  return <ClusterDirectory key={owner || 'signed-out'} owner={owner} />;
}

function ClusterDirectory({ owner }: { owner: string }) {
  const { theme } = useBuklodTheme();
  const genesisClusterCanvas = isGenesisPreviewBuild();
  const [clusterFocused, setClusterFocused] = useState(false);
  useFocusEffect(useCallback(() => {
    setClusterFocused(true);
    return () => setClusterFocused(false);
  }, []));
  useFocusEffect(useCallback(() => {
    if (Platform.OS !== 'android') return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      router.replace('/(tabs)/buklod' as any);
      return true;
    });
    return () => listener.remove();
  }, []));
  const { selectScope, scopes, loading: scopesLoading, error: scopesError, refresh: refreshScopes } = useBuklodScope();
  const { online } = useNetwork();
  const [openHistory, setOpenHistory] = useState<ClusterOpenHistory>({});
  const opening = useRef(false);
  useFocusEffect(useCallback(() => {
    if (!owner) return;
    let focused = true;
    void clusterOpenHistory.load(owner).then(history => {
      if (focused) setOpenHistory(history);
    }).catch(() => {});
    return () => { focused = false; };
  }, [owner]));

  const openCluster = useCallback((id: string) => {
    if (!owner || opening.current || clusterMemory.owner !== owner) return;
    opening.current = true;
    void enterScopedWorkspace(selectScope, id, { section: 'home', navigation: 'replace' })
      .then(() => {
        void clusterOpenHistory.record(owner, id).catch(() => {});
      })
      .catch(error => {
        if (clusterMemory.owner === owner) Alert.alert('Cluster Home', messageOf(error));
      })
      .finally(() => { opening.current = false; });
  }, [owner, selectScope]);
  // Profile and Cluster tab share this already account-isolated scope snapshot.
  // It is a display-only fallback; server authorization still controls actions.
  const savedScopeClusters = useMemo<ClusterSummary[]>(() => scopes
    .filter(scope => scope.scope_type === 'CLUSTER' && scope.membership_status === 'ACTIVE')
    .map(scope => ({
      scope_id: scope.scope_id,
      name: scope.name || 'Cluster',
      description: null,
      category: null,
      visibility: scope.visibility === 'PRIVATE' || scope.visibility === 'INVITE_ONLY'
        ? scope.visibility : 'PUBLIC',
      scope_status: scope.scope_status || 'ACTIVE',
      membership_status: 'ACTIVE',
      is_admin: Boolean(scope.is_admin),
      member_count: Number(scope.member_count ?? 0),
    })), [scopes]);

  const [myClusters, setMyClusters] =
    useState<ClusterSummary[]>(clusterMemory.mine ?? []);

  const [discover, setDiscover] =
    useState<ClusterSummary[]>(clusterMemory.query === '' ? clusterMemory.found ?? [] : []);

  const [query, setQuery] = useState('');
  const [section, setSection] = useState<ClusterDirectorySection>('mine');
  const [myQuery, setMyQuery] = useState('');
  const [orgQuery, setOrgQuery] = useState('');
  const [subOrgQuery, setSubOrgQuery] = useState('');
  const [orgRefreshing, setOrgRefreshing] = useState(false);
  const organizationRefreshInFlight = useRef(false);
  const [showAllMyClusters, setShowAllMyClusters] = useState(false);
  const [showAllSuggested, setShowAllSuggested] = useState(false);

  const [loading, setLoading] =
    useState(clusterMemory.mine === null && clusterMemory.found === null);

  const [refreshing, setRefreshing] =
    useState(false);

  const [busyId, setBusyId] =
    useState<string | null>(null);

  const [searching, setSearching] =
    useState(false);
  const [loadError, setLoadError] = useState('');

  const firstLoad = useRef(clusterMemory.mine === null && clusterMemory.found === null);
  const searchRequest = useRef(0);

  const exploring = section === 'discover';
  const load = useCallback(
    async (
      searchValue: string = query,
      refresh = false
    ) => {
      const requestId = searchRequest.current + 1;
      searchRequest.current = requestId;
      if (!owner || clusterMemory.owner !== owner) {
        setMyClusters([]);
        setDiscover([]);
        setLoading(false);
        setRefreshing(false);
        setSearching(false);
        return;
      }

      if (!online) {
        setLoading(false);
        setRefreshing(false);
        setSearching(false);
        return;
      }
      setLoadError('');
      if (refresh) {
        clusterMemory.at = 0;
        clusterMemory.foundAt = 0;
        setRefreshing(true);
      } else if (firstLoad.current) {
        setLoading(true);
      } else {
        setSearching(true);
      }

      try {
        // A slow discovery request must not hide the user's own clusters.
        // Preserve the last successful results for either independent read.
        const [mine, found] = await Promise.allSettled([
          !refresh && clusterMemory.mine && Date.now() - clusterMemory.at < CLUSTER_CACHE_TTL_MS
            ? null : getMyClusters(),
          exploring ? discoverClusters(searchValue) : null,
        ]);

        if (requestId !== searchRequest.current || clusterMemory.owner !== owner) {
          return;
        }

        if (mine.status === 'fulfilled' && mine.value !== null) {
          clusterMemory.at = Date.now();
          setMyClusters(mine.value);
          clusterMemory.mine = mine.value;
        }
        if (found.status === 'fulfilled' && found.value !== null) {
          setDiscover(found.value);
          if (!searchValue.trim()) {
            clusterMemory.found = found.value;
            clusterMemory.foundAt = Date.now();
            clusterMemory.query = '';
          }
        }
        if (mine.status === 'rejected' || found.status === 'rejected') {
          const failed = mine.status === 'rejected' ? mine.reason : found.status === 'rejected' ? found.reason : null;
          setLoadError('Some Cluster information could not load. Previous results are retained. ' + messageOf(failed));
        }
      } catch (error) {
        if (requestId !== searchRequest.current || clusterMemory.owner !== owner) {
          return;
        }

        setLoadError(messageOf(error));
      } finally {
        if (requestId === searchRequest.current && clusterMemory.owner === owner) {
          firstLoad.current = false;
          setLoading(false);
          setSearching(false);
          setRefreshing(false);
        }
      }
    },
    [query, owner, online, exploring]
  );

  useEffect(() => {
    const delay = exploring && query.trim() ? 180 : 0;
    const timer = setTimeout(() => {
      if (!owner || clusterMemory.owner !== owner) return;
      const now = Date.now();
      if (clusterMemory.mine && now - clusterMemory.at < CLUSTER_CACHE_TTL_MS) {
        if (!exploring) return;
        if (!query.trim() && clusterMemory.found && now - clusterMemory.foundAt < CLUSTER_CACHE_TTL_MS) {
          setDiscover(clusterMemory.found);
          return;
        }
      }
      void load(query);
    }, delay);

    return () => {
      clearTimeout(timer);
      searchRequest.current++;
      setSearching(false);
      setRefreshing(false);
    };
  }, [load, query, owner, exploring]);

  const usingSavedClusters = !online || Boolean(loadError) || loading;
  const visibleMyClusters = useMemo(() => usingSavedClusters
    ? Array.from(new Map([...savedScopeClusters, ...myClusters]
        .map(item => [item.scope_id, item] as const)).values())
    : myClusters, [usingSavedClusters, savedScopeClusters, myClusters]);

  const activeClusters = useMemo(
    () => rankOpenedClusters(
      visibleMyClusters.filter(item => item.membership_status === 'ACTIVE'),
      openHistory
    ),
    [visibleMyClusters, openHistory]
  );

  const invitations = useMemo(
    () =>
      visibleMyClusters.filter(
        (item) =>
          item.membership_status ===
          'INVITED'
      ),
    [visibleMyClusters]
  );

  const pending = useMemo(
    () =>
      visibleMyClusters.filter(
        (item) =>
          item.membership_status ===
          'PENDING'
      ),
    [visibleMyClusters]
  );


  const filteredMyClusters = useMemo(() => {
    const search = myQuery.trim().toLocaleLowerCase();
    if (!search) return activeClusters;
    return activeClusters.filter(item =>
      (item.name + ' ' + (item.category || '') + ' ' + (item.description || ''))
        .toLocaleLowerCase().includes(search)
    );
  }, [activeClusters, myQuery]);

  const discoverableClusters = useMemo(() =>
    discover.filter(item =>
      !['ACTIVE','PENDING','INVITED'].includes(String(item.membership_status ?? ''))
    ), [discover]);
  const visibleSuggested = showAllSuggested || query.trim()
    ? discoverableClusters.slice(0, 20)
    : discoverableClusters.slice(0, 6);

  // Reuse the account-isolated provider; never enumerate private scopes or broaden access.
  const joinedOrganizations = useMemo(() => {
    if (!owner) return [];
    return scopes.filter(scope =>
      scope.scope_type === 'ORGANIZATION' &&
      isActiveMembershipStatus(scope.membership_status) &&
      !['DELETED', 'ARCHIVED', 'SUSPENDED', 'INACTIVE'].includes(String(scope.scope_status ?? '').toUpperCase())
    ).sort((a, b) => a.name.localeCompare(b.name));
  }, [owner, scopes]);
  const roots = useMemo(() => joinedOrganizations.filter(scope => !isSubOrganizationScope(scope)), [joinedOrganizations]);
  const subOrganizations = useMemo(() => joinedOrganizations.filter(isSubOrganizationScope), [joinedOrganizations]);
  const parentNames = useMemo(() => new Map(joinedOrganizations.map(scope => [scope.scope_id, scope.name])), [joinedOrganizations]);
  const isOrganizationSection = section === 'organizations' || section === 'suborganizations';
  const isSubOrgSection = section === 'suborganizations';
  const organizationLabel = isSubOrgSection ? 'Sub-organizations' : 'Organizations';
  const organizationQuery = isSubOrgSection ? subOrgQuery : orgQuery;
  const setOrganizationQuery = isSubOrgSection ? setSubOrgQuery : setOrgQuery;
  const organizationRows = isSubOrgSection ? subOrganizations : roots;
  const filteredOrganizations = useMemo(() => {
    const search = organizationQuery.trim().toLocaleLowerCase();
    return organizationRows.filter(scope => !search ||
      [scope.name, parentNames.get(scope.parent_scope_id ?? '') ?? ''].some(value => value.toLocaleLowerCase().includes(search)));
  }, [organizationRows, organizationQuery, parentNames]);

  const openOrganization = useCallback((id: string) => {
    if (!owner || opening.current || clusterMemory.owner !== owner ||
        !joinedOrganizations.some(scope => scope.scope_id === id)) return;
    opening.current = true;
    void enterScopedWorkspace(selectScope, id, { section: 'home', navigation: 'push' })
      .catch(error => {
        if (clusterMemory.owner === owner) Alert.alert('Organization Home', messageOf(error));
      })
      .finally(() => { opening.current = false; });
  }, [owner, selectScope, joinedOrganizations]);

  const refreshOrganizations = useCallback(async () => {
    if (!owner || !online || organizationRefreshInFlight.current) return;
    organizationRefreshInFlight.current = true;
    setOrgRefreshing(true);
    try { await refreshScopes(); }
    catch (error) {
      if (clusterMemory.owner === owner) Alert.alert('Organizations', messageOf(error));
    } finally {
      organizationRefreshInFlight.current = false;
      if (clusterMemory.owner === owner) setOrgRefreshing(false);
    }
  }, [owner, online, refreshScopes]);

  const sections: Array<{
    key: ClusterDirectorySection;
    label: string;
    count?: number;
    icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  }> = [
    { key: 'mine', label: 'My Clusters', count: activeClusters.length, icon: 'view-grid-outline' },
    { key: 'organizations', label: 'Org', count: roots.length, icon: 'office-building-outline' },
    { key: 'suborganizations', label: 'Sub-org', count: subOrganizations.length, icon: 'sitemap' },
    { key: 'discover', label: 'Explore', icon: 'compass-outline' },
    { key: 'invitations', label: 'Invites', count: invitations.length, icon: 'email-outline' },
    { key: 'pending', label: 'Requests', count: pending.length, icon: 'clock-outline' },
  ];

  const respond = async (
    item: ClusterSummary,
    accept: boolean
  ) => {
    setBusyId(item.scope_id);

    try {
      await respondClusterInvite(
        item.scope_id,
        accept
      );
      clusterMemory.at = 0;

      await load(query, true);
    } catch (error) {
      Alert.alert(
        'Cluster invitation',
        messageOf(error)
      );
    } finally {
      setBusyId(null);
    }
  };

  const join = async (
    item: ClusterSummary
  ) => {
    setBusyId(item.scope_id);

    try {
      const status =
        await joinCluster(item.scope_id);
      clusterMemory.at = 0;

      if (status === 'PENDING') {
        Alert.alert(
          'Request sent',
          'The Cluster Admin will review your request.'
        );
      }

      await load(query, true);

      if (status === 'ACTIVE') {
        openCluster(item.scope_id);
      }
    } catch (error) {
      Alert.alert(
        'Join Cluster',
        messageOf(error)
      );
    } finally {
      setBusyId(null);
    }
  };


  return (
    <View style={[styles.screen, { backgroundColor: genesisClusterCanvas ? '#070D22' : theme.canvas }]}>
      {genesisClusterCanvas ? <GenesisCosmosBackground active={clusterFocused} /> : null}
    <BuklodPortalScrollView
      style={[styles.screen, { backgroundColor: 'transparent' }]}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={isOrganizationSection ? orgRefreshing : refreshing}
          onRefresh={() => isOrganizationSection ? void refreshOrganizations() : void load(query, true)}
        />
      }
    >
      <View style={[styles.hero, { backgroundColor: theme.cardSurface, borderColor: theme.border }]}>
        <View style={styles.heroHeading}>
          <View style={styles.heroCopy}>
            <Text style={[styles.eyebrow, {color:theme.accent}]}>BUKLOD · COMMUNITY</Text>
            <Text allowFontScaling style={[styles.title, {color:theme.textPrimary}]}>Your Communities</Text>
            <Text numberOfLines={1} style={[styles.subtitle, {color:theme.textSecondary}]}>Organizations, Sub-orgs and Clusters</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Create Cluster"
            onPress={() => router.push('/clusters/create' as any)}
            style={({ pressed }) => [styles.createClusterCompact, pressed && { opacity: 0.8 }]}
          >
            <MaterialCommunityIcons name="plus" size={19} color="#FFFFFF" />
            <Text style={styles.createClusterCompactText}>Create</Text>
          </Pressable>
        </View>
        <View style={styles.metricRow}>
          <DashboardMetric count={activeClusters.length} title="Joined" icon="account-check-outline"
            selected={section === 'mine'} onPress={() => setSection('mine')} />
          <DashboardMetric count={invitations.length} title="Invites" icon="email-outline"
            selected={section === 'invitations'} onPress={() => setSection('invitations')} />
          <DashboardMetric count={pending.length} title="Pending" icon="clock-outline"
            selected={section === 'pending'} onPress={() => setSection('pending')} />
        </View>
      </View>

      {!online ? (
        <View style={styles.feedback}>
          <MaterialCommunityIcons name="cloud-off-outline" size={18} color="#956B30" />
          <Text style={styles.feedbackText}>Offline · search saved memberships locally. Discovery and changes need internet.</Text>
        </View>
      ) : null}
      {Boolean(loadError) && online && !isOrganizationSection ? (
        <View style={styles.feedback}>
          <MaterialCommunityIcons name="alert-circle-outline" size={18} color="#956B30" />
          <View style={{ flex: 1, gap: 5 }}>
            <Text style={styles.feedbackText}>{loadError}</Text>
            <Pressable accessibilityRole="button" onPress={() => void load(query, true)}>
              <Text style={styles.retryLink}>Retry loading</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      <View style={[styles.sectionNavigation, {backgroundColor:theme.cardSurface,borderColor:theme.border}]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.sectionNavigationInner}>
          {sections.map(tab => {
            const selected = section === tab.key;
            return (
              <Pressable
                key={tab.key}
                accessibilityRole="tab"
                accessibilityLabel={tab.label + (tab.count != null ? ' ' + tab.count : '')}
                accessibilityState={{ selected }}
                onPress={() => setSection(tab.key)}
                style={({ pressed }) => [
                  styles.tab,
                  selected && styles.tabSelected,
                  pressed && { opacity: 0.78 },
                ]}
              >
                <MaterialCommunityIcons name={tab.icon} size={17}
                  color={selected ? '#FFFFFF' : theme.textSecondary} />
                <Text style={[styles.tabText, {color:theme.textSecondary}, selected && styles.tabTextSelected]}>{tab.label}</Text>
                {tab.count != null && tab.count > 0 ? (
                  <View style={[styles.tabCountPill, selected && styles.tabCountPillSelected]}>
                    <Text style={[styles.tabCountText, selected && styles.tabTextSelected]}>{tab.count}</Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {(section !== 'mine' || filteredMyClusters.length === 0) ? (
        <BuklodFirstViewAd placement="cluster" placementId="cluster_directory_first_view" />
      ) : null}

      {!isOrganizationSection && loading && visibleMyClusters.length === 0 && online ? (
        <View style={styles.loading}>
          <ActivityIndicator color="#1C6B48" />
          <Text style={styles.muted}>Loading your communities…</Text>
        </View>
      ) : null}

      {isOrganizationSection ? (
        <View style={styles.directorySection}>
          <View style={styles.sectionHeading}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.sectionTitle, {color:theme.textPrimary}]}>{organizationLabel}</Text>
              <Text style={[styles.sectionNote, {color:theme.textSecondary}]}>Open your joined workspace directly.</Text>
            </View>
            <Text style={[styles.sectionCount, {color:theme.accent}]}>{organizationRows.length} joined</Text>
          </View>
          <View style={[styles.searchRow, {backgroundColor:theme.inputSurface,borderColor:theme.border}]}>
            <MaterialCommunityIcons name="magnify" size={20} color={theme.textMuted} />
            <TextInput
              style={[styles.search, {color:theme.textPrimary}]}
              placeholder={isSubOrgSection ? 'Search my sub-organizations' : 'Search my organizations'}
              placeholderTextColor={theme.textMuted}
              accessibilityLabel={isSubOrgSection ? 'Search my sub-organizations' : 'Search my organizations'}
              value={organizationQuery}
              onChangeText={setOrganizationQuery}
              returnKeyType="search"
            />
            {!!organizationQuery && (
              <Pressable accessibilityRole="button" accessibilityLabel={'Clear ' + organizationLabel + ' search'}
                onPress={() => setOrganizationQuery('')} hitSlop={10}>
                <MaterialCommunityIcons name="close-circle" size={20} color={theme.textMuted} />
              </Pressable>
            )}
          </View>
          {scopesLoading && organizationRows.length === 0 ? (
            <View style={styles.loading}><ActivityIndicator color={theme.accent} />
              <Text style={[styles.muted, {color:theme.textSecondary}]}>Loading memberships…</Text></View>
          ) : null}
          {online && !!scopesError ? (
            <View style={styles.feedback}>
              <View style={{flex:1}}>
                <Text style={styles.feedbackText}>Could not refresh memberships. Saved results may be out of date.</Text>
                <Pressable accessibilityRole="button" onPress={() => void refreshOrganizations()}>
                  <Text style={styles.retryLink}>Retry loading</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
          {filteredOrganizations.map(scope => (
            <View key={scope.scope_id} style={[styles.card, {backgroundColor:theme.cardSurface,borderColor:theme.border}]}>
              <Pressable accessibilityRole="button" accessibilityLabel={'Open ' + scope.name}
                onPress={() => openOrganization(scope.scope_id)} style={styles.cardHeadPress}>
                <View style={[styles.clusterIcon, {backgroundColor:theme.inputSurface}]}>
                  <MaterialCommunityIcons name={isSubOrgSection ? 'sitemap' : 'office-building-outline'}
                    color={theme.accent} size={23} />
                </View>
                <View style={styles.cardBody}>
                  <Text numberOfLines={2} style={[styles.cardTitle, {color:theme.textPrimary}]}>{scope.name}</Text>
                  <Text numberOfLines={2} style={[styles.cardMeta, {color:theme.textSecondary}]}>
                    {isSubOrgSection ? (parentNames.get(scope.parent_scope_id ?? '') || 'Sub-organization') : 'Organization'}
                  </Text>
                </View>
                <MaterialCommunityIcons name="chevron-right" size={22} color={theme.accent} />
              </Pressable>
              {scope.is_admin && online ? (
                <View style={styles.actions}>
                  <ActionButton title="Manage" outline tone={getStableBuklodCardTone(scope.scope_id)}
                    onPress={() => router.push(organizationScopeManageRoute(scope.scope_id, scope.name) as any)} />
                </View>
              ) : null}
            </View>
          ))}
          {!scopesLoading && filteredOrganizations.length === 0 ? (
            <View style={[styles.empty, {backgroundColor:theme.cardSurface,borderColor:theme.border}]}>
              <Text style={[styles.emptyTitle, {color:theme.textPrimary}]}>{organizationQuery.trim() ? 'No matching membership' : 'No joined ' + organizationLabel.toLowerCase()}</Text>
              <Text style={[styles.muted, {color:theme.textSecondary}]}>{organizationQuery.trim() ? 'Try another name.' : 'Join an organization or sub-organization to open it here.'}</Text>
            </View>
          ) : null}
          {online ? (
            <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>
              <ActionButton title="Explore & join" onPress={() => router.push('/organizations/join' as any)} />
              <ActionButton title="Organization directory" outline onPress={() => router.push('/organizations/manage' as any)} />
            </View>
          ) : null}
        </View>
      ) : null}

      {section === 'mine' ? (
        <View style={styles.directorySection}>
          <View style={styles.sectionHeading}>
            <View>
              <Text style={[styles.sectionTitle, {color:theme.textPrimary}]}>My Clusters</Text>
              <Text style={[styles.sectionNote, {color:theme.textSecondary}]}>Tap a card to enter its dashboard.</Text>
            </View>
            <Text style={styles.sectionCount}>{activeClusters.length} joined</Text>
          </View>

          {activeClusters.length > 0 ? (
            <View style={[styles.searchRow, {backgroundColor:theme.inputSurface,borderColor:theme.border}]}>
              <MaterialCommunityIcons name="magnify" size={20} color="#809088" />
              <TextInput
                style={[styles.search, {color:theme.textPrimary}]}
                placeholder="Find one of my clusters"
                placeholderTextColor={theme.textMuted}
                accessibilityLabel="Search my clusters"
                value={myQuery}
                onChangeText={value => {
                  setMyQuery(value);
                  setShowAllMyClusters(false);
                }}
                returnKeyType="search"
              />
              {myQuery.length > 0 ? (
                <Pressable accessibilityRole="button" accessibilityLabel="Clear my cluster search"
                  onPress={() => setMyQuery('')}>
                  <MaterialCommunityIcons name="close-circle" size={20} color="#809088" />
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {filteredMyClusters.length === 0 ? (
            <View style={styles.empty}>
              <MaterialCommunityIcons name="account-group-outline" size={26} color="#68927B" />
              <Text style={styles.emptyTitle}>
                {myQuery.trim() ? 'No matching cluster' :
                  online && !loadError ? 'No active cluster yet' : 'No saved cluster membership'}
              </Text>
              <Text style={styles.muted}>
                {myQuery.trim() ? 'Try another name or category.' :
                  online && !loadError ? 'Create a cluster or explore communities.' :
                    'Connect once to retrieve your cluster list.'}
              </Text>
              {!myQuery.trim() && online ? (
                <ActionButton title="Explore clusters" onPress={() => setSection('discover')} />
              ) : null}
            </View>
          ) : (
            <>
              {(showAllMyClusters || myQuery.trim() ? filteredMyClusters : filteredMyClusters.slice(0, 8)).map((item, index) => (
                <React.Fragment key={item.scope_id}>
                <ClusterCard item={item} onOpen={openCluster}>
                  <ActionButton title="Open" tone={getStableBuklodCardTone(item.scope_id)}
                    onPress={() => openCluster(item.scope_id)} />
                  {item.is_admin ? (
                    <ActionButton title="Manage" outline tone={getStableBuklodCardTone(item.scope_id)}
                      onPress={() => router.push(clusterScopeManageRoute(item.scope_id, item.name) as any)} />
                  ) : null}
                </ClusterCard>
                {index === 0 ? <BuklodFirstViewAd placement="cluster" placementId="cluster_directory_first_view" /> : null}
                </React.Fragment>
              ))}
              {!myQuery.trim() && filteredMyClusters.length > 8 ? (
                <Pressable accessibilityRole="button"
                  accessibilityLabel={showAllMyClusters ? 'Show fewer clusters' : 'Show all my clusters'}
                  onPress={() => setShowAllMyClusters(current => !current)}
                  style={styles.moreButton}>
                  <Text style={styles.moreButtonText}>
                    {showAllMyClusters ? 'Show fewer' : 'View all ' + filteredMyClusters.length + ' clusters'}
                  </Text>
                  <MaterialCommunityIcons name={showAllMyClusters ? 'chevron-up' : 'chevron-down'}
                    size={21} color="#1C6B48" />
                </Pressable>
              ) : null}
            </>
          )}
        </View>
      ) : null}

      {section === 'invitations' ? (
        <View style={styles.directorySection}>
          <View style={styles.sectionHeading}>
            <View>
              <Text style={styles.sectionTitle}>Invitations</Text>
              <Text style={styles.sectionNote}>Choose which communities to join.</Text>
            </View>
            <Text style={styles.sectionCount}>{invitations.length} invites</Text>
          </View>
          {invitations.length === 0 ? (
            <View style={styles.empty}>
              <MaterialCommunityIcons name="email-check-outline" size={26} color="#68927B" />
              <Text style={styles.emptyTitle}>No invitations right now</Text>
              <Text style={styles.muted}>New cluster invitations will appear here.</Text>
            </View>
          ) : invitations.map(item => (
            <ClusterCard key={item.scope_id} item={item}>
              <ActionButton title="Accept" disabled={busyId === item.scope_id}
                onPress={() => void respond(item, true)} />
              <ActionButton title="Decline" outline disabled={busyId === item.scope_id}
                onPress={() => void respond(item, false)} />
            </ClusterCard>
          ))}
        </View>
      ) : null}

      {section === 'pending' ? (
        <View style={styles.directorySection}>
          <View style={styles.sectionHeading}>
            <View>
              <Text style={styles.sectionTitle}>Pending requests</Text>
              <Text style={styles.sectionNote}>Waiting for an admin to approve membership.</Text>
            </View>
            <Text style={styles.sectionCount}>{pending.length} pending</Text>
          </View>
          {pending.length === 0 ? (
            <View style={styles.empty}>
              <MaterialCommunityIcons name="check-decagram-outline" size={26} color="#68927B" />
              <Text style={styles.emptyTitle}>No pending requests</Text>
              <Text style={styles.muted}>Membership requests awaiting approval appear here.</Text>
            </View>
          ) : pending.map(item => (
            <ClusterCard key={item.scope_id} item={item} />
          ))}
        </View>
      ) : null}

      {section === 'discover' ? (
        <View style={styles.directorySection}>
          <View style={styles.sectionHeading}>
            <View>
              <Text style={styles.sectionTitle}>Explore clusters</Text>
              <Text style={styles.sectionNote}>Discover new communities to connect with.</Text>
            </View>
          </View>

          <View style={[styles.searchRow, {backgroundColor:theme.inputSurface,borderColor:theme.border}]}>
            <MaterialCommunityIcons name="magnify" size={20} color="#809088" />
            <TextInput
              style={styles.search}
              placeholder="Search cluster name or category"
              placeholderTextColor="#87958C"
              accessibilityLabel="Search discoverable clusters"
              value={query}
              onChangeText={value => {
                setQuery(value);
                setShowAllSuggested(false);
              }}
              returnKeyType="search"
              onSubmitEditing={() => void load(query, true)}
            />
            {query.length > 0 ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Clear cluster discovery search"
                onPress={() => setQuery('')}>
                <MaterialCommunityIcons name="close-circle" size={20} color="#809088" />
              </Pressable>
            ) : null}
          </View>
          {searching ? (
            <Text style={styles.searchHint}>Searching clusters…</Text>
          ) : null}

          {discoverableClusters.length === 0 ? (
            <View style={styles.empty}>
              <MaterialCommunityIcons name="compass-outline" size={26} color="#68927B" />
              <Text style={styles.emptyTitle}>{online && !loadError ? 'No clusters found' : 'Discovery unavailable offline'}</Text>
              <Text style={styles.muted}>Try a different search or return when connected.</Text>
            </View>
          ) : (
            <>
              {visibleSuggested.map(item => (
                <ClusterCard key={item.scope_id} item={item}>
                  <ActionButton title={item.visibility === 'PRIVATE' ? 'Request to join' : 'Join cluster'}
                    disabled={!online || busyId === item.scope_id}
                    onPress={() => void join(item)} />
                </ClusterCard>
              ))}
              {!query.trim() && discoverableClusters.length > 6 ? (
                <Pressable accessibilityRole="button"
                  onPress={() => setShowAllSuggested(current => !current)}
                  style={styles.moreButton}>
                  <Text style={styles.moreButtonText}>
                    {showAllSuggested ? 'Show fewer' : 'See more suggested clusters'}
                  </Text>
                  <MaterialCommunityIcons name={showAllSuggested ? 'chevron-up' : 'chevron-down'}
                    size={21} color="#1C6B48" />
                </Pressable>
              ) : null}
            </>
          )}
        </View>
      ) : null}

    </BuklodPortalScrollView>
    </View>
  );
}


const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F5F7F6' },
  content: { paddingHorizontal: buklodVisual.space.screen, paddingTop: 6, paddingBottom: 12, gap: 6 },
  hero: {
    borderRadius: buklodVisual.radius.card, borderWidth: 1, borderColor: '#DCE9E1',
    backgroundColor: '#FFFFFF', padding: 8, gap: 6,
  },
  heroHeading: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
  },
  heroCopy: { flex: 1, minWidth: 0, gap: 2 },
  eyebrow: { fontSize: 12, fontWeight: '800', letterSpacing: 1.1, color: '#257A52' },
  title: { fontSize: 21, fontWeight: '900', letterSpacing: -0.5, color: '#123A2B' },
  subtitle: { fontSize: 11, lineHeight: 15, color: '#718078' },
  createClusterCompact: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: '#145B3B', borderRadius: 13,
    paddingHorizontal: 13, minHeight: 44, justifyContent: 'center',
  },
  createClusterCompactText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  metricRow: { flexDirection: 'row', gap: 6 },
  metricTile: {
    flex: 1, minWidth: 0, minHeight: 48, paddingVertical: 6, paddingHorizontal: 7,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    borderRadius: 12, backgroundColor: '#F2F7F3', borderWidth: 1,
    borderColor: '#E7EFE9',
  },
  metricTileActive: { backgroundColor: '#19633F', borderColor: '#19633F' },
  metricTextColumn: { minWidth: 0, alignItems: 'flex-start', gap: 1 },
  metricCount: { fontSize: 17, fontWeight: '900', color: '#1D4A33' },
  metricTitle: { fontSize: 12, fontWeight: '700', color: '#52675A' },
  metricTextActive: { color: '#FFFFFF' },
  sectionNavigation: {
    borderRadius: 16, borderWidth: 1, borderColor: '#E0E9E3',
    backgroundColor: '#FFFFFF', overflow: 'hidden',
  },
  sectionNavigationInner: { paddingHorizontal: 5, paddingVertical: 3, gap: 3, flexDirection: 'row', alignItems: 'center' },
  tab: {
    minHeight: buklodVisual.size.touch, flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 10, borderRadius: 10, justifyContent: 'center',
  },
  tabSelected: { backgroundColor: '#145B3B' },
  tabText: { fontSize: 12, color: '#52695C', fontWeight: '800' },
  tabTextSelected: { color: '#FFFFFF' },
  tabCountPill: {
    borderRadius: 9, minWidth: 20, paddingHorizontal: 5, paddingVertical: 2,
    backgroundColor: '#E6F0E8', alignItems: 'center',
  },
  tabCountPillSelected: { backgroundColor: 'rgba(255,255,255,0.17)' },
  tabCountText: { fontSize: 10, fontWeight: '900', color: '#236042' },
  directorySection: { gap: 5 },
  sectionHeading: {
    paddingHorizontal: 2, paddingTop: 1, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'space-between', gap: 10,
  },
  sectionTitle: { fontSize: 16, fontWeight: '900', color: '#193C2D' },
  sectionNote: { fontSize: 11, lineHeight: 16, color: '#7C8B82', marginTop: 3 },
  sectionCount: { fontSize: 11, fontWeight: '800', color: '#2D7751' },
  card: {
    backgroundColor: '#FFFFFF', borderRadius: 14, overflow: 'hidden',
    borderWidth: 1, borderColor: '#E1E8E3',
    paddingHorizontal: 10, paddingVertical: 6, gap: 4,
  },
  cardColorLayer: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, borderRadius: 14, borderWidth: 1 },
  cardAccentBar: { position: 'absolute', top: 7, bottom: 7, left: 0, width: 3, borderRadius: 3 },
  cardHeadPress: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 38 },
  clusterIcon: {
    width: 38, height: 38, borderRadius: 11,
    alignItems: 'center', justifyContent: 'center',
  },
  clusterIconPhoto:{width:38,height:38,borderRadius:11},
  cardBody: { flex: 1, minWidth: 0, justifyContent: 'center', gap: 2 },
  cardRight: { alignItems: 'flex-end', justifyContent: 'center', gap: 3 },
  cardTitle: { fontSize: 15, lineHeight: 20, fontWeight: '800', color: '#19392A' },
  cardMeta: { fontSize: 12, lineHeight: 16, color: '#73867C' },
  description: { color: '#53685D', fontSize: 12, lineHeight: 16, paddingLeft: 0 },
  cardBottom: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    gap: 5, paddingLeft: 0,
  },
  roleRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5, minWidth: 0 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  membership: { fontSize: 11.5, fontWeight: '800', color: '#3A7960' },
  badge: { borderRadius: 8, paddingHorizontal: 6, paddingVertical: 3 },
  badgeText: { fontSize: 9, fontWeight: '900' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'flex-end' },
  actionButton: {
    minHeight: 44, justifyContent: 'center', alignItems: 'center',
    backgroundColor: '#206447', paddingHorizontal: 10, borderRadius: 9,
  },
  actionButtonOutline: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#B4D3BF' },
  actionButtonDanger: { backgroundColor: '#A84242' },
  actionText: { color: '#FFFFFF', fontWeight: '900', fontSize: 11 },
  actionTextOutline: { color: '#2D6A4F' },
  disabled: { opacity: 0.5 },
  searchRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    minHeight: 42, borderWidth: 1, borderColor: '#E0E8E2',
    borderRadius: 13, backgroundColor: '#FFFFFF', paddingHorizontal: 12,
  },
  search: { flex: 1, minHeight: 40, padding: 0, fontSize: 13, color: '#183E2D' },
  searchHint: { fontSize: 11, color: '#6C8274', paddingHorizontal: 3 },
  moreButton: {
    minHeight: 44, flexDirection: 'row', gap: 6,
    alignItems: 'center', justifyContent: 'center',
    borderRadius: 13, borderWidth: 1, borderColor: '#CDE2D4', backgroundColor: '#F1F7F3',
  },
  moreButtonText: { color: '#1D6745', fontSize: 12, fontWeight: '900' },
  feedback: {
    borderRadius: 13, borderWidth: 1, borderColor: '#F0E3CC',
    backgroundColor: '#FFF9ED', padding: 11,
    flexDirection: 'row', alignItems: 'center', gap: 8,
  },
  feedbackText: { flex: 1, color: '#7A633E', fontSize: 12, lineHeight: 17 },
  retryLink: { fontSize: 12, fontWeight: '900', color: '#155D3D' },
  empty: {
    backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E1E8E3',
    borderRadius: 14, alignItems: 'center', paddingVertical: 16,
    paddingHorizontal: 16, gap: 9,
  },
  emptyTitle: { fontSize: 14, fontWeight: '900', color: '#234A35', textAlign: 'center' },
  muted: { color: '#798980', fontSize: 12, textAlign: 'center', lineHeight: 18 },
  loading: { padding: 16, alignItems: 'center', gap: 8 },
});
