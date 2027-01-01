import React, { useCallback, useEffect, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { NO_NETWORK } from '@/lib/buklodNetworkQuality';
import { useNetwork } from '@/providers/NetworkProvider';

export function networkBannerVisible(status: string, reachable: boolean | null) {
  return status === 'offline' || (status === 'degraded' && reachable === false);
}

export function NetworkLabel() {
  return <Text accessibilityLiveRegion="polite" numberOfLines={1} style={styles.label}>{NO_NETWORK}</Text>;
}

// The root banner owns confirmed outages. A DNS error can precede NetInfo.
export function BuklodNetworkNotice({ retry }: { retry?: (() => void) | null }) {
  const { status, isInternetReachable } = useNetwork();
  if (networkBannerVisible(status, isInternetReachable)) return null;
  return retry ? <Pressable accessibilityRole="button" accessibilityHint="Try again" hitSlop={10}
    onPress={retry} style={styles.pill}><NetworkLabel /></Pressable>
    : <View pointerEvents="none" style={styles.pill}><NetworkLabel /></View>;
}

const styles = StyleSheet.create({
  pill: { alignSelf: 'center', backgroundColor: '#EFF4F2', borderRadius: 10, paddingVertical: 3, paddingHorizontal: 10 },
  label: { color: '#324D43', fontSize: 12, fontWeight: '600', lineHeight: 17, textAlign: 'center' },
});

// Only reads use this hook. No timer, extra network listener, write replay or
// automatic retry for domain errors. Consume at most one retry per outage.
export function useReconnectRead(
  owner: string | undefined,
  busy: boolean,
  read: (offline: boolean, before?: string) => Promise<'offline' | void>,
) {
  const { online, status, isInternetReachable } = useNetwork();
  const offline = networkBannerVisible(status, isInternetReachable);
  const offlineRef = useRef(offline);
  offlineRef.current = offline;
  const state = useRef({ active: false, running: false, disconnected: false, waiting: false, before: undefined as string | undefined });
  useFocusEffect(useCallback(() => {
    const current = { active: true, running: false, disconnected: offlineRef.current, waiting: false, before: undefined };
    state.current = current;
    return () => { current.active = false; };
  }, [owner]));
  const refresh = useCallback(async (before?: string) => {
    const current = state.current;
    if (!current.active || current.running) return;
    current.running = true;
    current.waiting = false;
    current.before = before;
    try { current.waiting = (await read(offlineRef.current, before)) === 'offline'; }
    finally { current.running = false; }
  }, [read]);

  useEffect(() => {
    const current = state.current;
    if (!owner || !current.active) return;
    if (offline) { current.disconnected = true; return; }
    if (!online || !current.disconnected || busy || current.running) return;
    current.disconnected = false;
    if (current.waiting) void refresh(current.before);
  }, [owner, offline, online, busy, refresh]);
  return refresh;
}
