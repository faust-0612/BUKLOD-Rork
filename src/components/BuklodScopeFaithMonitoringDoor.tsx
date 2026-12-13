import {useGenesisHomeColor,type GenesisHomeColor} from '@/features/season2/genesis/genesisHomeSurface';
/* BUKLOD_V28_R3_FAITH_MONITORING_DOOR: scoped data loads only after opening. */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import type { BuklodScope } from '@/lib/buklodScope';
import { scopeRouteParams } from '@/lib/buklodScopeManage';

export default function BuklodScopeFaithMonitoringDoor({ scope }: { scope: BuklodScope }) {
  const gc=useGenesisHomeColor();
  const styles=React.useMemo(()=>createStyles(gc),[gc]);
  if (!scope.show_faith_content) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Open Faith Monitoring"
      onPress={() => router.push({
        pathname: '/scope/faith-monitoring' as any,
        params: scopeRouteParams(scope.scope_id),
      } as any)}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.75 }]}
    >
      <View style={styles.icon}>
        <MaterialCommunityIcons name="book-check-outline" color={gc('#0874DE','accent')} size={26} />
      </View>
      <View style={styles.copy}>
        <Text style={styles.title}>Faith Monitoring</Text>
        <Text style={styles.subtitle}>Daily Reading, Devotion, BUKLOD Lesson and member progress</Text>
      </View>
      <MaterialCommunityIcons name="chevron-right" size={22} color={gc('#0874DE','accent')} />
    </Pressable>
  );
}
const createStyles=(gc:GenesisHomeColor)=>StyleSheet.create({
  card: { width: '100%', minHeight: 92, padding: 13, borderRadius: 16, borderWidth: 1,
    borderColor: gc('#DBE9F8', 'border'), backgroundColor: gc('#FFFFFF', 'card'), flexDirection: 'row',
    alignItems: 'center', gap: 10 },
  icon: { width: 48, height: 48, borderRadius: 13, backgroundColor: gc('#EAF4FF', 'inset'),
    justifyContent: 'center', alignItems: 'center' },
  copy: { flex: 1, minWidth: 0, gap: 4 },
  title: { fontSize: 14, fontWeight: '900', color: gc('#113C72', 'ink') },
  subtitle: { fontSize: 11, lineHeight: 17, color: gc('#596F8D', 'muted') },
});
