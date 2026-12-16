import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Redirect, Slot } from 'expo-router';
import { useBuklodScope } from '@/providers/BuklodScopeProvider';

/**
 * Personal Show Faith opt-out applies to EVERY scope, including religious
 * organizations and admin roles. Do not mount faith screens while the
 * account's server-derived preference is OFF or cannot be resolved.
 */
export function BuklodFaithRouteBoundary({ children }: { children: React.ReactNode }) {
  const { activeScope, loading, refresh } = useBuklodScope();

  // The provider only exposes activeScope for the current account. A
  // background refresh must not unmount an already authorized reader.
  if (!activeScope) {
    return (
      <View style={styles.waiting}>
        {loading ? <><ActivityIndicator color="#2F7A4F" />
        <Text style={styles.message}>Checking content preference…</Text></> : <>
          <Text style={styles.message}>No verified content preference is available. Reconnect to check access.</Text>
          <Pressable accessibilityRole="button" onPress={()=>void refresh()} style={{padding:12}}><Text style={styles.message}>RETRY</Text></Pressable>
        </>}
      </View>
    );
  }

  if (!activeScope.show_faith_content) {
    return <Redirect href="/hub" />;
  }

  return <>{children}</>;
}

export default function BuklodFaithRouteLayout() {
  return (
    <BuklodFaithRouteBoundary>
      <Slot />
    </BuklodFaithRouteBoundary>
  );
}

const styles = StyleSheet.create({
  waiting: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    gap: 12,
  },
  message: { color: '#50675A', fontSize: 13 },
});
