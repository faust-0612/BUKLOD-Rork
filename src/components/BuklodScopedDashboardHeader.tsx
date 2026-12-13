import {useBuklodTheme} from '@/providers/BuklodThemeProvider';
import React from 'react';
import { GENESIS_IDENTITY, GENESIS_PALETTE, isGenesisPreviewBuild } from '@/features/season2/genesis/genesisContract';
import { isBuklodDashboardScrollCompact, subscribeBuklodDashboardScroll } from '@/lib/buklodDashboardScroll';

import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  BUKLOD_HIT_SLOP,
  BUKLOD_HIT_SLOP_TIGHT,
} from '@/lib/buklodTouch';

import {
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import {
  MaterialCommunityIcons,
} from '@expo/vector-icons';


import {
  BuklodDashboardCustomizer,
  type DashboardTheme,
} from '@/components/BuklodDashboardCustomizer';
// PATCH_170A_HEADER_CUSTOMIZER

import {
  colors,
} from '@/lib/theme';
import {
  formatScopeTypeLabel,
} from '@/lib/buklodScope';

type Section =
  | 'home'
  | 'community'
  | 'connect';

type Props = {
  scopeName: string;
  scopeType: string;
  geoLevel?: string | null;
  section: Section;
  onBack: () => void;
  theme: DashboardTheme;
  canCustomize: boolean;
  onThemeChange: (theme: DashboardTheme) => void | Promise<void>;
};

function encouragementFor(
  section: Section,
) {
  if (section === 'community') {
    return 'Bawat mabuting salita ay maaaring magpalakas ng buong komunidad.';
  }

  if (section === 'connect') {
    return 'Manatiling konektado - mas malakas tayo kapag sama-sama.';
  }

  return 'Sama-sama tayong kumilos, magbahagi, at magpalakas ng ating samahan.';
}

export default function
BuklodScopedDashboardHeader({
  scopeName,
  scopeType,
  geoLevel,
  section,
  onBack,
  theme,
  canCustomize,
  onThemeChange,
}: Props) {
  const genesisPreview = isGenesisPreviewBuild();
  const {theme:activeTheme,paletteId}=useBuklodTheme();
  const light=genesisPreview && paletteId==='cloudWhite';
  const headerSurface=light?{backgroundColor:activeTheme.headerSurface,borderBottomColor:activeTheme.border}:undefined;
  const headerInk=light?{color:activeTheme.textPrimary}:undefined;
  const headerMuted=light?{color:activeTheme.textMuted}:undefined;
  const seasonInk=light?{color:activeTheme.warning}:undefined;
  const insets = useSafeAreaInsets();
  const [scrollCompact, setScrollCompact] = React.useState(() => isBuklodDashboardScrollCompact('scope'));
  React.useEffect(() => subscribeBuklodDashboardScroll((route, compact) => {
    if (route === 'scope') setScrollCompact(compact);
  }), []);
  const { width: viewportWidth } = useWindowDimensions();
  // Only Android/phone web owns status-bar padding; desktop chrome owns its top.
  const scopedTopInset = Platform.OS === 'web' && viewportWidth >= 1200
    ? 0 : insets.top;

  const normalizedType =
    String(scopeType ?? '')
      .trim()
      .toUpperCase();

  const typeLabel =
    formatScopeTypeLabel(
      normalizedType,
      geoLevel
    );

  /*
   * Sub-organizations are child ORGANIZATION scopes,
   * so the same shared header automatically covers them.
   */
  const showCommercialHeader =
    normalizedType === 'ORGANIZATION' ||
    normalizedType === 'CLUSTER';

  /* BUKLOD_V28_BLUE_SCOPE_LAYOUT_R1: stay BELOW the phone status bar. */
  if (showCommercialHeader) {
    return (
      <View style={[styles.blueShell, genesisPreview && styles.genesisShell, headerSurface, { paddingTop: scopedTopInset }]}>
        <View style={[styles.blueTopRow, (scrollCompact || section === 'connect') && {minHeight:46,paddingVertical:2}]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back"
            onPress={onBack} hitSlop={BUKLOD_HIT_SLOP_TIGHT} style={styles.blueBack}>
            <MaterialCommunityIcons name="arrow-left" size={23} color={light?activeTheme.textPrimary:"#FFFFFF"} />
          </Pressable>
          <View style={styles.blueIdentity}>
            <View style={styles.blueTitleRow}>
              <Text numberOfLines={1} style={[styles.blueTitle,headerInk]}>
                {section === 'connect' ? scopeName : normalizedType === 'CLUSTER' ? 'Cluster Home' : 'Organization Home'}
              </Text>
              <View style={styles.blueActive}><Text style={styles.blueActiveText}>Active</Text></View>
            </View>
            {!scrollCompact && section !== 'connect' ? <Text numberOfLines={1} style={[styles.blueSubtitle,headerMuted]}>{scopeName}</Text> : null}
            {genesisPreview && section !== 'connect' ? <Text numberOfLines={1} style={[styles.genesisSeasonLabel,seasonInk]}>{GENESIS_IDENTITY.title}</Text> : null}
          </View>
          <View style={styles.blueCustomizer}>
            <BuklodDashboardCustomizer theme={theme} canCustomize={canCustomize} onSave={onThemeChange} />
          </View>
        </View>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.shell,
        genesisPreview && styles.genesisShell, headerSurface,
        {
          paddingTop: scopedTopInset,
        },
      ]}
    >
      <View style={[styles.titleBar, genesisPreview && styles.genesisShell, headerSurface, scrollCompact && {minHeight:48,paddingVertical:3}]}>
        <View style={styles.identityPane}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={onBack}
            hitSlop={BUKLOD_HIT_SLOP_TIGHT}
            style={styles.back}
          >
            <MaterialCommunityIcons
              name="arrow-left"
              size={22}
              color={light?activeTheme.textPrimary:colors.white}
            />
          </Pressable>

          <View style={styles.titleCopy}>
            {!scrollCompact && <Text
              style={[styles.headerEyebrow,headerMuted]}
              numberOfLines={1}
            >
              {typeLabel.toUpperCase()}
            </Text>}

            <Text
              style={[styles.headerTitle,headerInk]}
              numberOfLines={1}
            >
              {scopeName}
            </Text>
            {genesisPreview ? <Text numberOfLines={1} style={[styles.genesisSeasonLabel,seasonInk]}>{GENESIS_IDENTITY.title}</Text> : null}
          </View>

          <BuklodDashboardCustomizer
            theme={theme}
            canCustomize={canCustomize}
            onSave={onThemeChange}
          />
        </View>
      </View>

      {showCommercialHeader && !scrollCompact &&
        section !== 'connect' && (
        <View style={styles.encouragementBar}>
          <MaterialCommunityIcons
            name="heart-outline"
            size={14}
            color={colors.greenDark}
          />

          <Text
            style={styles.encouragementText}
            numberOfLines={2}
          >
            {encouragementFor(section)}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles =
  StyleSheet.create({
    shell: {
      width: '100%',
      backgroundColor:
        colors.greenDark,
    },

    titleBar: {
      width: '100%',
      minHeight: 64,
      paddingHorizontal: 12,
      paddingTop: 7,
      paddingBottom: 8,
      backgroundColor:
        colors.greenDark,
    },

    identityPane: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },

    back: {
      width: 40,
      height: 40,
      flexShrink: 0,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 12,
      backgroundColor:
        'rgba(255,255,255,0.12)',
    },

    titleCopy: {
      flex: 1,
      minWidth: 0,
    },

    headerEyebrow: {
      color:
        'rgba(255,255,255,0.72)',
      fontSize: 8,
      fontWeight: '900',
      letterSpacing: 0.8,
    },

    headerTitle: {
      marginTop: 1,
      color: colors.white,
      fontSize: 18,
      fontWeight: '900',
    },

    encouragementBar: {
      minHeight: 34,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderBottomWidth: 1,
      borderBottomColor:
        colors.line,
      backgroundColor:
        '#EEF6F1',
    },

    blueShell: { width: '100%', backgroundColor: '#07539B' },
    genesisShell: { backgroundColor: GENESIS_PALETTE.cosmos, borderBottomWidth: 1,
      borderBottomColor: GENESIS_PALETTE.line },
    genesisSeasonLabel: { marginTop: 1, color: GENESIS_PALETTE.goldLight,
      fontSize: 9, lineHeight: 12, fontWeight: '900', letterSpacing: 0.2 },
    blueTopRow: { minHeight: 62, paddingHorizontal: 10, paddingVertical: 7, flexDirection: 'row', alignItems: 'center', gap: 8 },
    blueBack: { width: 37, height: 40, alignItems: 'center', justifyContent: 'center' },
    blueIdentity: { flex: 1, minWidth: 0 },
    blueTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
    blueTitle: { flexShrink: 1, color: '#FFFFFF', fontSize: 17, fontWeight: '900' },
    blueActive: { backgroundColor: '#19B780', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
    blueActiveText: { color: '#062B21', fontSize: 11, fontWeight: '900' },
    blueSubtitle: { marginTop: 3, fontSize: 10, color: '#D9EAFF' },
    blueCustomizer: { minWidth: 42, alignItems: 'center', justifyContent: 'center' },
    encouragementText: {
      flexShrink: 1,
      textAlign: 'center',
      color: colors.greenDark,
      fontSize: 10.5,
      lineHeight: 14,
      fontWeight: '800',
    },
  });
