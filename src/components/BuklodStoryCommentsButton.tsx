import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { buklodVisual } from '@/lib/buklodVisual';

const GLYPH_DIAMETER = 38;
// Retain the visual center and keep the whole target above the metadata footer.
const TARGET_INSET = (buklodVisual.size.touch - GLYPH_DIAMETER) / 2;
type Props = { onPress: () => void; footerHeight: number };

export default function BuklodStoryCommentsButton({ onPress, footerHeight }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Open story comments"
      onPress={onPress}
      style={[styles.target, {
        right: Math.max(0, 5 - TARGET_INSET),
        bottom: footerHeight + Math.max(1, 6 - TARGET_INSET),
      }]}
    >
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none" style={styles.circle}>
        <MaterialCommunityIcons name="comment-text-outline" size={21} color="#FFFFFF" />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  target: {
    position: 'absolute',
    width: buklodVisual.size.touch,
    height: buklodVisual.size.touch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circle: {
    width: GLYPH_DIAMETER,
    height: GLYPH_DIAMETER,
    borderRadius: GLYPH_DIAMETER / 2,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
