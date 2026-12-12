import GenesisEditorialArtwork from '@/features/season2/genesis/GenesisEditorialArtwork';
import React from 'react';
import {isGenesisPreviewBuild} from '@/features/season2/genesis/genesisContract';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

/** Shared mobile/desktop entry points; reuse the existing household and family reading routes. */
export default function BuklodHomeUtilityCards() {
  return (
    <View style={{gap:8}}>
      <Pressable accessibilityRole="button" accessibilityLabel="Open My House (Bahay)"
        accessibilityHint="Open your existing household and personal tools"
        onPress={() => router.push('/personal-home' as any)}
        style={({ pressed }) => [styles.launcher, pressed && styles.pressed]}>
        <LinearGradient colors={isGenesisPreviewBuild() ? ['#142C35','#25554B','#33715A'] : ['#155E46','#287A60','#40966F']}
          start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.gradient}>
          <MaterialCommunityIcons name="home-variant-outline" size={30} color="#FFFFFF" />
          <View style={styles.copy}>
            <Text allowFontScaling style={styles.title}>My House · Bahay</Text>
            <Text allowFontScaling style={styles.subtitle}>Kasambahay · Rooms · Household tools</Text>
          </View>
          <MaterialCommunityIcons name="chevron-right" size={24} color="#FFFFFF" />
        </LinearGradient>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Open My Journey private notebook"
        onPress={()=>router.push('/profile/my-journey' as any)}
        style={({pressed})=>[styles.launcher,pressed&&styles.pressed]}>
        <LinearGradient colors={['#214C4A','#326E64']} start={{x:0,y:0}} end={{x:1,y:1}} style={styles.gradient}>
          <MaterialCommunityIcons name="book-open-page-variant" size={28} color="#FFFFFF"/>
          <View style={styles.copy}><Text style={styles.title}>My Journey · Personal Notebook</Text><Text style={styles.subtitle}>Private lifetime journal and activity history</Text></View>
          <MaterialCommunityIcons name="chevron-right" size={24} color="#FFFFFF"/>
        </LinearGradient>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Open Children's Story World"
      onPress={() => router.push('/children-stories' as any)}
      style={({ pressed }) => [styles.launcher, pressed && styles.pressed]}>
      <LinearGradient colors={isGenesisPreviewBuild() ? ['rgba(16,30,60,.88)','#283B68','#463D79'] : ['#203C75', '#567DB5', '#B18AB9']}
        start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.gradient}>
        <View style={styles.copy}>
          <Text allowFontScaling style={styles.kicker}>FAMILY READING</Text>
          <Text allowFontScaling style={styles.title}>Children's Story World</Text>
          <Text allowFontScaling style={styles.subtitle}>Filipino & English · Pakinggan at matuto</Text>
        </View>
        {isGenesisPreviewBuild()
          ? <GenesisEditorialArtwork variant="reading" />
          : <MaterialCommunityIcons name="book-open-page-variant" size={32} color="#FFFFFF" />}
      </LinearGradient>
      </Pressable>
    </View>
  );
}
const styles = StyleSheet.create({
  launcher: { width: '100%', borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: '#7C9DD1' },
  gradient: { minHeight: 76, paddingHorizontal: 12, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 12 },
  copy: { flex: 1, minWidth: 0, gap: 3 },
  kicker: { fontSize: 12, color: '#E4F6FC', fontWeight: '800', letterSpacing: 0.5 },
  title: { fontSize: 19, lineHeight: 25, fontWeight: '900', color: '#FFFFFF' },
  subtitle: { fontSize: 14, lineHeight: 20, color: '#F1F6FF' },
  pressed: { opacity: 0.78 },
});
