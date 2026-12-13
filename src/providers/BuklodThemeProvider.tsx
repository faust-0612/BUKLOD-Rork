import {canUserSelectTheme,getLockedSeasonTheme} from '@/features/season2/genesis/seasonThemeAuthority';
import {GENESIS_APPEARANCE_KEY,GENESIS_APPEARANCE_OPTIONS,normalizeGenesisAppearance} from '@/features/season2/genesis/genesisAppearance';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  useColorScheme,
} from 'react-native';

import {
  BUKLOD_GLOBAL_PREFERENCE_OPTIONS,
  BUKLOD_GLOBAL_THEME_STORAGE_KEY,
  DEFAULT_BUKLOD_THEME_PREFERENCE,
  LEGACY_BUKLOD_THEME_PREFERENCE_KEY,
  LEGACY_CONNECT_THEME_STORAGE_KEY,
  getBuklodGlobalTheme,
  isBuklodThemePreferenceId,
  type BuklodGlobalPreferenceOption,
  type BuklodPaletteId,
  type BuklodThemePreferenceId,
  type BuklodThemeRoles,
} from '@/lib/buklodTheme';

type BuklodThemeContextValue = {
  preference: BuklodThemePreferenceId;
  paletteId: BuklodPaletteId;
  theme: BuklodThemeRoles;
  ready: boolean;
  setPreference: (
    preference: BuklodThemePreferenceId
  ) => void;
  options: BuklodGlobalPreferenceOption[];
};

const BuklodThemeContext =
  createContext<BuklodThemeContextValue | null>(
    null
  );

async function loadStoredGlobalPreference(): Promise<BuklodThemePreferenceId> {
  try {
    const [
      storedGlobal,
      storedLegacyPref,
      storedLegacyConnect,
    ] = await Promise.all([
      AsyncStorage.getItem(
        BUKLOD_GLOBAL_THEME_STORAGE_KEY
      ),
      AsyncStorage.getItem(
        LEGACY_BUKLOD_THEME_PREFERENCE_KEY
      ),
      AsyncStorage.getItem(
        LEGACY_CONNECT_THEME_STORAGE_KEY
      ),
    ]);

    if (isBuklodThemePreferenceId(storedGlobal)) {
      return storedGlobal;
    }

    if (isBuklodThemePreferenceId(storedLegacyPref)) {
      return storedLegacyPref;
    }

    // Legacy messages-only key becomes global default if nothing else stored
    if (
      storedLegacyConnect &&
      storedLegacyConnect !== 'followGlobal' &&
      isBuklodThemePreferenceId(storedLegacyConnect)
    ) {
      return storedLegacyConnect;
    }
  }
  catch {
    /* session default */
  }

  return DEFAULT_BUKLOD_THEME_PREFERENCE;
}

export function BuklodThemeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const colorScheme = useColorScheme();
  const seasonLocked = !canUserSelectTheme();
  const [
    preference,
    setPreferenceState,
  ] = useState<BuklodThemePreferenceId>(
    seasonLocked ? 'nightPine' : DEFAULT_BUKLOD_THEME_PREFERENCE
  );
  const seasonalWrites=useRef<Promise<unknown>>(Promise.resolve());
  const [ready, setReady] =
    useState(false);

  useEffect(() => {
    let active = true;

    void (async () => {
      const stored =
        seasonLocked
          ? normalizeGenesisAppearance(await AsyncStorage.getItem(GENESIS_APPEARANCE_KEY).catch(()=>null))
          : await loadStoredGlobalPreference();

      if (active) {
        setPreferenceState(stored);
        setReady(true);
      }
    })();

    return () => {
      active = false;
    };
  }, [seasonLocked]);

  const setPreference = useCallback(
    (next: BuklodThemePreferenceId) => {
      if (seasonLocked) {
        if (!ready || (next!=='nightPine'&&next!=='cloudWhite')) return;
        setPreferenceState(next);
        seasonalWrites.current=seasonalWrites.current.catch(()=>undefined).then(()=>AsyncStorage.setItem(GENESIS_APPEARANCE_KEY,next)).catch(()=>undefined);
        return;
      }
      setPreferenceState(next);

      void AsyncStorage.setItem(
        BUKLOD_GLOBAL_THEME_STORAGE_KEY,
        next
      ).catch(() => {
        /* session selection still applies */
      });
    },
    [seasonLocked,ready]
  );

  const resolved = useMemo(
    () => seasonLocked ? getLockedSeasonTheme(preference) : getBuklodGlobalTheme(preference, colorScheme),
    [preference, colorScheme, seasonLocked]
  );

  const value = useMemo(
    () => ({
      preference: seasonLocked ? normalizeGenesisAppearance(preference) : preference,
      paletteId: resolved.paletteId,
      theme: resolved.roles,
      ready,
      setPreference,
      options: seasonLocked ? [...GENESIS_APPEARANCE_OPTIONS] : BUKLOD_GLOBAL_PREFERENCE_OPTIONS,
    }),
    [
      preference,
      resolved.paletteId,
      resolved.roles,
      ready,
      setPreference,
      seasonLocked,
    ]
  );

  return (
    <BuklodThemeContext.Provider
      value={value}
    >
      {children}
    </BuklodThemeContext.Provider>
  );
}

export function useBuklodTheme() {
  const ctx = useContext(BuklodThemeContext);

  if (!ctx) {
    const seasonLocked=!canUserSelectTheme();
    const fallback = seasonLocked ? getLockedSeasonTheme() : getBuklodGlobalTheme(DEFAULT_BUKLOD_THEME_PREFERENCE);

    return {
      preference: seasonLocked ? 'nightPine' as const : DEFAULT_BUKLOD_THEME_PREFERENCE,
      paletteId: fallback.paletteId,
      theme: fallback.roles,
      ready: true,
      setPreference: () => {},
      options: seasonLocked ? [...GENESIS_APPEARANCE_OPTIONS] : BUKLOD_GLOBAL_PREFERENCE_OPTIONS,
    };
  }

  return ctx;
}
