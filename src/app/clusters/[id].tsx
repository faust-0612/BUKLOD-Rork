import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import BuklodPortalScrollView from '@/components/BuklodPortalScrollView';

import {
  router,
  useLocalSearchParams,
} from 'expo-router';

import { enterScopedWorkspace } from '@/lib/buklodScopeRoute';

import { useBuklodScope } from '@/providers/BuklodScopeProvider';
import { useBuklodTheme } from '@/providers/BuklodThemeProvider';
import type { BuklodThemeRoles } from '@/lib/buklodTheme';

import {
  ClusterDetails,
  ClusterMember,
  ClusterPerson,
  ClusterRequest,
  ClusterVisibility,
  archiveCluster,
  getClusterDetails,
  getClusterMembers,
  getClusterRequests,
  inviteClusterMember,
  joinCluster,
  leaveCluster,
  removeClusterMember,
  respondClusterInvite,
  restoreCluster,
  reviewClusterRequest,
  searchClusterInviteCandidates,
  transferClusterAdmin,
  updateCluster,
} from '@/lib/buklodClusters';

function messageOf(error: unknown) {
  if (
    error &&
    typeof error === 'object' &&
    'message' in error
  ) {
    return String(
      (error as { message?: unknown })
        .message || 'Unknown error'
    );
  }

  return String(error || 'Unknown error');
}

function ActionButton({
  title,
  onPress,
  danger,
  outline,
  disabled,
}: {
  title: string;
  onPress: () => void;
  danger?: boolean;
  outline?: boolean;
  disabled?: boolean;
}) {
  const { theme } = useBuklodTheme();
  const styles = createStyles(theme);
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[
        styles.button,
        outline && styles.buttonOutline,
        danger && styles.buttonDanger,
        disabled && styles.disabled,
      ]}
    >
      <Text
        style={[
          styles.buttonText,
          outline && styles.buttonTextOutline,
          danger && styles.buttonTextDanger,
        ]}
      >
        {title}
      </Text>
    </Pressable>
  );
}

export default function ClusterDetailScreen() {
  const { theme } = useBuklodTheme();
  const styles = createStyles(theme);
  const opening = useRef(false);
  const params =
    useLocalSearchParams<{
      id?: string;
      fromInvite?: string;
    }>();

  const scopeId =
    typeof params.id === 'string'
      ? params.id
      : '';

  const fromInvite =
    params.fromInvite === '1' ||
    params.fromInvite === 'true';

  const { selectScope } =
    useBuklodScope();

  const [cluster, setCluster] =
    useState<ClusterDetails | null>(null);

  const [members, setMembers] =
    useState<ClusterMember[]>([]);

  const [requests, setRequests] =
    useState<ClusterRequest[]>([]);

  const [candidates, setCandidates] =
    useState<ClusterPerson[]>([]);

  const [inviteSearch, setInviteSearch] =
    useState('');

  const [loading, setLoading] =
    useState(true);

  const [refreshing, setRefreshing] =
    useState(false);
  const [loadError, setLoadError] = useState('');
  const loadGeneration = useRef(0);

  const [busy, setBusy] =
    useState(false);

  const [name, setName] =
    useState('');

  const [category, setCategory] =
    useState('');

  const [description, setDescription] =
    useState('');

  const [visibility, setVisibility] =
    useState<ClusterVisibility>('PUBLIC');

  const load = useCallback(
    async (refresh = false) => {
      const generation = ++loadGeneration.current;
      if (!scopeId) {
        setCluster(null);
        setLoadError('Cluster is unavailable.');
        setLoading(false);
        return;
      }

      let timer: ReturnType<typeof setTimeout> | undefined;
      if (refresh) {
        setRefreshing(true);
      } else {
        // Never render stale details belonging to a different Cluster.
        setCluster(null);
        setMembers([]);
        setRequests([]);
        setCandidates([]);
        setLoading(true);
      }
      setLoadError('');

      try {
        const info = await Promise.race<ClusterDetails | null>([
          getClusterDetails(scopeId),
          new Promise<ClusterDetails | null>((_, reject) => {
            timer = setTimeout(
              () => reject(new Error('Connection timed out. Please retry.')),
              10000,
            );
          }),
        ]);

        if (generation !== loadGeneration.current) return;
        if (!info) {
          setLoadError('Cluster information is unavailable. Retry the request.');
          if (!refresh) setCluster(null);
          return;
        }

        setCluster(info);
        setName(info.name || '');
        setCategory(info.category || '');
        setDescription(info.description || '');
        setVisibility(info.visibility);
        setMembers([]);
        setRequests([]);
      } catch (error) {
        if (generation === loadGeneration.current) {
          // Keep previously loaded data visible on a transient refresh failure.
          setLoadError(messageOf(error));
        }
      } finally {
        if (timer) clearTimeout(timer);
        if (generation === loadGeneration.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [scopeId]
  );

  useEffect(() => {
    void load();
    return () => { loadGeneration.current += 1; };
  }, [load]);

  const run = async (
    work: () => Promise<void>
  ) => {
    if (busy) return;

    setBusy(true);

    try {
      await work();
      await load(true);
    } catch (error) {
      Alert.alert(
        'Cluster',
        messageOf(error)
      );
    } finally {
      setBusy(false);
    }
  };

  const saveSettings = () =>
    run(async () => {
      if (!name.trim()) {
        throw new Error(
          'Cluster name is required.'
        );
      }

      await updateCluster(scopeId, {
        name,
        description,
        category,
        visibility,
      });

      Alert.alert(
        'Cluster',
        'Cluster settings saved.'
      );
    });

  const searchPeople = async () => {
    try {
      const rows =
        await searchClusterInviteCandidates(
          scopeId,
          inviteSearch
        );

      setCandidates(rows);
    } catch (error) {
      Alert.alert(
        'Invite members',
        messageOf(error)
      );
    }
  };

  const confirmRemove = (
    member: ClusterMember
  ) => {
    Alert.alert(
      'Remove member',
      `Remove ${member.full_name} from this Cluster?`,
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () =>
            void run(async () => {
              await removeClusterMember(
                scopeId,
                member.user_id
              );
            }),
        },
      ]
    );
  };

  const confirmTransfer = (
    member: ClusterMember
  ) => {
    Alert.alert(
      'Transfer Cluster Admin',
      `Make ${member.full_name} the Cluster Admin? You will remain a normal member.`,
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Transfer',
          onPress: () =>
            void run(async () => {
              await transferClusterAdmin(
                scopeId,
                member.user_id
              );
            }),
        },
      ]
    );
  };

  const confirmArchive = () => {
    Alert.alert(
      'Archive Cluster',
      'The Cluster will stop accepting new activity until restored.',
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Archive',
          style: 'destructive',
          onPress: () =>
            void run(async () => {
              await archiveCluster(
                scopeId
              );
            }),
        },
      ]
    );
  };

  const openClusterHome = async () => {
    if (opening.current) return;
    opening.current = true;
    try {
      await enterScopedWorkspace(selectScope, scopeId, {
        section: 'home',
        navigation: 'replace',
      });
    } finally {
      opening.current = false;
    }
  };

  const confirmLeave = () => {
    Alert.alert(
      'Leave Cluster',
      'Leave this Cluster?',
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Leave',
          style: 'destructive',
          onPress: () =>
            void run(async () => {
              await leaveCluster(
                scopeId
              );

              router.replace(
                '/clusters' as any
              );
            }),
        },
      ]
    );
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
        <Text style={styles.muted}>
          Loading Cluster...
        </Text>
      </View>
    );
  }

  if (!cluster) {
    return (
      <View style={styles.center}>
        <Text style={styles.notFound}>
          Cluster unavailable
        </Text>
        {!!loadError && <Text style={styles.muted}>{loadError}</Text>}
        <ActionButton title="RETRY" onPress={() => void load()} />

        <ActionButton
          title="BACK TO CLUSTERS"
          onPress={() =>
            router.replace(
              '/clusters' as any
            )
          }
        />
      </View>
    );
  }

  const membership =
    cluster.membership_status;

  return (
    <BuklodPortalScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() =>
            void load(true)
          }
        />
      }
    >
      {!!loadError && (
        <View>
          <Text style={styles.muted}>{loadError}</Text>
          <ActionButton title="RETRY" onPress={() => void load(true)} />
        </View>
      )}
      <View style={styles.hero}>
        <Text style={styles.eyebrow}>
          {fromInvite
            ? 'CLUSTER INVITATION'
            : 'CLUSTER HOME'}
        </Text>

        <Text style={styles.title}>
          {cluster.name}
        </Text>

        <Text style={styles.meta}>
          {cluster.category ||
            'Community Cluster'}
          {'  |  '}
          {cluster.visibility.replace(
            '_',
            ' '
          )}
          {'  |  '}
          {Number(
            cluster.member_count || 0
          ).toLocaleString()}
          {Number(cluster.member_count || 0) === 1 ? ' member' : ' members'}
        </Text>

        {!!cluster.description && (
          <Text style={styles.description}>
            {cluster.description}
          </Text>
        )}

        <View style={styles.statusRow}>
          <View style={styles.status}>
            <Text style={styles.statusText}>
              {cluster.scope_status}
            </Text>
          </View>

          {!!membership && (
            <View style={styles.status}>
              <Text style={styles.statusText}>
                {membership === 'ACTIVE' ? (cluster.is_admin ? 'ADMIN' : 'MEMBER') : membership}
              </Text>
            </View>
          )}
        </View>

        {!membership &&
          cluster.scope_status !==
            'ARCHIVED' &&
          cluster.visibility !==
            'INVITE_ONLY' && (
            <ActionButton
              title={
                cluster.visibility ===
                'PRIVATE'
                  ? 'REQUEST TO JOIN'
                  : 'JOIN CLUSTER'
              }
              disabled={busy}
              onPress={() =>
                void run(async () => {
                  const result =
                    await joinCluster(
                      scopeId
                    );

                  if (
                    result === 'PENDING'
                  ) {
                    Alert.alert(
                      'Request sent',
                      'Your request is waiting for Cluster Admin approval.'
                    );
                    return;
                  }

                  if (
                    result === 'ACTIVE'
                  ) {
                    await openClusterHome();
                  }
                })
              }
            />
          )}

        {!membership &&
          cluster.scope_status !==
            'ARCHIVED' &&
          cluster.visibility ===
            'INVITE_ONLY' && (
            <Text style={styles.inviteOnly}>
              This Cluster is invite-only.
              Ask a Cluster Admin to send
              you an invitation, then open
              this link again to accept.
            </Text>
          )}

        {membership === 'INVITED' && (
          <View style={styles.actions}>
            <ActionButton
              title="ACCEPT INVITATION"
              disabled={busy}
              onPress={() =>
                void run(async () => {
                  await respondClusterInvite(
                    scopeId,
                    true
                  );

                  await openClusterHome();
                })
              }
            />

            <ActionButton
              title="DECLINE"
              outline
              disabled={busy}
              onPress={() =>
                void run(async () => {
                  await respondClusterInvite(
                    scopeId,
                    false
                  );

                  router.replace(
                    '/clusters' as any
                  );
                })
              }
            />
          </View>
        )}

        {membership === 'PENDING' && (
          <ActionButton
            title="CANCEL JOIN REQUEST"
            outline
            disabled={busy}
            onPress={() =>
              void run(async () => {
                await leaveCluster(
                  scopeId
                );
              })
            }
          />
        )}

        {membership === 'ACTIVE' && (
          <View style={styles.actions}>
            <ActionButton
              title="OPEN CLUSTER HOME"
              disabled={busy}
              onPress={() =>
                void openClusterHome().catch(error => Alert.alert('Cluster Home', messageOf(error)))
              }
            />

            <ActionButton
              title="CLUSTER PROGRESS REPORT"
              outline
              disabled={busy}
              onPress={() =>
                router.push({
                  pathname: '/clusters/progress' as any,
                  params: { id: scopeId },
                } as any)
              }
            />

            <ActionButton
              title="LEAVE CLUSTER"
              danger
              outline
              disabled={busy}
              onPress={confirmLeave}
            />
          </View>
        )}
      </View>

      <View style={{ height: 50 }} />
    </BuklodPortalScrollView>
  );
}

const createStyles = (theme: BuklodThemeRoles) => StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: theme.canvas,
  },

  content: {
    padding: 16,
    gap: 10,
  },

  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    padding: 24,
    backgroundColor: theme.canvas,
  },

  hero: {
    backgroundColor: theme.cardSurface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 18,
    gap: 9,
  },

  eyebrow: {
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 1.5,
    color: theme.accent,
  },

  title: {
    fontSize: 28,
    lineHeight: 33,
    fontWeight: '900',
    color: theme.textPrimary,
  },

  meta: {
    color: theme.textSecondary,
    fontWeight: '700',
    fontSize: 12,
  },

  description: {
    color: theme.textSecondary,
    lineHeight: 20,
  },

  inviteOnly: {
    color: theme.textSecondary,
    lineHeight: 20,
    fontSize: 13,
  },

  statusRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },

  status: {
    backgroundColor: theme.surfaceMuted,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },

  statusText: {
    color: theme.textPrimary,
    fontSize: 10,
    fontWeight: '900',
  },

  adminStatus: {
    backgroundColor: theme.accentSoft,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },

  adminStatusText: {
    color: theme.accent,
    fontSize: 10,
    fontWeight: '900',
  },

  sectionTitle: {
    marginTop: 14,
    fontSize: 13,
    color: theme.textPrimary,
    fontWeight: '900',
    letterSpacing: 1,
  },

  card: {
    backgroundColor: theme.cardSurface,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 16,
    padding: 14,
    gap: 9,
  },

  label: {
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.7,
    color: theme.textSecondary,
    marginTop: 3,
  },

  input: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 11,
    backgroundColor: theme.inputSurface,
    paddingHorizontal: 12,
    color: theme.textPrimary,
  },

  multiline: {
    minHeight: 110,
    paddingTop: 11,
  },

  visibilityRow: {
    minHeight: 44,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: theme.border,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
  },

  visibilityActive: {
    borderColor: theme.accent,
    backgroundColor: theme.accentSoft,
  },

  visibilityText: {
    flex: 1,
    fontWeight: '800',
    color: theme.textPrimary,
  },

  checkText: {
    color: theme.accent,
    fontWeight: '900',
    fontSize: 10,
  },

  personCard: {
    backgroundColor: theme.cardSurface,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 14,
    padding: 13,
    gap: 8,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },

  personName: {
    color: theme.textPrimary,
    fontWeight: '900',
  },

  muted: {
    color: theme.textSecondary,
    fontSize: 12,
  },

  notFound: {
    color: theme.textPrimary,
    fontWeight: '900',
    fontSize: 20,
  },

  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },

  button: {
    minHeight: 39,
    paddingHorizontal: 13,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 11,
    backgroundColor: theme.buttonPrimary,
  },

  buttonOutline: {
    backgroundColor: theme.cardSurface,
    borderWidth: 1,
    borderColor: theme.accent,
  },

  buttonDanger: {
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.danger,
  },

  buttonText: {
    fontSize: 11,
    fontWeight: '900',
    color: theme.onAccent,
  },

  buttonTextOutline: {
    color: theme.accent,
  },

  buttonTextDanger: {
    color: theme.danger,
  },

  searchRow: {
    flexDirection: 'row',
    gap: 7,
  },

  searchInput: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 11,
    paddingHorizontal: 11,
    color: theme.textPrimary,
  },

  empty: {
    backgroundColor: theme.cardSurface,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 14,
    padding: 15,
  },

  disabled: {
    opacity: 0.45,
  },
});
