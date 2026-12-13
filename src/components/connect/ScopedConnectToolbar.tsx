import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useConnectTheme } from '@/providers/ConnectThemeProvider';

type Section = 'home' | 'community' | 'connect';
type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];
const TABS: { key: Section; label: string; icon: IconName }[] = [
  { key: 'home', label: 'Home', icon: 'home-outline' },
  { key: 'community', label: 'Community', icon: 'account-group-outline' },
  { key: 'connect', label: 'Connect', icon: 'message-text-outline' },
];
type Props = {
  onSection: (section: Section) => void;
  onSearch?: () => void;
  onFiles?: () => void;
  callSlot?: React.ReactNode;
  appearanceSlot?: React.ReactNode;
};

// Single shared native/web row; the options panel occupies space only while open.
export function ScopedConnectToolbar({ onSection, onSearch, onFiles, callSlot, appearanceSlot }: Props) {
  const { theme } = useConnectTheme();
  const [open, setOpen] = useState(false);
  const action = (label: string, icon: IconName, handler: () => void) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label}
      onPress={() => { setOpen(false); handler(); }}
      style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: 12, gap: 10 }}>
      <MaterialCommunityIcons name={icon} size={21} color={theme.accent} />
      <Text style={{ flex: 1, color: theme.textPrimary, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
  return <View style={{ backgroundColor: theme.headerSurface, borderBottomWidth: 1, borderBottomColor: theme.borderSubtle }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: 6, gap: 3 }}>
      <View style={{ flex: 1, minWidth: 0, flexDirection: 'row' }}>
        {TABS.map(tab => <Pressable key={tab.key} accessibilityRole="tab" accessibilityLabel={tab.label}
          accessibilityState={{ selected: tab.key === 'connect' }}
          onPress={() => { setOpen(false); onSection(tab.key); }}
          style={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2,
            borderBottomColor: tab.key === 'connect' ? theme.accent : 'transparent' }}>
          <MaterialCommunityIcons name={tab.icon} size={23} color={tab.key === 'connect' ? theme.accent : theme.textPrimary} />
        </Pressable>)}
      </View>
      {callSlot}
      <Pressable accessibilityRole="button" accessibilityLabel="Conversation options" accessibilityState={{ expanded: open }}
        onPress={() => setOpen(value => !value)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
        <MaterialCommunityIcons name="dots-vertical" size={24} color={theme.textPrimary} />
      </Pressable>
    </View>
    {open && <View style={{ borderTopWidth: 1, borderTopColor: theme.borderSubtle, backgroundColor: theme.surface }}>
      {onSearch && action('Search messages and shared media', 'magnify', onSearch)}
      {onFiles && action('Group Files / Organizer Office', 'folder-outline', onFiles)}
      {appearanceSlot && <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: 12, gap: 10 }}>
        <Text style={{ flex: 1, color: theme.textPrimary, fontWeight: '600' }}>Chat appearance</Text>
        {appearanceSlot}
      </View>}
    </View>}
  </View>;
}
