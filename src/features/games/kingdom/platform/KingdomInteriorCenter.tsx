import React, { useEffect, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import {isGenesisPreviewBuild} from '@/features/season2/genesis/genesisContract';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import type { BuklodGameResult } from '@/features/games/types';
import { recordBuklodKingdomPreviewResult } from '@/features/games/kingdom/progress';
import {
  readKingdomPreviewRecord, recordKingdomPreviewResult,
  type KingdomPreviewRecord,
} from './previewStore';
import { useBuklodGameLanguage } from '@/features/games/runtime/BuklodGameLanguage';
import { KingdomMasteryCheck } from './KingdomMasteryCheck';
import BuklodKingdomAdSlot from '@/components/BuklodKingdomAdSlot';
import KingdomCinematicScene from './KingdomCinematicScene';
import { getKingdomCinematicScene } from './KingdomCinematicScenes';
import { playRorkSignatureSfx } from '@/features/games/runtime/rorkAudio';

type MiniGameFinish = (result: BuklodGameResult, sessionId: string) => void;
export type KingdomInteriorOption = {
  id: string;
  title: string;
  descriptionEn: string;
  descriptionTl: string;
  kind: 'existing' | 'pilot';
  // Original games retain their own legacy preview-map completion behavior.
  render: (onMiniFinish: MiniGameFinish, onOriginalFinish: (result: BuklodGameResult) => void) => React.ReactNode;
};
export type KingdomInteriorProps = {
  character: string;
  subtitleEn: string;
  subtitleTl: string;
  options: readonly KingdomInteriorOption[];
  /** Opt-in compact selector for tall, gesture-based games only. */
  compactGameId?: string;
  onActiveGameChange?: (gameId: string) => void;
};

/**
 * Reusable, map-preserving Game Center for new stations.
 * Completion-only, passive inventory stays below the verified game result UI.
 */
export function KingdomInteriorCenter({
  character, subtitleEn, subtitleTl, options, compactGameId, onActiveGameChange,
}: KingdomInteriorProps) {
  const { user } = useAuth();
  const { t } = useBuklodGameLanguage();
  const {gameId:requestedGame}=useLocalSearchParams<{gameId?:string|string[]}>();
  const initialGame=typeof requestedGame==='string'&&options.some(option=>option.id===requestedGame)?requestedGame:options[0]?.id??'';
  const [activeId, setActiveId] = useState(initialGame);
  // Apply the incoming game selection once per route parameter, not on every render.
  useEffect(()=>{if(typeof requestedGame==='string'&&options.some(option=>option.id===requestedGame)){setActiveId(requestedGame);onActiveGameChange?.(requestedGame);}},[requestedGame]);
  const [record, setRecord] = useState<KingdomPreviewRecord | null>(null);
  const [notice, setNotice] = useState('');
  const [masteryEligibility, setMasteryEligibility] = useState<{ owner: string; gameId: string } | null>(null);
  const ownerRef = useRef(user?.id ?? null);
  const gameRef = useRef(activeId);
  ownerRef.current = user?.id ?? null;
  gameRef.current = activeId;
  const active = options.find(option => option.id === activeId) ?? options[0];

  useEffect(() => {
    let mounted = true;
    setRecord(null);
    setNotice('');
    if (active?.kind === 'pilot' && user?.id) {
      void readKingdomPreviewRecord(user.id, active.id)
        .then(value => { if (mounted) setRecord(value); })
        .catch(() => { if (mounted) setNotice(t('Local preview unavailable.', 'Hindi mabasa ang local preview.')); });
    }
    return () => { mounted = false; };
  }, [user?.id, active?.id, active?.kind, t]);

  function save(result: BuklodGameResult, sessionId: string) {
    if (!active || result.gameId !== active.id) return;
    const owner = user?.id;
    if (!owner) {
      setNotice(t('Sign in to save your game record.', 'Mag-sign in para ma-save ang game record.'));
      return;
    }
    setNotice(t('Saving game record...', 'Sine-save ang game record...'));
    void recordKingdomPreviewResult(owner, sessionId, result)
      .then(value => {
        if (ownerRef.current !== owner || gameRef.current !== result.gameId) return;
        setRecord(value);
        setNotice(t('Game saved locally. You may verify a separate Mastery Check below for real Points.', 'Na-save ang laro sa device. Puwedeng mag-Mastery Check sa ibaba para sa totoong Points.'));
        if (result.status === 'won') setMasteryEligibility({ owner, gameId: result.gameId });
      })
      .catch(() => {
        if (ownerRef.current === owner && gameRef.current === result.gameId) {
          setNotice(t('Local save failed; gameplay remains available.', 'Hindi na-save sa device. Maaari pa ring maglaro.'));
        }
      });
  }

  if (!active) return null;
  const compact = active.id === compactGameId;
  return (
    <ScrollView contentContainerStyle={[styles.page, !!compactGameId && styles.pageBelowGameControls]} keyboardShouldPersistTaps="handled">
      <View style={styles.shell}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Back to Kingdom map', 'Bumalik sa mapa ng Kingdom')}
          onPress={() => router.replace('/games' as any)} style={styles.mapBack}>
          <Text style={styles.mapBackText}>{t('← BACK TO KINGDOM MAP', '← BALIK SA MAPA NG KINGDOM')}</Text>
        </Pressable>
        <View style={styles.navigationMenu}>
          <Pressable accessibilityRole="button" onPress={()=>router.navigate('/games' as any)} style={styles.navTile}><Text style={styles.mapBackText}>🎮 GAMES</Text></Pressable>
          {isGenesisPreviewBuild()?<Pressable accessibilityRole="button" onPress={()=>router.navigate('/genesis-kingdom' as any)} style={styles.navTile}><Text style={styles.mapBackText}>🏰 WORLD</Text></Pressable>:null}
          <Pressable accessibilityRole="button" onPress={()=>router.push('/games/legacy' as any)} style={styles.navTile}><Text style={styles.mapBackText}>🏆 PROGRESS</Text></Pressable>
        </View>
        {compact ? (
          <Text style={styles.compactHeading}>{character.toUpperCase()} • FOREST TRAIL</Text>
        ) : (
          <>
            <Text style={styles.eyebrow}>{character.toUpperCase()} • KINGDOM GAME CENTER</Text>
            <Text style={styles.heading}>{t('Choose a game', 'Pumili ng laro')}</Text>
            <Text style={styles.help}>{t(subtitleEn, subtitleTl)}</Text>
          </>
        )}
        <View style={[styles.chooser, compact && styles.chooserCompact]}>
          {options.map(option => <Pressable
            key={option.id} accessibilityRole="button"
            accessibilityState={{ selected: option.id === active.id }}
            style={[styles.option, compact && styles.optionCompact, option.id === active.id && styles.optionSelected]}
            onPress={() => {
              if(option.id!==active.id){
                void playRorkSignatureSfx(option.id);
                setActiveId(option.id);
                onActiveGameChange?.(option.id);
              }
            }}
          >
            <Text numberOfLines={compact ? 1 : undefined} style={[styles.optionTitle, compact && styles.optionTitleCompact]}>
              {getKingdomCinematicScene(option.id)?.glyph ?? '🎮'}  {option.title}
            </Text>
            {!compact ? <>
              <Text style={styles.optionDescription}>{t(option.descriptionEn, option.descriptionTl)}</Text>
              <Text style={styles.optionBadge}>{option.kind === 'pilot' ? t('LOCAL ADVENTURE','LOCAL ADVENTURE') : t('ORIGINAL QUEST','ORIGINAL QUEST')}</Text>
            </> : null}
          </Pressable>)}
        </View>
        {active.kind === 'pilot' ? (
          <>
            <Text style={styles.record}>{t('Local best', 'Pinakamataas na local score')}: {record?.bestScore.toLocaleString() ?? '—'}
              {'   •   '}{t('Clears', 'Panalo')}: {record?.clears ?? 0}</Text>
            {!!notice && <Text style={styles.notice}>{notice}</Text>}
          </>
        ) : null}
        {/* Every canonical active option has its own bounded, interactive-event-driven
            cinematic scene. Android only; web remains intentionally lightweight. */}
        <KingdomCinematicScene key={'cinematic:' + active.id} gameId={active.id} compact={compact} />
        <View key={(user?.id ?? 'guest') + ':' + active.id} style={styles.game}>{active.render(save, (result) => {
          // Original games must use the authenticated account, just like pilots.
          // Never fall back to an unscoped local progress record.
          const owner = user?.id;
          if (!owner) return;
          void recordBuklodKingdomPreviewResult(result, owner)
            .then(() => {
              if (ownerRef.current === owner && gameRef.current === result.gameId && result.status === 'won') {
                setMasteryEligibility({ owner, gameId: result.gameId });
              }
            }).catch(() => undefined);
        })}</View>
        <Pressable accessibilityRole="button" accessibilityLabel="Play next Kingdom level offline"
          onPress={() => router.push({pathname:'/games/practice',params:{gameId:active.id}} as any)}
          style={styles.practiceLink}>
          <Text style={styles.practiceText}>{active.id === 'trudice-playground-memory'
            ? t('OPTIONAL OFFLINE MATH PRACTICE • NO REAL POINTS', 'OPTIONAL NA MATH PRACTICE • WALANG TOTOONG POINTS')
            : 'NEXT ADVENTURE LEVEL • OFFLINE PRACTICE'}</Text>
        </Pressable>
        {masteryEligibility?.owner === user?.id && masteryEligibility?.gameId === active.id ? (
          <>
            <KingdomMasteryCheck key={user?.id + ':' + active.id} gameId={active.id} />
            <BuklodKingdomAdSlot placementId="kingdom_game_center_completed" kind="banner" />
          </>
        ) : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  navigationMenu:{flexDirection:'row',gap:6},
  navTile:{flex:1,minHeight:44,justifyContent:'center',alignItems:'center',backgroundColor:'#233c55',borderWidth:1,borderColor:'#c6b68f',borderRadius:10},
  practiceLink: { minHeight:44, padding:12, borderRadius:12, borderWidth:1, borderColor:'#e9ca88', backgroundColor:'#254a53', alignItems:'center', justifyContent:'center', marginVertical:7 },
  practiceText: { color:'#ffebbb', fontSize:12, fontWeight:'900', textAlign:'center' },

  page: { flexGrow: 1, paddingTop: 18, paddingBottom: 36 },
  pageBelowGameControls: { paddingTop: 62 },
  shell: { width: '100%', maxWidth: 940, alignSelf: 'center', paddingHorizontal: 12, gap: 9 },
  mapBack: { alignSelf: 'flex-start', borderColor: '#c6b68f', borderWidth: 1,
    borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, backgroundColor: '#233c55' },
  mapBackText: { color: '#ffebbd', fontSize: 11, fontWeight: '900' },
  eyebrow: { color: '#efcf99', fontSize: 10, fontWeight: '900', letterSpacing: 1 },
  heading: { color: '#fff4dd', fontSize: 27, fontWeight: '900' },
  compactHeading: { color: '#f6e6bd', fontSize: 13, fontWeight: '900', letterSpacing: 1 },
  help: { color: '#cfdcf2', fontSize: 12, lineHeight: 19 },
  chooser: { flexDirection: 'row', gap: 9, flexWrap: 'wrap' },
  chooserCompact: { gap: 5, flexWrap: 'nowrap' },
  option: { minWidth: 142, flex: 1, borderWidth: 1, borderColor: '#5c708e', borderRadius: 13, backgroundColor: '#243b59', padding: 13 },
  optionSelected: { borderWidth: 2, borderColor: '#eac884', backgroundColor: '#394f71' },
  optionCompact: { minWidth: 0, paddingVertical: 10, paddingHorizontal: 5, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  optionTitle: { color: '#fff6df', fontSize: 14, fontWeight: '900' },
  optionTitleCompact: { fontSize: 11, textAlign: 'center' },
  optionDescription: { color: '#ced9e9', fontSize: 11, lineHeight: 16, marginTop: 5 },
  optionBadge: { color: '#e8d29a', fontSize: 9, fontWeight: '900', letterSpacing: .7, marginTop: 8 },
  record: { color: '#ffdfa6', fontSize: 12, fontWeight: '800' },
  notice: { color: '#dce8fd', fontSize: 11, lineHeight: 17 },
  game: { flexGrow: 1 },
});
