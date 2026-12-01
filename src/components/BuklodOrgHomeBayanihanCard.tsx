import {useGenesisHomeColor,type GenesisHomeColor} from '@/features/season2/genesis/genesisHomeSurface';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';

export default function BuklodOrgHomeBayanihanCard() {
  const gc=useGenesisHomeColor();
  const styles=React.useMemo(()=>createStyles(gc),[gc]);
  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>BUKLOD BAYANIHAN</Text>
      <Text style={styles.title}>Request assistance</Text>
      <Text style={styles.body}>
        Bayanihan is a separate ₱ ledger from BUKLOD Points. Open this portal
        for availability, instructions, benefits, policy, required documents,
        and your request status.
      </Text>
      <Pressable
        onPress={() => router.push('/bayanihan' as any)}
        style={styles.button}
      >
        <Text style={styles.buttonText}>OPEN BAYANIHAN</Text>
      </Pressable>
    </View>
  );
}

const createStyles=(gc:GenesisHomeColor)=>StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: gc('#DCE5E0', 'border'),
    backgroundColor: gc('#FFFFFF', 'card'),
    padding: 14,
    gap: 8,
  },
  eyebrow: {
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.8,
    color: gc('#61766C', 'gold'),
  },
  title: { fontSize: 16, fontWeight: '900', color: gc('#173B2F', 'ink') },
  body: { fontSize: 12, lineHeight: 18, color: gc('#5F6F67', 'muted') },
  button: {
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: gc('#2D6A4F', 'button'),
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { color: '#FFFFFF', fontWeight: '900', fontSize: 11 },
});
