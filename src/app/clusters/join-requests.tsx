import React, {
  useCallback,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  AppState,
  Alert,
  RefreshControl,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import BuklodPortalScrollView from '@/components/BuklodPortalScrollView';
import {
  Stack,
  useFocusEffect,
  useLocalSearchParams,
} from 'expo-router';
import ClusterManageGate from '@/components/ClusterManageGate';
import {
  getClusterRequests,
  reviewClusterRequest,
  type ClusterRequest,
} from '@/lib/buklodClusters';
import { withBuklodTimeout } from '@/lib/buklodAsyncTimeout';
import { useBuklodScope } from '@/providers/BuklodScopeProvider';
import { readClusterScopeId } from '@/lib/buklodCluster';

export default function ClusterJoinRequestsScreen() {
  const params = useLocalSearchParams();
  const scopeId = readClusterScopeId(
    params as Record<string, unknown>
  );

  return (
    <>
      <Stack.Screen options={{ title: 'Join Requests' }} />
      <ClusterManageGate scopeId={scopeId}>
        {() => <RequestsList key={scopeId} scopeId={scopeId} />}
      </ClusterManageGate>
    </>
  );
}

function RequestsList({ scopeId }: { scopeId: string }) {
  const { membershipRevision } = useBuklodScope();
  const [requests, setRequests] = useState<ClusterRequest[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const generation = useRef(0);
  const reviewing = useRef(false);

  const load = useCallback(async (quiet = false) => {
    const current = ++generation.current;
    if (!quiet) setLoading(true);
    setLoadError('');
    try {
      const rows = await withBuklodTimeout(getClusterRequests(scopeId), 8000, 'Cluster approval queue');
      if (current === generation.current) setRequests(rows);
    } catch (error: any) {
      if (current === generation.current) {
        setRequests([]);
        setLoadError(error?.message || 'Could not load requests.');
      }
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }, [scopeId]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => { generation.current += 1; };
  }, [load, membershipRevision]));

  useFocusEffect(useCallback(() => {
    let running = false;
    const timer = setInterval(() => {
      if (running || reviewing.current || AppState.currentState !== 'active') return;
      running = true;
      void load(true).finally(() => { running = false; });
    }, 20000);
    return () => clearInterval(timer);
  }, [load]));

  const review = async (userId: string, approve: boolean) => {
    if (reviewing.current) return;
    reviewing.current = true;
    setBusy(true);
    try {
      await reviewClusterRequest(scopeId, userId, approve);
      await load();
    } catch (error: any) {
      Alert.alert('Join Requests', error?.message || 'Action failed.');
      await load();
    } finally {
      reviewing.current = false;
      setBusy(false);
    }
  };

  return (
    <BuklodPortalScrollView contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}>
      {loading ? (
        <ActivityIndicator accessibilityLabel="Checking join requests" />
      ) : loadError ? (
        <View>
          <Text style={styles.muted}>Unable to verify pending requests. {loadError}</Text>
          <Pressable accessibilityRole="button" onPress={() => void load()}>
            <Text style={styles.name}>Retry</Text>
          </Pressable>
        </View>
      ) : requests.length === 0 ? (
        <Text style={styles.muted}>No pending requests.</Text>
      ) : (
        requests.map((request) => (
          <View key={request.user_id} style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{request.full_name}</Text>
              <Text style={styles.meta}>
                Requested{' '}
                {request.requested_at
                  ? new Date(request.requested_at).toLocaleString()
                  : 'recently'}
              </Text>
            </View>
            <View style={styles.actions}>
              <Pressable
                disabled={busy}
                onPress={() => void review(request.user_id, true)}
                style={styles.approve}
              >
                <Text style={styles.btnText}>APPROVE</Text>
              </Pressable>
              <Pressable
                disabled={busy}
                onPress={() => void review(request.user_id, false)}
                style={styles.reject}
              >
                <Text style={styles.rejectText}>REJECT</Text>
              </Pressable>
            </View>
          </View>
        ))
      )}
    </BuklodPortalScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 18,
    gap: 10,
    backgroundColor: '#F4F7F5',
  },
  row: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E1E7E3',
    borderRadius: 14,
    padding: 13,
    gap: 8,
  },
  name: {
    color: '#243C31',
    fontWeight: '900',
  },
  meta: {
    color: '#748079',
    fontSize: 12,
  },
  muted: {
    color: '#748079',
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
  },
  approve: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#2D6A4F',
  },
  reject: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#2D6A4F',
    backgroundColor: '#FFFFFF',
  },
  btnText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '900',
  },
  rejectText: {
    color: '#2D6A4F',
    fontSize: 10,
    fontWeight: '900',
  },
});
