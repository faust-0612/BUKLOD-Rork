import React from 'react';
import {useGenesisHomeColor,type GenesisHomeColor} from '@/features/season2/genesis/genesisHomeSurface';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { colors } from '@/lib/theme';

type ActionItem = {
  id: string;
  title: string;
  subtitle?: string;
  tone?: 'default' | 'warning' | 'critical';
  onPress?: () => void;
};

type Props = {
  title?: string;
  items: ActionItem[];
  emptyLabel?: string;
};

/**
 * Reusable slot for future NEEDS ACTION / ACTION CENTER items.
 * Phase 1: only renders when real items are supplied.
 */
export default function BuklodScopeActionCenterSlot({
  title = 'NEEDS ACTION',
  items,
  emptyLabel,
}: Props) {
  const gc=useGenesisHomeColor();
  const styles=React.useMemo(()=>createStyles(gc),[gc]);
  if (!items.length) {
    if (!emptyLabel) return null;

    return (
      <View style={styles.card}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.empty}>{emptyLabel}</Text>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{title}</Text>
      {items.map((item) => {
        const body = <>

          <MaterialCommunityIcons
            name="alert-circle-outline"
            size={18}
            color={
              item.tone === 'critical'
                ? gc('#B42318','critical')
                : item.tone === 'warning'
                  ? gc('#B45309','warning')
                  : gc(colors.greenDark,'accent')
            }
          />
          <View style={styles.copy}>
            <Text style={styles.itemTitle}>{item.title}</Text>
            {item.subtitle ? (
              <Text style={styles.itemSubtitle}>{item.subtitle}</Text>
            ) : null}
          </View>
        {item.onPress ? <MaterialCommunityIcons name="chevron-right" size={22} color={gc(colors.greenDark,'accent')} /> : null}
        </>;
        return item.onPress ? (
          <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={item.title}
            accessibilityHint={item.subtitle || 'Open related action'} onPress={item.onPress}
            style={({pressed}) => [styles.row, styles.actionable, pressed && styles.pressed]}>{body}</Pressable>
        ) : <View key={item.id} style={styles.row}>{body}</View>;
      })}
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
    gap: 10,
  },
  title: {
    color: gc('#173B2F', 'ink'),
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  empty: {
    color: gc(colors.muted, 'muted'),
    fontSize: 12,
    lineHeight: 18,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  actionable: { minHeight: 48, paddingVertical: 8, alignItems: 'center' },
  pressed: { opacity: 0.72 },
  copy: {
    flex: 1,
    gap: 2,
  },
  itemTitle: {
    color: gc('#173B2F', 'ink'),
    fontSize: 13,
    fontWeight: '700',
  },
  itemSubtitle: {
    color: gc(colors.muted, 'muted'),
    fontSize: 11,
    lineHeight: 16,
  },
});
