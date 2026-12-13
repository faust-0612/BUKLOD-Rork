import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';

import {
  getCommunityPublishNotice,
  subscribeCommunityPublishQueue,
} from '@/lib/buklodCommunityPublishQueue';

export function BuklodPublishBanner() {
  const {user}=useAuth();
  const ownerId=user?.id??'';
  return ownerId?<OwnedPublishBanner key={ownerId} ownerId={ownerId}/>:null;
}

function OwnedPublishBanner({ownerId}:{ownerId:string}) {
  const [notice, setNotice] = useState(()=>getCommunityPublishNotice(ownerId));

  useEffect(() => {
    return subscribeCommunityPublishQueue(ownerId,jobs => {
      const active =
        jobs.find(job => job.status === 'running') ??
        jobs.find(job => job.status === 'error') ??
        jobs[0];
      setNotice(active?.notice ?? null);
    });
  }, [ownerId]);

  if (!notice) {
    return null;
  }

  return (
    <View
      pointerEvents="none"
      accessibilityRole="text"
      accessibilityLabel={notice}
      style={styles.banner}
    >
      <Text numberOfLines={1} style={styles.text}>
        {notice}
      </Text>
    </View>
  );
}

export default BuklodPublishBanner;

const styles = StyleSheet.create({
  banner: {
    minHeight: 26,
    paddingHorizontal: 12,
    paddingVertical: 4,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#315b43',
  },
  text: {
    color: '#ffffff',
    fontSize: 11,
    lineHeight: 16,
    fontWeight: '800',
    textAlign: 'center',
  },
});
