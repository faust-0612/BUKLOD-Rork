import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Image, Pressable, Text, View, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Asset } from 'expo-asset';
import { router, useFocusEffect } from 'expo-router';
import { setAudioModeAsync, setIsAudioActiveAsync, createAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useBuklodTheme } from '@/providers/BuklodThemeProvider';
import { EF_MAGAJ_TRACKS } from '@/data/efMagajMusic';
import { cachedMusicPresentation, refreshMusicPresentation } from '@/lib/efMagajPresentation';
import { DEFAULT_MUSIC_PRESENTATION, presentedMusicTracks } from '@/lib/efMagajPresentationModel';
import { isBuklodPttVoiceActive, requestBuklodAudioFocus, subscribeBuklodAudioFocus, subscribeBuklodPttVoiceActivity } from '@/lib/buklodAudioFocus';

const OWNER = 'ef-magaj-offline-music';
const seconds = (value: number) => {
  const n = Math.floor(Number.isFinite(value) ? Math.max(0, value) : 0);
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
};

// One app-lifetime session, allocated only when Music is first opened.
// Audio focus and PTT must still interrupt it after the screen is popped.
function createMusicSession() {
  const player = createAudioPlayer(null);
  const loaded = { current: null as string | null };
  const generation = { current: 0 };
  const interrupt = () => {
    generation.current++;
    player.pause();
    if (Platform.OS !== 'web') player.clearLockScreenControls();
  };
  subscribeBuklodAudioFocus(owner => { if (owner !== OWNER) interrupt(); });
  subscribeBuklodPttVoiceActivity(active => { if (active) interrupt(); });
  return { player, loaded, generation, interrupt };
}
let session: ReturnType<typeof createMusicSession> | undefined;
function getMusicSession() {
  return session ??= createMusicSession();
}

export default function OfflineMusicScreen() {
  const { theme } = useBuklodTheme();
  const [{ player, loaded, generation, interrupt }] = useState(getMusicSession);
  const status = useAudioPlayerStatus(player);
  const [selectedId, setSelectedId] = useState<string | null>(loaded.current ?? EF_MAGAJ_TRACKS[0]?.id ?? null);
  const [presentation, setPresentation] = useState(DEFAULT_MUSIC_PRESENTATION);
  const tracks = useMemo(() => presentedMusicTracks(EF_MAGAJ_TRACKS, presentation), [presentation]);
  const selected = tracks.findIndex(t => t.id === selectedId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ptt, setPtt] = useState(isBuklodPttVoiceActive);
  const focused = useRef(false);
  const pause = useCallback(() => {
    interrupt();
    setBusy(false);
  }, [interrupt]);
  useFocusEffect(useCallback(() => {
    focused.current = true;
    setBusy(false);
    if (loaded.current) setSelectedId(loaded.current);
    let cancelled = false;
    void (async () => {
      const cached = await cachedMusicPresentation();
      if (!cancelled) setPresentation(cached.presentation);
      try { const row = await refreshMusicPresentation(); if (!cancelled) setPresentation(row.presentation); } catch { /* Offline: retain last known good display settings. */ }
    })();
    return () => {
      cancelled = true;
      focused.current = false;
      generation.current += 1;
      // Invalidate pending starts without stopping an already playing song.
    };
  }, [player]));
  useEffect(() => {
    const unsubFocus = subscribeBuklodAudioFocus(owner => {
      if (owner !== OWNER) setBusy(false);
    });
    const unsubPtt = subscribeBuklodPttVoiceActivity(active => {
      setPtt(active);
      if (active) setBusy(false);
    });
    return () => { unsubFocus(); unsubPtt(); };
  }, [pause]);

  useEffect(() => {
    if (selected < 0) { pause(); loaded.current = null; setSelectedId(tracks[0]?.id ?? null); }
  }, [selected, tracks, pause]);
  const play = async (index: number) => {
    if (!focused.current || isBuklodPttVoiceActive()) return;
    const track = tracks[index];
    if (!track) return;
    const ticket = ++generation.current;
    const current = () => focused.current && ticket === generation.current && !isBuklodPttVoiceActive();
    setSelectedId(track.id);
    setBusy(true);
    setError('');
    try {
      player.pause();
      await setIsAudioActiveAsync(true);
      if (!current()) return;
      await setAudioModeAsync({ playsInSilentMode: true, shouldRouteThroughEarpiece: false, shouldPlayInBackground: true, interruptionMode: 'doNotMix' });
      if (!current()) return;
      if (loaded.current !== track.id) {
        loaded.current = null;
        const asset = Asset.fromModule(track.source);
        // Packaged/OTA assets must already be local for offline playback. Expo may
        // resolve the installed asset into its local cache without a network call.
        if (Platform.OS !== 'web' && !asset.localUri) await asset.downloadAsync();
        if (!current()) return;
        const source = Platform.OS === 'web' ? asset.uri : asset.localUri;
        if (!source || (Platform.OS !== 'web' && !source.startsWith('file:'))) throw new Error('This track is not available on this device yet. Complete the app update.');
        player.replace(source);
        loaded.current = track.id;
      }
      const started = Date.now();
      while (current() && !player.isLoaded && Date.now() - started < 5000) {
        await new Promise(resolve => setTimeout(resolve, 75));
      }
      if (!current()) return;
      if (!player.isLoaded) throw new Error('Unable to open this local audio file.');
      if (player.duration > 0 && player.currentTime >= player.duration - 0.2) await player.seekTo(0);
      if (!current()) return;
      requestBuklodAudioFocus(OWNER);
      if (Platform.OS !== 'web') {
        player.setActiveForLockScreen(true, { title: track.title, artist: track.artist || 'EF MAGAJ' });
      }
      player.play();
    } catch (e) {
      if (current()) setError(e instanceof Error ? e.message : 'Unable to play this track.');
    } finally {
      if (current()) setBusy(false);
    }
  };
  const active = tracks[selected];
  const playing = Boolean(status.playing && active?.id === loaded.current);
  const dur = Number(status.duration || 0);
  const pos = Number(status.currentTime || 0);
  const button = (label: string, icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'], action: () => void, disabled = false, main = false) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={action}
      style={{ minWidth: main ? 60 : 44, minHeight: main ? 60 : 44, alignItems: 'center', justifyContent: 'center', borderRadius: 32, backgroundColor: main ? theme.accent : theme.accentSoft, opacity: disabled ? 0.4 : 1 }}>
      <MaterialCommunityIcons name={icon} size={main ? 30 : 22} color={main ? theme.onAccent : theme.accent} />
    </Pressable>
  );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.canvas }} edges={['top','bottom']}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 }}>
        {button('Go back', 'arrow-left', () => router.back())}
        <View style={{ flex: 1 }}><Text style={{ fontSize: 22, fontWeight: '800', color: theme.textPrimary }}>{presentation.title}</Text>
          <Text style={{ fontSize: 12, color: theme.textSecondary }}>{presentation.album} • Offline album</Text></View>
      </View>
      <View style={{ margin: 12, marginTop: 0, padding: 18, borderRadius: 20, backgroundColor: theme.cardSurface, borderWidth: 1, borderColor: theme.border, gap: 14 }}>
        {active?.cover || presentation.cover ? <Image source={{uri:active?.cover || presentation.cover}} accessibilityLabel="Album cover" style={{width:130,height:130,borderRadius:15,alignSelf:'center'}}/> : <MaterialCommunityIcons name="music-circle-outline" size={60} color={theme.accent} style={{ alignSelf: 'center' }} />}
        <Text style={{ color: theme.textPrimary, textAlign: 'center', fontSize: 20, fontWeight: '800' }}>{active?.title ?? 'No tracks'}</Text>
        {active?.artist ? <Text style={{color:theme.textSecondary,textAlign:'center'}}>{active.artist}</Text> : null}
        {active?.description || presentation.description ? <Text style={{color:theme.textSecondary,textAlign:'center'}}>{active?.description || presentation.description}</Text> : null}
        <View style={{ height: 5, backgroundColor: theme.surfaceMuted, borderRadius: 3, overflow: 'hidden' }}>
          <View style={{ width: `${Math.min(100, Math.max(0, dur > 0 ? pos / dur * 100 : 0))}%`, height: 5, backgroundColor: theme.accent }} />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={{ color: theme.textSecondary }}>{seconds(pos)}</Text><Text style={{ color: theme.textSecondary }}>{seconds(dur)}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, flexWrap: 'wrap' }}>
          {button('Previous song', 'skip-previous', () => void play(selected - 1), selected <= 0 || ptt)}
          {button('Back 15 seconds', 'rewind-15', () => { void player.seekTo(Math.max(0, pos - 15)); }, !status.isLoaded || busy || !active || loaded.current !== active.id)}
          {button(playing || busy ? 'Pause' : 'Play', playing || busy ? 'pause' : 'play', () => playing || busy ? pause() : void play(selected), ptt || !active, true)}
          {button('Forward 15 seconds', 'fast-forward-15', () => { void player.seekTo(Math.min(dur, pos + 15)); }, !status.isLoaded || busy || !active || loaded.current !== active.id)}
          {button('Next song', 'skip-next', () => void play(selected + 1), selected < 0 || selected >= tracks.length - 1 || ptt)}
        </View>
        {ptt ? <Text style={{ color: theme.textSecondary, textAlign: 'center' }}>Paused for push-to-talk.</Text> : null}
        {busy ? <Text style={{ color: theme.textSecondary, textAlign: 'center' }}>Opening track…</Text> : null}
        {error ? <Text accessibilityRole="alert" style={{ color: theme.danger }}>{error}</Text> : null}
      </View>
      <FlatList data={tracks} keyExtractor={item => item.id} contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 20 }}
        renderItem={({item,index}) => <Pressable accessibilityRole="button" accessibilityLabel={`Play ${item.title}`} disabled={ptt} onPress={() => void play(index)}
          style={{ flexDirection: 'row', minHeight: 56, alignItems: 'center', padding: 12, gap: 12, borderBottomWidth: 1, borderColor: theme.border, backgroundColor: index === selected ? theme.accentSoft : theme.canvas }}>
          <MaterialCommunityIcons name={index === selected && playing ? 'pause-circle-outline' : 'play-circle-outline'} size={24} color={theme.accent} />
          <Text style={{ flex: 1, color: theme.textPrimary, fontSize: 15, fontWeight: '600' }}>{item.title}</Text>
        </Pressable>} />
    </SafeAreaView>
  );
}
