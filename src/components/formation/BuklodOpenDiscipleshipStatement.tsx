import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useBuklodTheme } from '@/providers/BuklodThemeProvider';
import { OPEN_DISCIPLESHIP } from '@/lib/buklodOpenDiscipleship';

export default function BuklodOpenDiscipleshipStatement({ initiallyExpanded = false }: { initiallyExpanded?: boolean }) {
  const { theme } = useBuklodTheme();
  const [expanded, setExpanded] = useState(initiallyExpanded);
  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <Text style={[styles.title, { color: theme.textPrimary }]}>{OPEN_DISCIPLESHIP.title}</Text>
      <Text style={[styles.motto, { color: theme.accent }]}>{OPEN_DISCIPLESHIP.motto}</Text>
      <Text style={[styles.body, { color: theme.textSecondary }]}>{OPEN_DISCIPLESHIP.statement[0]}</Text>
      {expanded && OPEN_DISCIPLESHIP.statement.slice(1).map((paragraph) => (
        <Text key={paragraph} style={[styles.body, { color: theme.textSecondary }]}>{paragraph}</Text>
      ))}
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
        onPress={() => setExpanded(value => !value)} style={styles.action}>
        <Text style={[styles.link, { color: theme.accent }]}>{expanded ? 'Show less' : 'Read our official position'}</Text>
      </Pressable>
    </View>
  );
}
const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: 16, marginVertical: 10, gap: 8 },
  title: { fontWeight: '800', fontSize: 18, lineHeight: 25 },
  motto: { fontWeight: '700', fontSize: 14, lineHeight: 21 },
  body: { fontSize: 14, lineHeight: 22 },
  action: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  link: { fontWeight: '800', fontSize: 14 },
});
