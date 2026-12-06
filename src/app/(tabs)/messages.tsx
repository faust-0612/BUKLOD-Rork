import { isBuklodConnectStandalone } from '@/lib/buklodConnectStandalone';
import { readConnectSafety } from '@/lib/connectSafety';
import GenesisEditorialArtwork from '@/features/season2/genesis/GenesisEditorialArtwork';
import { isGenesisPreviewBuild } from '@/features/season2/genesis/genesisContract';
import { buklodVisual } from '@/lib/buklodVisual';
import { reportBuklodDashboardScroll } from '@/lib/buklodDashboardScroll';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { organizeConnectInbox, isInboxArchived, loadConnectInboxPreferences, updateConnectInboxPreference, type InboxFilter, type InboxPreferences } from '@/lib/connectInboxPreferences';
import { acquireBuklodAdSafetyLock } from '@/lib/buklodGlobalAdController';
import { tryOpenBuklodDesktopDock } from '@/lib/buklodDesktopContextDock';
import { ensureBuklodStreamVideoClient } from '@/lib/buklodStreamVideoClient';
import {
  buildBuklodPersonalCallId,
  formatBuklodCallStartError,
} from '@/lib/buklodStreamCall';
import {
  restoreActiveNonPttCallIfAny,
} from '@/lib/buklodActiveNonPttCall';
import { FLATLIST_TUNING } from '@/lib/performanceInstrumentation';
import { SCALE_LIMITS } from '@/lib/performanceScale';
import {
  useBuklodScrollBottomInset,
} from '@/lib/buklodSafeArea';
import { supabase } from '@/lib/supabase';
import {
  acquireSharedRealtimeSubscription,
} from '@/lib/performance';
import { getOfflineCache, setOfflineCache } from '@/lib/offlineCache';
import { useAuth } from '@/providers/AuthProvider';
import { useNetwork } from '@/providers/NetworkProvider';
import { withBuklodTimeout } from '@/lib/buklodAsyncTimeout';
import {
  formatConnectTimestamp,
  connectAlbumInboxPreview,
} from '@/lib/buklodConnect';
import {
  connectSpacing,
  connectTypography,
  type CommunityFilterKey,
  type ConnectThemeRoles,
} from '@/lib/connectTheme';
import {
  ConnectThemeProvider,
  useConnectTheme,
} from '@/providers/ConnectThemeProvider';
import {
  ChatBackgroundProvider,
} from '@/providers/ChatBackgroundProvider';
import {
  ConnectCommunityFilters,
} from '@/components/connect/ConnectCommunityFilters';
import {
  ConnectCommunityRow,
} from '@/components/connect/ConnectCommunityRow';
import {
  ConnectInboxRow,
} from '@/components/connect/ConnectInboxRow';
import {
  ConnectInboxSearch,
} from '@/components/connect/ConnectInboxSearch';
import {
  ConnectInboxTabs,
} from '@/components/connect/ConnectInboxTabs';
import {
  ConnectSuggestedContacts,
} from '@/components/connect/ConnectQuickContacts';
import {
  enrichConnectSuggestedContactsWithNotes,
  loadConnectSuggestedContacts,
  readCachedConnectSuggestedContacts,
  type ConnectSuggestedContact,
} from '@/lib/buklodConnectSuggestedContacts';
import {
  ConnectThemeSelectorButton,
} from '@/components/connect/ConnectThemeSelector';
import { ConnectPressable } from '@/components/connect/ConnectPressable';
import BuklodAdMobBanner from '@/components/BuklodAdMobBanner';
import { buildConnectInboxAdRows, isConnectInboxAdRow } from '@/lib/connectInboxAdCadence';
import {
  ConnectThreadBackground,
} from '@/components/connect/ConnectThreadBackground';
import {
  BuklodFocusVisibleRow,
} from '@/components/HomeMotion';
import { HIBLA } from '@/lib/connectHibla';
import ConnectRenderBoundary from '@/components/connect/ConnectRenderBoundary';
import { partitionConnectInboxThreads } from '@/lib/connectInboxClassification';
import { matchesConnectInboxSearch } from '@/lib/connectInboxSearch';
import {
  applyConnectInboxRealtimeActivity,
  sortConnectInboxByActivity,
} from '@/lib/connectInboxActivity';
import { sortConnectLocationRooms, isLocationWallShare } from '@/lib/connectLocationRooms';
import { communityUnreadTabCounts } from '@/lib/connectInboxBadgeTotals';
import { invalidateBuklodConnectUnreadCaches } from '@/lib/buklodR4RequestShield';
import {
  connectInboxRevision,
  subscribeConnectInboxChanged,
} from '@/lib/connectInboxSignal';

type PersonalThread = {
  thread_id: string;
  other_user_id: string;
  other_user_name: string;
  other_avatar_url?: string | null;
  last_message: string | null;
  last_message_at: string | null;
  unread_count: number;
};
type Person = {
  user_id: string;
  full_name: string;
  avatar_url: string | null;
};
type CommunityRoom = {
  scope_id: string;
  scope_type: 'LOCAL' | 'CLUSTER' | 'CHURCH' | 'ORGANIZATION';
  scope_name: string;
  geo_level: string | null;
  last_message: string | null;
  last_message_at: string | null;
  unread_count: number;
};

const n = (value: any) =>
  Math.max(0, Number(value ?? 0) || 0);

export type ConnectInboxMenuAction = 'all' | 'unread' | 'archived' | 'requests' | 'theme';
export type ConnectInboxMenuCommand = { action: ConnectInboxMenuAction; sequence: number };
type ConnectScreenProps = {
  forcedScopeId?: string;
  menuCommand?: ConnectInboxMenuCommand | null;
  onRequestCountChange?: (count: number) => void;
};

function repairBuklodPreviewText(
  value: string | null | undefined
) {
  const input = String(value ?? '');

  if (
    !/[\u00C2\u00C3\u00E2\u00F0\u00EF]/.test(input)
  ) {
    return input;
  }

  const cp1252: Record<number, number> = {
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

  const suspectCount = (text: string) =>
    (text.match(/[\u00C2\u00C3\u00E2\u00F0\u00EF]/g) || []).length;

  return input.replace(
    /[\x00-\xFF\u20AC\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u017D\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u017E\u0178]+/g,
    run => {
      if (!/[\u00C2\u00C3\u00E2\u00F0\u00EF]/.test(run)) {
        return run;
      }

      const bytes: number[] = [];

      for (const char of run) {
        const code = char.codePointAt(0) ?? 0;

        if (code <= 0xff) {
          bytes.push(code);
          continue;
        }

        const mapped = cp1252[code];

        if (typeof mapped !== 'number') {
          return run;
        }

        bytes.push(mapped);
      }

      try {
        const encoded = bytes
          .map(
            byte =>
              '%' + byte.toString(16).padStart(2, '0')
          )
          .join('');

        const decoded = decodeURIComponent(encoded);

        return suspectCount(decoded) < suspectCount(run)
          ? decoded
          : run;
      } catch {
        return run;
      }
    }
  );
}

function connectMessagePreview(
  value: string | null | undefined
) {
  const text = repairBuklodPreviewText(value);

  if (
    /^\[\[BUKLOD_AVATAR_REACTION:[a-z_]+\]\]$/.test(
      text.trim()
    )
  ) {
    return 'Avatar reaction';
  }

  const albumPreview = connectAlbumInboxPreview(text);
  if (albumPreview) {
    return albumPreview;
  }

  return text || 'No messages yet';
}

function formatInboxTime(value?: string | null) {
  if (!value) {
    return '';
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return '';
  }

  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  );
  const startOfMessage = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  );
  const dayDiff = Math.round(
    (startOfToday.getTime() - startOfMessage.getTime()) /
      86400000
  );

  if (dayDiff === 0) {
    return date.toLocaleTimeString('en-PH', {
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  if (dayDiff === 1) {
    return 'Yesterday';
  }

  if (dayDiff < 7) {
    return date.toLocaleDateString('en-PH', {
      weekday: 'short',
    });
  }

  return formatConnectTimestamp(value);
}

function iconFor(type: CommunityRoom['scope_type']) {
  return type === 'LOCAL' || type === 'CHURCH'
    ? 'map-marker-radius-outline'
    : type === 'ORGANIZATION'
      ? 'domain'
      : 'account-group-outline';
}

function matchesCommunityFilter(
  room: CommunityRoom,
  filter: CommunityFilterKey,
  includeSubOrganizations = false
) {
  if (filter === 'all') {
    return true;
  }

  const type = String(room.scope_type ?? '').toUpperCase();
  const geo = String(room.geo_level ?? '').toUpperCase();

  if (filter === 'organization') {
    return (
      type === 'ORGANIZATION' &&
      (includeSubOrganizations || !geo.includes('SUB'))
    );
  }

  if (filter === 'sub_org') {
    return (
      type === 'ORGANIZATION' &&
      geo.includes('SUB')
    );
  }

  if (filter === 'cluster') {
    return type === 'CLUSTER';
  }

  if (filter === 'location') {
    return type === 'CHURCH' || type === 'LOCAL';
  }

  return true;
}

function communitySectionLabel(
  filter: CommunityFilterKey
) {
  if (filter === 'all') {
    return null;
  }

  if (filter === 'sub_org') {
    return 'SUB-ORGANIZATION';
  }

  if (filter === 'location') {
    return 'LOCATION';
  }

  return filter.toUpperCase();
}

export default function ConnectScreen(
  props: ConnectScreenProps = {}
) {
  return (
    <ConnectThemeProvider>
      <ChatBackgroundProvider>
        <ConnectRenderBoundary surface="inbox">
          <ConnectScreenInner {...props} />
        </ConnectRenderBoundary>
      </ChatBackgroundProvider>
    </ConnectThemeProvider>
  );
}

function createInboxStyles(theme: ConnectThemeRoles) {
  return StyleSheet.create({
    screen: {
      flex: 1,
    },
    body: {
      flex: 1,
      minHeight: 0,
    },
    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.canvas,
    },
    listContent: {
      paddingBottom: connectSpacing.sectionGap + 8,
    },
    communityListContent: {
      paddingBottom: connectSpacing.sectionGap + 6,
    },
    inboxHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: connectSpacing.screenHorizontal,
      paddingTop: 4,
      paddingBottom: 6,
    },
    hero: {
      marginBottom: 0,
      minHeight: 89,
      paddingTop: 7,
      paddingBottom: 8,
      paddingHorizontal: 14,
      backgroundColor: isGenesisPreviewBuild() ? 'rgba(16,30,60,.85)' : HIBLA.pine,
      borderBottomLeftRadius: 25,
      borderBottomRightRadius: 25,
      overflow: 'hidden',
    },
    heroArc: {
      position: 'absolute',
      width: 170,
      height: 170,
      top: -48,
      right: -48,
      borderRadius: 85,
      borderWidth: 1,
      borderColor: 'rgba(237,201,120,0.55)',
    },
    heroEyebrow: {
      color: HIBLA.gold,
      fontSize: 10,
      letterSpacing: 2.1,
      fontWeight: '900',
    },
    heroTitle: {
      marginTop: 2,
      color: '#FFFFFF',
      fontSize: buklodVisual.type.title,
      fontWeight: '900',
      lineHeight: 27,
      fontFamily: Platform.select({ ios: 'Georgia', android: 'serif', default: 'Georgia' }),
    },
    heroSubtitle: {
      color: '#DBF3E4',
      fontSize: 13,
      marginTop: 1,
    },
    heroCount: {
      alignSelf: 'flex-start',
      marginTop: 3,
      paddingHorizontal: 9,
      paddingVertical: 3,
      backgroundColor: '#E8F7ED',
      borderRadius: 14,
    },
    heroCountText: {
      color: HIBLA.pineDeep,
      fontSize: 11,
      fontWeight: '800',
    },
    searchDock: {
      // Leave the entire unread-status pill visible; no overlap with the hero.
      marginTop: 4,
      marginHorizontal: 6,
      paddingTop: 0,
      paddingBottom: 2,
      borderRadius: 12,
      backgroundColor: isGenesisPreviewBuild() ? 'rgba(16,30,60,.72)' : theme.surface,
    },
    contactsTitle: {
      color: theme.textPrimary,
      fontSize: 17,
      fontWeight: '800',
      paddingHorizontal: 12,
      paddingTop: 4,
      paddingBottom: 4,
    },
    sectionTitle: {
      color: theme.textPrimary,
      fontSize: 18,
      fontWeight: '900',
      paddingHorizontal: 12,
      paddingTop: 6,
      paddingBottom: 4,
    },
    priorityCard: {
      marginHorizontal: 10,
      marginBottom: 8,
      padding: 11,
      borderRadius: 20,
      backgroundColor: '#FFF2CD',
    },
    priorityLabel: {
      color: '#705015',
      fontWeight: '900',
      fontSize: 12,
      marginBottom: 6,
    },
    priorityName: {
      color: HIBLA.ink,
      fontSize: 15,
      fontWeight: '800',
    },
    priorityPreview: {
      color: HIBLA.muted,
      fontSize: 13,
      marginTop: 3,
    },
    sectionLabel: {
      ...connectTypography.sectionLabel,
      color: theme.textMuted,
      paddingHorizontal: connectSpacing.screenHorizontal,
      paddingTop: 4,
      paddingBottom: 6,
    },
    empty: {
      alignItems: 'center',
      paddingVertical: 16,
      paddingHorizontal: 12,
    },
    emptyTitle: {
      color: theme.textPrimary,
      fontSize: 15,
      fontWeight: '900',
      textAlign: 'center',
    },
    emptyText: {
      marginTop: 6,
      color: theme.textMuted,
      fontSize: 13,
      textAlign: 'center',
      lineHeight: 18,
    },
  });
}

function ConnectScreenInner({
  forcedScopeId, menuCommand, onRequestCountChange,
}: ConnectScreenProps = {}) {
  const { theme } = useConnectTheme();
  const scrollBottomInset =
    useBuklodScrollBottomInset({
      extra: 12,
    });
  const styles = useMemo(
    () => ({
      ...createInboxStyles(theme),
      listContent: {
        ...createInboxStyles(theme).listContent,
        paddingBottom: scrollBottomInset,
      },
      communityListContent: {
        ...createInboxStyles(theme).communityListContent,
        paddingBottom: scrollBottomInset,
      },
    }),
    [scrollBottomInset, theme]
  );
  const { profile } = useAuth();
  const desktopSearchParams = useLocalSearchParams<{ desktopSearch?: string }>();
  const { isConnected, isInternetReachable } = useNetwork();
  const connectOnline =
    isConnected && isInternetReachable !== false;
  const profileId = (profile as any)?.id as string | undefined;
  const [tab, setTab] =
    useState<'personal' | 'community' | 'requests'>(forcedScopeId ? 'community' : 'personal');
  const [personal, setPersonal] =
    useState<PersonalThread[]>([]);
  const [requestThreadIds, setRequestThreadIds] = useState<string[]>([]);
  const [rooms, setRooms] =
    useState<CommunityRoom[]>([]);
  const [query, setQuery] = useState('');
  useEffect(() => {
    const incoming = desktopSearchParams.desktopSearch;
    if (typeof incoming === 'string' && incoming.trim()) {
      setQuery(incoming.trim().slice(0, 100));
    }
  }, [desktopSearchParams.desktopSearch]);
  const [people, setPeople] =
    useState<Person[]>([]);
  const [suggestedContacts, setSuggestedContacts] =
    useState<ConnectSuggestedContact[]>([]);
  const [refreshing, setRefreshing] =
    useState(false);
  const [communityFilter, setCommunityFilter] =
    useState<CommunityFilterKey>('all');
  const [inboxFilter, setInboxFilter] = useState<InboxFilter>('all');
  const usesStandaloneMenu = isBuklodConnectStandalone && !forcedScopeId && menuCommand !== undefined;
  const lastMenuSequence = useRef(0);
  const [themeOpenRequest, setThemeOpenRequest] = useState(0);
  useEffect(() => {
    if (!usesStandaloneMenu || !menuCommand || menuCommand.sequence === lastMenuSequence.current) return;
    lastMenuSequence.current = menuCommand.sequence;
    if (menuCommand.action === 'theme') { setThemeOpenRequest(value => value + 1); return; }
    setQuery(''); setPeople([]);
    if (menuCommand.action === 'requests') { setTab('requests'); setInboxFilter('all'); return; }
    if (tab === 'requests') setTab('personal');
    setInboxFilter(menuCommand.action);
  }, [usesStandaloneMenu, menuCommand, tab]);
  const [prefState, setPrefState] = useState<{owner?: string; prefs: InboxPreferences; ready: boolean}>({prefs:{},ready:false});
  const preferences = useMemo<InboxPreferences>(()=>prefState.owner === profileId ? prefState.prefs : {},[prefState,profileId]);
  const prefsReady = prefState.owner === profileId && prefState.ready;
  const [manageTarget,setManageTarget] = useState<{key:string; name:string; row:PersonalThread|CommunityRoom; owner:string}|null>(null);
  const [manageBusy,setManageBusy] = useState(false);
  const [manageError,setManageError] = useState('');
  const manageBusyRef=useRef(false);

  /* BUKLOD_OFFLINE_R2_CONNECT_HUB */
  const connectHubOfflineCacheKey =
    `connect-hub:${forcedScopeId ?? 'public'}`;
  const connectContext = `${profileId ?? ''}:${forcedScopeId ?? 'public'}`;
  const connectContextRef = useRef(connectContext);
  const previousConnectContextRef = useRef(connectContext);
  const [inboxCacheOwner, setInboxCacheOwner] = useState('');
  connectContextRef.current = connectContext;

  useEffect(() => {
    // Do not show the previous account or previous scoped room after a switch.
    // Only an actual identity/scope change may clear the current inbox.
    if (previousConnectContextRef.current === connectContext) return;
    setQuery('');
    previousConnectContextRef.current = connectContext;
    setInboxCacheOwner('');
    lastInboxSyncRef.current = { context: '', at: 0, revision: -1 };
    setPersonal([]);
    setRequestThreadIds([]);
    setRooms([]);
    setSuggestedContacts([]);
    setPeople([]);
    setInboxFilter('all');
    setManageTarget(null);
    setManageError('');
  }, [connectContext]);
  useEffect(()=>{
    let active=true;
    if(!profileId) {setPrefState({prefs:{},ready:false});return;}
    void loadConnectInboxPreferences(profileId).then(prefs=>{if(active)setPrefState({owner:profileId,prefs,ready:true});}).catch(()=>{if(active)setPrefState({owner:profileId,prefs:{},ready:false});});
    return ()=>{active=false;};
  },[profileId]);
  useEffect(()=>{if(manageTarget && manageTarget.owner===profileId)return acquireBuklodAdSafetyLock('form');},[manageTarget,profileId]);
  const applyPreference=async(action:'pin'|'unpin'|'archive'|'restore')=>{
    const selected=manageTarget;
    if(!selected||selected.owner!==profileId||!prefsReady||manageBusyRef.current)return;
    const context=connectContext;
    manageBusyRef.current=true;setManageBusy(true);setManageError('');
    try{
      const prefs=await updateConnectInboxPreference(selected.owner,selected.key,action,selected.row);
      if(connectContextRef.current===context){setPrefState({owner:selected.owner,prefs,ready:true});setManageTarget(null);}
    }catch(error:any){if(connectContextRef.current===context)setManageError(error?.message??'Could not save conversation preferences.');}
    finally{manageBusyRef.current=false;setManageBusy(false);}
  };

  useEffect(() => {
    if (!profileId) {
      return;
    }

    let active = true;

    void getOfflineCache<{
      personal: PersonalThread[];
      requestThreadIds?: string[];
      rooms: CommunityRoom[];
    }>(
      connectHubOfflineCacheKey,
      {
        userId: profileId,
        allowStale: true,
      }
    )
      .then(cached => {
        if (!active || !cached?.data || connectContextRef.current !== connectContext || lastInboxSyncRef.current.context === connectContext) {
          return;
        }

        setInboxCacheOwner(connectContext);
        if (cached.data.personal?.length) {
          setPersonal(current =>
            current.length
              ? current
              : cached.data.personal
          );
        }

        if (cached.data.requestThreadIds?.length) {
          setRequestThreadIds(cached.data.requestThreadIds);
        }

        if (cached.data.rooms?.length) {
          setRooms(current =>
            current.length
              ? current
              : cached.data.rooms
          );
        }
      })
      .catch(() => undefined);

    // Suggestions and avatars have their own persistent user-scoped snapshot.
    // Render it without waiting for RPCs on every Connect <-> Wall navigation.
    void readCachedConnectSuggestedContacts(profileId, 40)
      .then(rows => {
        if (active && rows.length && connectContextRef.current ===
          `${profileId}:${forcedScopeId ?? 'public'}`) {
          setSuggestedContacts(current => current.length ? current : rows);
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [
    connectHubOfflineCacheKey,
    profileId,
  ]);

  useEffect(() => {
    if (
      !profileId || inboxCacheOwner !== connectContext
    ) {
      return;
    }

    const timer =
      setTimeout(() => {
        if (connectContextRef.current !== connectContext) return;
        void setOfflineCache(
          connectHubOfflineCacheKey,
          {
            personal,
            requestThreadIds,
            rooms,
          },
          {
            userId: profileId,
            ttlMs: 30 * 60 * 1000,
          }
        ).catch(
          () => undefined
        );
      }, 180);

    return () =>
      clearTimeout(timer);
  }, [
    connectHubOfflineCacheKey,
    connectContext,
    inboxCacheOwner,
    personal,
    profileId,
    requestThreadIds,
    rooms,
  ]);
  const searchInputRef =
    useRef<TextInput | null>(null);

  const personalThreadPath =
    '/connect/personal/[threadId]';

  const communityThreadPath =
    '/connect/community/[scopeId]';

  const loadSequenceRef = useRef(0);
  const inboxFocusedRef = useRef(false);
  const refreshDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Focus changes within a warm inbox must not replay four network requests.
  // Realtime and periodic refreshes remain active independently.
  const lastInboxSyncRef = useRef<{ context: string; at: number; revision: number }>({
    context: '', at: 0, revision: -1,
  });
  const load = useCallback(async () => {
    if (!profileId) {
      return;
    }

    if (!connectOnline) {
      return;
    }

    // A slower previous refresh must never restore an already-read badge.
    const sequence = ++loadSequenceRef.current;
    const requestedContext = connectContext;
    const requestedRevision = connectInboxRevision(profileId);
    const [p, r, suggested, requests] = await Promise.all([
      withBuklodTimeout<any>(
        (supabase as any).rpc(
          'buklod_connect_personal_threads'
        ),
        6000,
        'Connect threads'
      ).catch(() => ({ data: null, error: { message: 'offline' } })),
      withBuklodTimeout<any>(
        (supabase as any).rpc(
          'buklod_connect_community_rooms'
        ),
        6000,
        'Connect rooms'
      ).catch(() => ({ data: null, error: { message: 'offline' } })),
      withBuklodTimeout(
        loadConnectSuggestedContacts(40),
        6000,
        'Connect people'
      ).catch(() => [] as ConnectSuggestedContact[]),
      withBuklodTimeout<any>(
        (supabase as any).rpc('buklod_connect_message_requests_v1'),
        6000,
        'Connect message requests'
      ).catch(() => ({ data: null, error: { message: 'offline' } })),
    ]);

    if (connectContextRef.current !== requestedContext || sequence !== loadSequenceRef.current) return;

    let nextSuggested = suggested;

    if (!nextSuggested.length && !p.error && Array.isArray(p.data)) {
      const recentContacts = (p.data ?? [])
        .map((thread: any) => ({
          user_id: String(thread.other_user_id ?? ''),
          full_name: String(thread.other_user_name ?? 'BUKLOD Member'),
          avatar_url: thread.other_avatar_url
            ? String(thread.other_avatar_url)
            : null,
          shared_scope_label: 'Recent chat',
          rank_name: null,
          thread_id: thread.thread_id
            ? String(thread.thread_id)
            : null,
          unread_count: Number(thread.unread_count ?? 0),
          quick_note: null,
        }))
        .filter((row: ConnectSuggestedContact) => !!row.user_id);
      // Optional notes must never block the Connect inbox.
      nextSuggested = recentContacts;
      if (recentContacts.length) {
        nextSuggested = await withBuklodTimeout(
          enrichConnectSuggestedContactsWithNotes(recentContacts),
          2000,
          'Connect contact notes'
        ).catch(() => recentContacts);
      }
    }

    if (connectContextRef.current !== requestedContext || sequence !== loadSequenceRef.current) return;

    if (!p.error && !r.error) {
      setInboxCacheOwner(requestedContext);
      lastInboxSyncRef.current = { context: requestedContext, at: Date.now(), revision: requestedRevision };
    }

    if (!p.error) {
      setPersonal(
        (p.data ?? []).map((x: any) => ({
          ...x,
          unread_count: n(x.unread_count),
        }))
      );
    }

    if (!requests.error && Array.isArray(requests.data)) {
      setRequestThreadIds(requests.data
        .map((row: any) => String(row.thread_id ?? '').trim())
        .filter(Boolean));
    }

    if (!r.error) {
      setRooms(
        (r.data ?? []).map((x: any) => ({
          ...x,
          unread_count: n(x.unread_count),
        }))
      );
    }

    // Retain previously loaded suggestions on transient empty responses.
    if (connectContextRef.current === requestedContext) {
      setSuggestedContacts(current => nextSuggested.length ? nextSuggested : current);
    }

  }, [profileId, connectOnline, connectContext]);

  const loadRef = useRef(load);

  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  /*
   * BUKLOD PERFORMANCE 001
   *
   * Do not listen to every Connect message in the platform.
   * The hub subscribes only to the signed-in user's known
   * personal threads and accessible scope rooms.
   *
   * A low-frequency refresh catches newly-created threads
   * without bringing back global Postgres Changes listeners.
   */

  const personalRealtimeKey =
    Array.from(
      new Set(
        personal
          .map(item =>
            String(
              item.thread_id ?? ''
            ).trim()
          )
          .filter(Boolean)
      )
    )
      .sort()
      .join(',');

  const scopeRealtimeKey =
    Array.from(
      new Set(
        (
          forcedScopeId
            ? [forcedScopeId]
            : rooms.map(
                item =>
                  item.scope_id
              )
        )
          .map(value =>
            String(
              value ?? ''
            ).trim()
          )
          .filter(Boolean)
      )
    )
      .sort()
      .join(',');

  // Notifications/sends received while this route was hidden are remembered
  // with an account-scoped revision. Never render stale data on fast return.
  useFocusEffect(useCallback(() => {
    inboxFocusedRef.current = true;
    if (profileId && connectOnline) {
      const synced = lastInboxSyncRef.current;
      if (synced.context !== connectContext ||
          synced.revision !== connectInboxRevision(profileId) ||
          Date.now() - synced.at >= 15_000) {
        void loadRef.current();
      }
    }
    return () => { inboxFocusedRef.current = false; };
  }, [profileId, connectContext, connectOnline]));

  const refreshInboxOnSignal = useCallback(() => {
    if (!inboxFocusedRef.current || !connectOnline || refreshDebounceRef.current) return;
    refreshDebounceRef.current = setTimeout(() => {
      refreshDebounceRef.current = null;
      if (inboxFocusedRef.current) void loadRef.current();
    }, 180);
  }, [connectOnline]);

  useEffect(() => () => {
    if (refreshDebounceRef.current) {
      clearTimeout(refreshDebounceRef.current);
      refreshDebounceRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!profileId) return;
    return subscribeConnectInboxChanged(changedProfile => {
      if (changedProfile !== profileId) return;
      // No global message subscription needed for a first-contact push.
      // The authenticated RPC retrieves eligible threads and requests.
      invalidateBuklodConnectUnreadCaches('both');
      // Invalidate a snapshot already in flight; otherwise its older result
      // can briefly undo the latest activity before the debounced reload.
      ++loadSequenceRef.current;
      lastInboxSyncRef.current.at = 0;
      refreshInboxOnSignal();
    });
  }, [profileId, refreshInboxOnSignal]);

  // Inbox polling is only useful while Connect is visible. Background
  // badges still arrive through the existing realtime/notification paths.
  // An inactive tab must not keep issuing four expensive inbox reads.
  useFocusEffect(useCallback(() => {
    if (!profileId || !connectOnline) return;
    const pollTimer = setInterval(
      () => { void loadRef.current(); },
      SCALE_LIMITS.messagesInboxPollMs
    );
    return () => { clearInterval(pollTimer); };
  }, [profileId, connectOnline]));

  useEffect(() => {
    if (!profileId) {
      return;
    }

    const threadIds = personalRealtimeKey
      ? personalRealtimeKey.split(',')
      : [];
    const scopeIds = scopeRealtimeKey
      ? scopeRealtimeKey.split(',')
      : [];

    const chunks = (ids: string[], size = 100) => {
      const result: string[][] = [];
      for (let index = 0; index < ids.length; index += size) {
        result.push(ids.slice(index, index + size));
      }
      return result;
    };

    const releases: Array<() => void> = [];

    const registerSharedChannel = (
      kind: 'direct' | 'scope',
      ids: string[],
    ) => {
      if (!ids.length) return;

      const stableIds = [...ids].sort();
      const registryKey =
        `connect-hub:${kind}:${profileId}:${stableIds.join(',')}`;

      const release = acquireSharedRealtimeSubscription(
        registryKey,
        (payload: any) => {
          // Reorder a known thread/room before the inbox RPC roundtrip. The
          // authenticated RPC remains the source of truth for unread counts.
          const incoming = payload?.new;
          const activityId = String(
            kind === 'direct' ? incoming?.thread_id ?? '' : incoming?.scope_id ?? ''
          ).trim();
          if (activityId) {
            if (kind === 'direct') {
              setPersonal(current => applyConnectInboxRealtimeActivity(
                current, item => item.thread_id === activityId, incoming,
              ));
            } else {
              setRooms(current => applyConnectInboxRealtimeActivity(
                current, item => item.scope_id === activityId, incoming,
              ));
            }
          }
          // Realtime inserts must bypass the 10s inbox snapshot TTL.
          invalidateBuklodConnectUnreadCaches(kind);
          ++loadSequenceRef.current;
          lastInboxSyncRef.current.at = 0;
          refreshInboxOnSignal();
        },
        emit => {
          const channelName =
            `connect-hub:${kind}:${profileId}:${stableIds.join('-')}`;
          let channel = supabase.channel(channelName);

          for (const idChunk of chunks(stableIds)) {
            channel = channel.on(
              'postgres_changes',
              {
                event: 'INSERT',
                schema: 'public',
                table:
                  kind === 'direct'
                    ? 'buklod_connect_direct_messages'
                    : 'buklod_connect_scope_messages',
                filter:
                  kind === 'direct'
                    ? `thread_id=in.(${idChunk.join(',')})`
                    : `scope_id=in.(${idChunk.join(',')})`,
              },
              payload => emit(payload),
            );
          }

          const subscribed = channel.subscribe();
          return () => {
            void supabase.removeChannel(subscribed);
          };
        },
      );

      releases.push(release);
    };

    registerSharedChannel('direct', threadIds);
    registerSharedChannel('scope', scopeIds);

    return () => {
      for (const release of releases) {
        release();
      }
    };
  }, [
    profileId,
    personalRealtimeKey,
    scopeRealtimeKey,
    refreshInboxOnSignal,
  ]);

  useEffect(() => {
    const clean = query.trim();

    if (clean.length < 2) {
      setPeople([]);
      return;
    }

    let cancelled = false;

    const timer = setTimeout(async () => {
      const result = await (supabase as any).rpc(
        'buklod_connect_people_search',
        {
          _query: clean,
          _limit: 20,
        }
      );

      if (!cancelled && !result.error) {
        setPeople(result.data ?? []);
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const [callingUserId, setCallingUserId] =
    useState<string | null>(null);

  const callPerson = async (
    userId: string,
    threadId?: string | null
  ) => {
    if (!profileId || callingUserId) {
      return;
    }

    setCallingUserId(userId);

    try {
      if (!(await readConnectSafety(userId)).contact_allowed) { Alert.alert('Call unavailable','Direct contact is unavailable.'); return; }
      const callClient = await ensureBuklodStreamVideoClient();

      if (
        restoreActiveNonPttCallIfAny(
          callClient.state.calls
        )
      ) {
        return;
      }

      /*
       * Every ringing attempt gets a fresh ID, including search calls
       * before a direct thread has been resolved.
       */
      const callId =
        buildBuklodPersonalCallId(
          threadId || userId
        );

      const call = callClient.call('default', callId);

      await call.getOrCreate({
        ring: true,
        video: false,
        data: {
          members: [
            { user_id: profileId },
            { user_id: userId },
          ],
          custom: {
            buklod_call_scope: 'PERSONAL',
            buklod_call_mode: 'audio',
            buklod_call_source: 'SEARCH',
            buklod_thread_id: threadId ?? null,
          },
        },
      });
    } catch (error: any) {
      console.warn('BUKLOD search audio call:', error);

      Alert.alert(
        'Call unavailable',
        formatBuklodCallStartError(
          error
        )
      );
    } finally {
      setCallingUserId(null);
    }
  };

  const callPersonalRow = async (item: any) => {
    try {
      let targetUserId = String(
        item?.user_id ?? item?.other_user_id ?? ''
      ).trim();

      if (!targetUserId && item?.thread_id) {
        const details = await (supabase as any).rpc(
          'buklod_connect_direct_thread_details',
          { _thread_id: item.thread_id }
        );

        if (details.error) {
          throw details.error;
        }

        const d = Array.isArray(details.data)
          ? details.data[0]
          : details.data;

        targetUserId = String(
          d?.other_user_id ?? ''
        ).trim();
      }

      if (!targetUserId) {
        Alert.alert(
          'Call unavailable',
          'This member could not be identified.'
        );
        return;
      }

      await callPerson(
        targetUserId,
        item?.thread_id
      );
    } catch (error: any) {
      console.warn('BUKLOD personal row:', error);

      Alert.alert(
        'Call unavailable',
        'Could not start the call.'
      );
    }
  };

  // One navigation activation per rapid tap sequence; desktop docking remains supported.
  const lastInboxOpenRef = useRef<{ key: string; at: number } | null>(null);
  useFocusEffect(useCallback(() => { lastInboxOpenRef.current = null; }, []));
  const claimInboxOpen = (key: string) => {
    const last = lastInboxOpenRef.current;
    const now = Date.now();
    if (last && now - last.at < 650 && (Platform.OS !== 'web' || last.key === key)) return false;
    lastInboxOpenRef.current = { key, at: now };
    return true;
  };

  const openPerson = (
    userId: string,
    fullName?: string
  ) => {
    if (!userId || !claimInboxOpen(`person:${userId}`)) return;
    setQuery('');
    setPeople([]);

    if (tryOpenBuklodDesktopDock({
      kind: 'direct', threadId: 'new',
      targetUserId: userId, otherUserName: fullName ?? '',
    })) return;

    router.push({
      pathname: personalThreadPath as any,
      params: {
        threadId: 'new',
        targetUserId: userId,
        otherUserName: fullName ?? '',
      },
    } as any);
  };

  const openSuggestedContact = (
    contact: ConnectSuggestedContact
  ) => {
    if (contact.thread_id) {
      openPersonalThread(contact.thread_id, {
        thread_id: contact.thread_id,
        other_user_id: contact.user_id,
        other_user_name: contact.full_name,
        last_message: null,
        last_message_at: null,
        unread_count: contact.unread_count,
      });
      return;
    }

    openPerson(contact.user_id, contact.full_name);
  };

  const openPersonalThread = (
    threadId: string,
    item?: PersonalThread
  ) => {
    if (!threadId || !claimInboxOpen(`direct:${threadId}`)) return;
    if (tryOpenBuklodDesktopDock({
      kind: 'direct', threadId,
      otherUserName: item?.other_user_name ?? '',
      otherUserId: item?.other_user_id ?? '',
    })) return;

    router.push({
      pathname: personalThreadPath as any,
      params: {
        threadId,
        otherUserName: item?.other_user_name ?? '',
        otherUserId: item?.other_user_id ?? '',
      },
    } as any);
  };

  const openCommunityRoom = (
    scopeId: string,
    item?: CommunityRoom
  ) => {
    if (!scopeId || !claimInboxOpen(`community:${scopeId}`)) return;
    if (tryOpenBuklodDesktopDock({
      kind: 'community', scopeId,
      scopeName: item?.scope_name ?? '',
      scopeType: item?.scope_type ?? '',
    })) return;

    router.push({
      pathname: communityThreadPath as any,
      params: {
        scopeId,
        scopeName: item?.scope_name ?? '',
        scopeType: item?.scope_type ?? '',
        geoLevel: item?.geo_level ?? '',
      },
    } as any);
  };

  const filteredRooms = useMemo(
    () => sortConnectInboxByActivity(rooms.filter(room =>
      (!forcedScopeId || room.scope_id === forcedScopeId) &&
      matchesCommunityFilter(room, communityFilter, usesStandaloneMenu) &&
      matchesConnectInboxSearch(room, query)
    )),
    [rooms, forcedScopeId, communityFilter, query, usesStandaloneMenu],
  );

  const sortedPersonal = useMemo(
    () => sortConnectInboxByActivity(personal),
    [personal],
  );
  const isSearching = query.trim().length >= 2;
  const { requests: requestThreads, personal: regularThreads } = useMemo(()=>
    partitionConnectInboxThreads(sortedPersonal, requestThreadIds),[sortedPersonal,requestThreadIds]);
  // Search stays within the active inbox tab. Other users remain discoverable
  // in Personal, without duplicating existing threads or exposing Requests.
  useEffect(() => { onRequestCountChange?.(requestThreads.length); }, [onRequestCountChange, requestThreads.length]);
  const currentThreads = tab === 'requests' ? requestThreads : regularThreads;
  const personalListData = useMemo(()=>isSearching
    ? [
        ...currentThreads.filter(thread => matchesConnectInboxSearch(thread, query)),
        ...(tab === 'requests'
          ? []
          : people.filter(person => !personal.some(thread => thread.other_user_id === person.user_id))),
      ]
    : currentThreads,[isSearching,currentThreads,query,tab,people,personal]);

  const organizedRooms = useMemo(() => {
    const organized = organizeConnectInbox(filteredRooms, row=>`scope:${row.scope_id}`, preferences, inboxFilter, isSearching);
    return communityFilter === 'location' ? sortConnectLocationRooms(organized) : organized;
  }, [filteredRooms, preferences, inboxFilter, isSearching, communityFilter]);
  const organizedThreads = useMemo(()=>organizeConnectInbox(currentThreads.filter(row=>!isSearching||matchesConnectInboxSearch(row,query)), row=>`direct:${row.thread_id}`, preferences, inboxFilter, isSearching),[currentThreads,isSearching,query,preferences,inboxFilter]);
  const organizedPersonal = useMemo(()=>tab === 'requests' ? personalListData : [...organizedThreads, ...(isSearching && inboxFilter==='all' ? personalListData.filter((row): row is Person => 'user_id' in row && !('thread_id' in row)) : [])],[tab,personalListData,organizedThreads,isSearching,inboxFilter]);
  const inboxRows = useMemo(() => buildConnectInboxAdRows<CommunityRoom | PersonalThread | Person>(
    tab === 'community' ? organizedRooms : organizedPersonal,
    { enabled: !isSearching && !query.trim() && tab !== 'requests' && inboxFilter === 'all' && !isBuklodConnectStandalone, namespace: tab === 'community' ? `community_${communityFilter}` : 'personal' },
  ), [tab, organizedRooms, organizedPersonal, isSearching, query, communityFilter,inboxFilter]);
  const renderManage = (key:string,name:string,row:PersonalThread|CommunityRoom) => prefsReady && profileId ? (
    <Pressable accessibilityRole="button" accessibilityLabel={`Manage conversation ${name}`} onPress={()=>{setManageError('');setManageTarget({key,name,row,owner:profileId});}} style={{width:44,minHeight:48,alignItems:'center',justifyContent:'center'}}>
      <MaterialCommunityIcons name={preferences[key]?.pinned ? 'pin' : 'dots-vertical'} size={20} color={theme.textMuted}/>
    </Pressable>
  ) : null;

  const { cluster: clusterUnread, org: orgUnread } =
    communityUnreadTabCounts(rooms);
  const locationUnread = rooms.reduce((total, room) => total + (matchesCommunityFilter(room, 'location') ? n(room.unread_count) : 0), 0);

  const sectionLabel =
    communitySectionLabel(communityFilter);
  const renderHiblaHeader = (community: boolean) => (
    <>
      {/* Search first, with quick contacts and the real conversation list below. */}
      <View style={styles.searchDock}>
        <View style={styles.inboxHeader}>
          <ConnectInboxSearch
            inline
            inputRef={searchInputRef}
            value={query}
            onChangeText={setQuery}
            placeholder="Hanapin ang usapan o miyembro"
          />
          {!usesStandaloneMenu && <ConnectThemeSelectorButton />}
        </View>
      </View>
      <ConnectInboxTabs
        tab={tab}
        requestCount={requestThreads.length}
        hideRequests={usesStandaloneMenu}
        personalUnread={regularThreads.reduce((total, item) => total + n(item.unread_count), 0)}
        clusterUnread={clusterUnread}
        orgUnread={orgUnread}
        locationUnread={locationUnread}
        communityFilter={communityFilter}
        onTabChange={next=>{setTab(next);setInboxFilter('all');}}
        onCommunityFilterChange={next=>{setCommunityFilter(next);setInboxFilter('all');}}
      />
      {!usesStandaloneMenu && tab !== 'requests' && <View style={{flexDirection:'row',gap:8,paddingHorizontal:12,paddingVertical:6}}>
        {(['all','unread','archived'] as const).map(filter=><Pressable key={filter} accessibilityRole="tab" accessibilityState={{selected:inboxFilter===filter}} onPress={()=>setInboxFilter(filter)} style={{paddingHorizontal:12,minHeight:38,justifyContent:'center',borderRadius:14,backgroundColor:inboxFilter===filter?theme.accentSoft:theme.surface}}><Text style={{color:inboxFilter===filter?theme.accent:theme.textMuted,fontWeight:'700'}}>{filter==='all'?'All':filter==='unread'?'Unread':'Archived'}</Text></Pressable>)}
      </View>}
      {usesStandaloneMenu && tab !== 'requests' && inboxFilter !== 'all' && <Pressable accessibilityRole="button" accessibilityLabel="Clear conversation filter" onPress={()=>setInboxFilter('all')} style={{flexDirection:'row',alignItems:'center',alignSelf:'flex-start',gap:6,marginHorizontal:12,marginVertical:4,paddingHorizontal:10,minHeight:36,borderRadius:12,backgroundColor:theme.accentSoft}}><Text style={{color:theme.textPrimary,fontWeight:'700'}}>{inboxFilter==='unread'?'Unread':'Archived'}</Text><MaterialCommunityIcons name="close" size={16} color={theme.textPrimary}/></Pressable>}
      {/* Standalone Connect keeps the suggested photo rail available on
          Personal, Cluster and Org inboxes. Search/filter results stay scoped
          to the selected tab; Requests and embedded scope screens are unchanged. */}
      {((tab === 'personal' && !community) ||
        (isBuklodConnectStandalone && tab === 'community' && !forcedScopeId)) &&
        !query.trim() && !isSearching && inboxFilter==='all' && (
        <>
          <ConnectSuggestedContacts
            currentUser={profileId ? {
              user_id: profileId,
              full_name: String((profile as any)?.full_name ?? 'You'),
              avatar_url: (profile as any)?.avatar_url ?? null,
            } : null}
            contacts={suggestedContacts}
            onOpenContact={openSuggestedContact}
            // Saved Notes update the live status-note cache directly. Do not
            // refetch every thread/room/request merely to repaint a note.
          />
        </>
      )}
      {community && !forcedScopeId && !usesStandaloneMenu && (
        <ConnectCommunityFilters active={communityFilter} onChange={setCommunityFilter} />
      )}
      {community && !!sectionLabel && (
        <Text style={styles.sectionLabel}>{sectionLabel}</Text>
      )}
      {tab === 'requests' && !isSearching && (
        <Text style={styles.sectionLabel}>
          Mga unang mensahe mula sa hindi mo pa nakakausap. Kapag sumagot ka, lilipat sa Personal.
        </Text>
      )}
      {(isSearching || tab === 'requests') && (
        <Text style={styles.sectionTitle}>
          {isSearching ? 'Mga resulta' : 'Message Requests'}
        </Text>
      )}
    </>
  );


  // Preserve the same VirtualizedList across tab taps. Its header contains
  // the appearance modal and SDK ads; replacing the list destroys them mid-press.
  return (
    <ConnectThreadBackground style={styles.screen} genesisInbox>
      <View style={styles.body}>
        {usesStandaloneMenu && <ConnectThemeSelectorButton hideTrigger openRequest={themeOpenRequest} />}
        <FlatList
          onScroll={event => reportBuklodDashboardScroll('connect', event.nativeEvent.contentOffset.y)}
          scrollEventThrottle={64}
          ListHeaderComponent={renderHiblaHeader(tab === 'community')}
          data={inboxRows}
          keyExtractor={(item: any) => isConnectInboxAdRow(item)
            ? item.id
            : String(tab === 'community' ? item.scope_id : (item.thread_id ?? item.user_id))
          }
          initialNumToRender={FLATLIST_TUNING.inbox.initialNumToRender}
          maxToRenderPerBatch={FLATLIST_TUNING.inbox.maxToRenderPerBatch}
          updateCellsBatchingPeriod={FLATLIST_TUNING.inbox.updateCellsBatchingPeriod}
          windowSize={FLATLIST_TUNING.inbox.windowSize}
          removeClippedSubviews={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={refresh}
              tintColor={theme.accent}
            />
          }
          contentContainerStyle={tab === 'community' ? styles.communityListContent : styles.listContent}
          keyboardShouldPersistTaps="always"
          ListEmptyComponent={(
            <View style={styles.empty}>
              {!isSearching ? <GenesisEditorialArtwork variant="community" /> : null}
              <Text style={styles.emptyTitle}>
                {tab !== 'requests' && inboxFilter !== 'all' ? (inboxFilter==='archived'?'No archived conversations':'No unread conversations') : tab === 'community'
                  ? (isSearching ? 'Walang tumugmang usapan' : 'No community rooms yet')
                  : isSearching ? 'Walang tumugmang usapan o miyembro'
                    : tab === 'requests' ? 'Walang message requests'
                      : 'No personal conversations yet'}
              </Text>
              {tab !== 'community' ? (
                <Text style={styles.emptyText}>
                  {tab === 'requests'
                    ? 'Dito lang lalabas ang unang mensahe ng taong wala ka pang dating usapan.'
                    : 'Search a BUKLOD user to start a personal conversation.'}
                </Text>
              ) : null}
            </View>
          )}
          renderItem={({ item, index }: any) => {
            if (isConnectInboxAdRow(item)) {
              // Separate, non-navigable row; the SDK owns the creative and click target.
              return <View style={{ paddingVertical: 2 }}>
                <BuklodAdMobBanner placement="messages" placementId={item.id} format="inline" maxHeight={50} requireViewport showLabel />
              </View>;
            }
            if (tab === 'community') {
              return (
                <>
                <BuklodFocusVisibleRow index={index}>
                  <View style={{flexDirection:'row',alignItems:'center',backgroundColor:theme.surface}}><View style={{flex:1}}>
                  <ConnectCommunityRow
                    scopeId={item.scope_id}
                    scopeName={item.scope_name}
                    scopeType={item.scope_type}
                    preview={item.scope_type === 'LOCAL' && isLocationWallShare(item.last_message) ? 'Open conversation' : connectMessagePreview(item.last_message)}
                    timeLabel={formatInboxTime(item.last_message_at)}
                    unreadCount={item.unread_count}
                    iconName={iconFor(item.scope_type)}
                    onPressRow={() => openCommunityRoom(item.scope_id, item)}
                  />
                  </View>{renderManage(`scope:${item.scope_id}`,item.scope_name,item)}</View>
                </BuklodFocusVisibleRow>
                </>
              );
            }
            const isPerson = Boolean(item.user_id) && !item.thread_id;
            const unread = isPerson ? 0 : n(item.unread_count);
            return (
              <>
              <BuklodFocusVisibleRow index={index}>
                <View style={{flexDirection:'row',alignItems:'center',backgroundColor:theme.surface}}><View style={{flex:1}}>
                <ConnectInboxRow
                  userId={isPerson ? item.user_id : item.other_user_id}
                  name={isPerson ? item.full_name : item.other_user_name}
                  avatarUri={isPerson ? item.avatar_url : item.other_avatar_url ?? null}
                  preview={isPerson ? 'Start personal conversation' : connectMessagePreview(item.last_message)}
                  timeLabel={!isPerson ? formatInboxTime(item.last_message_at) : undefined}
                  unreadCount={unread}
                  isSearchResult={isPerson}
                  onPressRow={() => isPerson
                    ? openPerson(item.user_id, item.full_name)
                    : openPersonalThread(item.thread_id, item)}
                />
                </View>{!isPerson && tab!=='requests' ? renderManage(`direct:${item.thread_id}`,item.other_user_name,item) : null}</View>
              </BuklodFocusVisibleRow>
              </>
            );
          }}
        />
        <Modal visible={!!manageTarget && manageTarget.owner===profileId} transparent animationType="fade" onRequestClose={()=>{if(!manageBusy)setManageTarget(null);}}>
          <View style={{flex:1,backgroundColor:'rgba(0,0,0,0.5)',justifyContent:'center',padding:24}}>
            <View style={{backgroundColor:theme.surface,borderRadius:16,padding:18,gap:10}}>
              <Text style={{fontSize:18,fontWeight:'700',color:theme.textPrimary}}>{manageTarget?.name}</Text>
              <Text style={{color:theme.textMuted}}>Conversation organization on this device only. Notifications remain unchanged.</Text>
              {manageTarget && <>
                <Pressable accessibilityRole="button" disabled={manageBusy} onPress={()=>void applyPreference(preferences[manageTarget.key]?.pinned?'unpin':'pin')} style={{minHeight:44,justifyContent:'center'}}><Text style={{color:theme.accent,fontWeight:'700'}}>{preferences[manageTarget.key]?.pinned?'Unpin':'Pin to top'}</Text></Pressable>
                <Pressable accessibilityRole="button" disabled={manageBusy} onPress={()=>void applyPreference(isInboxArchived(manageTarget.row,preferences[manageTarget.key])?'restore':'archive')} style={{minHeight:44,justifyContent:'center'}}><Text style={{color:theme.accent,fontWeight:'700'}}>{isInboxArchived(manageTarget.row,preferences[manageTarget.key])?'Restore to inbox':'Archive'}</Text></Pressable>
              </>}
              {!!manageError&&<Text accessibilityRole="alert" style={{color:theme.textPrimary}}>{manageError}</Text>}
              <Pressable accessibilityRole="button" disabled={manageBusy} onPress={()=>setManageTarget(null)} style={{minHeight:44,justifyContent:'center'}}><Text style={{color:theme.textMuted,fontWeight:'700'}}>{manageBusy?'Saving…':'Close'}</Text></Pressable>
            </View>
          </View>
        </Modal>
      </View>
    </ConnectThreadBackground>
  );
}
