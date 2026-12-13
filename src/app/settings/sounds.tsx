import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useBuklodPresentation } from '@/hooks/useBuklodPresentation';
import type { BuklodThemeRoles } from '@/lib/buklodTheme';
import {
  DEFAULT_BUKLOD_SOUND_SETTINGS,
  BUKLOD_SOUND_PROFILES,
  getBuklodSoundSettings,
  playBuklodCue,
  saveBuklodSoundSettings,
  type BuklodSoundCategory,
  type BuklodSoundVolume,
  type BuklodSoundCue,
  type BuklodSoundSettings,
} from '@/lib/buklodSounds';

const choices: Array<{
  category: BuklodSoundCategory;
  title: string;
  details: string;
  preview?: BuklodSoundCue;
}> = [
  { category: 'messages', title: 'Messages', details: 'Incoming messages and confirmed sends', preview: 'message' },
  { category: 'calls', title: 'Outgoing calls', details: 'Ringback while your call is ringing; phone settings control incoming call alerts' },
  { category: 'submissions', title: 'Submissions & approvals', details: 'Submitted, approved and failed actions', preview: 'submission' },
  { category: 'community', title: 'Cluster & organization', details: 'Community updates and mentions', preview: 'community' },
  { category: 'achievements', title: 'Points & achievements', details: 'Rewards and milestones', preview: 'achievement' },
  { category: 'buttons', title: 'Button feedback', details: 'Optional subtle taps', preview: 'button' },
  { category: 'games', title: 'Kingdom & mini-game sounds', details: 'Movement, collecting, puzzles, victory, failure and unlocks', preview: 'achievement' },
];

export default function BuklodSoundSettingsScreen() {
  const {theme,scrollBottomInset}=useBuklodPresentation();
  const styles=useMemo(()=>createStyles(theme),[theme]);
  const saveLock=useRef(false);
  const [settings, setSettings] = useState<BuklodSoundSettings>(DEFAULT_BUKLOD_SOUND_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let mounted = true;
    void getBuklodSoundSettings().then(value => {
      if (mounted) setSettings(value);
    }).finally(() => {
      if (mounted) setLoading(false);
    });
    return () => { mounted = false; };
  }, []);

  const update = async <K extends keyof BuklodSoundSettings>(key: K, value: BuklodSoundSettings[K]) => {
    if (saveLock.current || loading) return;
    saveLock.current=true;
    const previous = settings;
    const next = { ...settings, [key]: value };
    setSettings(next);
    setSaving(true);
    try {
      await saveBuklodSoundSettings(next);
    } catch {
      setSettings(previous);
      Alert.alert('Could not save', 'Sound settings were not changed. Please try again.');
    } finally {
      saveLock.current=false;
      setSaving(false);
    }
  };

  return (
    <ScrollView style={styles.page} contentContainerStyle={[styles.content,{paddingBottom:Math.max(50,scrollBottomInset)}]}>
      <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.back}>
        <Text style={styles.backText}>‹ Back</Text>
      </Pressable>
      <Text style={styles.title}>BUKLOD Sounds</Text>
      <Text style={styles.help}>Choose your sound style and loudness. Separate controls below manage which events may play sounds.</Text>
      <View style={styles.group}>
        <Text style={styles.label}>Sound style</Text>
        <Text style={styles.sub}>All choices use existing BUKLOD sounds—no additional download required.</Text>
        <View style={styles.optionRow}>
          {BUKLOD_SOUND_PROFILES.map(item=><Pressable key={item.id} accessibilityRole="button"
            accessibilityState={{selected:settings.soundProfile===item.id}}
            disabled={loading||saving}
            onPress={()=>void update('soundProfile',item.id)}
            style={[styles.option,settings.soundProfile===item.id&&styles.selected]}>
            <Text style={styles.optionTitle}>{item.name}</Text>
            <Text style={styles.optionHint}>{item.hint}</Text>
          </Pressable>)}
        </View>
        <Text style={styles.sub}>Classic, Gentle and Celebration retain their existing sounds. New styles remix bundled tones; no extra download.</Text>
        <View style={styles.optionRow}>
          {([{cue:'message',label:'Message'},{cue:'community',label:'Community'},{cue:'achievement',label:'Achievement'}] as const).map(item=><Pressable key={item.cue} accessibilityRole="button" accessibilityLabel={'Preview selected style: '+item.label} disabled={loading||saving} onPress={()=>void playBuklodCue(item.cue,{preview:true})} style={styles.preview}><Text style={styles.previewText}>▶ {item.label}</Text></Pressable>)}
        </View>
      </View>
      <View style={styles.group}>
        <Text style={styles.label}>Playback volume</Text>
        <View style={styles.optionRow}>
          {([
            {id:'low',name:'Low'},
            {id:'balanced',name:'Balanced'},
            {id:'high',name:'High'},
          ] as const).map(item=><Pressable key={item.id}
            accessibilityRole="button" accessibilityState={{selected:settings.volumeLevel===item.id}}
            disabled={loading||saving}
            onPress={()=>void update('volumeLevel',item.id as BuklodSoundVolume)}
            style={[styles.option,settings.volumeLevel===item.id&&styles.selected]}>
            <Text style={styles.optionTitle}>{item.name}</Text>
          </Pressable>)}
        </View>
      </View>
      {choices.map(item => (
        <View style={styles.row} key={item.category}>
          <View style={styles.description}>
            <Text style={styles.label}>{item.title}</Text>
            <Text style={styles.sub}>{item.details}</Text>
            {!!item.preview && (
              <Pressable
                accessibilityRole="button"
                disabled={loading||saving}
                onPress={() => void playBuklodCue(item.preview!,{preview:true})}
                style={styles.preview}
              >
                <Text style={styles.previewText}>▶ Test sound</Text>
              </Pressable>
            )}
          </View>
          <Switch
            disabled={loading || saving}
            value={settings[item.category]}
            onValueChange={value => void update(item.category, value)}
            trackColor={{ false: theme.border, true: theme.accent }}
          />
        </View>
      ))}
      <View style={styles.row}>
        <View style={styles.description}>
          <Text style={styles.label}>Quiet hours · 10 PM–7 AM</Text>
          <Text style={styles.sub}>Silence optional app feedback overnight. Urgent alerts and phone system controls remain separate.</Text>
        </View>
        <Switch
          disabled={loading || saving}
          value={settings.quietHours}
          onValueChange={value => void update('quietHours', value)}
        />
      </View>
      <Text style={styles.foot}>For notification sounds while BUKLOD is closed, use the Android/iOS notification channel and Do Not Disturb settings. Call ringing is managed by your phone and Stream calling service.</Text>
    </ScrollView>
  );
}

const createStyles=(theme:BuklodThemeRoles)=>StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.canvas },
  content: { padding: 20, paddingBottom: 50, gap: 12 },
  back: { paddingVertical: 8, alignSelf: 'flex-start' },
  backText: { color: theme.textPrimary, fontSize: 16, fontWeight: '700' },
  title: { color: theme.textPrimary, fontSize: 25, fontWeight: '800' },
  help: { color: theme.textSecondary, fontSize: 14, lineHeight: 21, marginBottom: 10 },
  row: { backgroundColor: theme.surface, borderRadius: 16, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
  description: { flex: 1 },
  label: { color: theme.textPrimary, fontWeight: '700', fontSize: 15 },
  sub: { color: theme.textSecondary, fontSize: 12, lineHeight: 17, marginTop: 4 },
  preview: { paddingVertical: 8, alignSelf: 'flex-start', marginTop: 3 },
  previewText: { color: theme.textPrimary, fontWeight: '700', fontSize: 12 },
  foot: { color: theme.textMuted, lineHeight: 19, fontSize: 12, padding: 8 },
  group:{padding:16,backgroundColor:theme.surface,borderRadius:13,gap:9},
  optionRow:{flexDirection:'row',flexWrap:'wrap',gap:8},
  option:{flex:1,minWidth:90,padding:11,borderRadius:10,borderWidth:1,borderColor:theme.border,
    backgroundColor:theme.surfaceElevated,alignItems:'center',gap:3},
  selected:{backgroundColor:theme.accentSoft,borderColor:theme.accent,borderWidth:2},
  optionTitle:{color:theme.textPrimary,fontWeight:'900',fontSize:12},
  optionHint:{color:theme.textSecondary,fontSize:10,textAlign:'center'},
});
