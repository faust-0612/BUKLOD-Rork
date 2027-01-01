import React from 'react';
import { StyleSheet, View } from 'react-native';

import { NetworkLabel, networkBannerVisible } from './BuklodNetworkNotice';
import { NO_NETWORK } from '@/lib/buklodNetworkQuality';
import { useBuklodOfflineSync } from '@/providers/BuklodOfflineSyncProvider';
import { useNetwork } from '@/providers/NetworkProvider';

/**
 * A global banner is a connectivity warning, not a background work indicator.
 * Normal queue replays remain silent; per-feature pending status stays available.
 */
export function OfflineBanner() {
  const { status, isInternetReachable, pendingCount: queuePendingCount } = useNetwork();
  const { pendingCount: featurePendingCount } = useBuklodOfflineSync();

  if (status !== 'offline' && status !== 'degraded') {
    return null;
  }

  if (!networkBannerVisible(status, isInternetReachable)) return null;
  const pendingCount = queuePendingCount + featurePendingCount;
  const pendingHint = pendingCount > 0
    ? (status === 'offline' ? 'Offline • ' : 'Limited connection • ') + pendingCount + ' pending'
    : undefined;

  return (
    <View
      pointerEvents="none"
      accessibilityRole="text"
      accessibilityLabel={NO_NETWORK}
      accessibilityHint={pendingHint}
      style={[
        styles.banner,
        status === 'offline' ? styles.offline : styles.degraded,
      ]}
    >
      <NetworkLabel />
    </View>
  );
}

export default OfflineBanner;

const styles = StyleSheet.create({
  banner: {
    alignSelf: 'center',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  offline: { backgroundColor: '#EFF4F2' },
  degraded: { backgroundColor: '#EFF3F7' },
});
