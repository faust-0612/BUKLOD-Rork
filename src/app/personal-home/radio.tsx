import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useAudioPlayerStatus } from 'expo-audio';

import {
  getDzasPlayer,
  getDzasConnectionState,
  subscribeDzasConnectionState,
  pauseDzasRadio,
  playDzasRadio,
} from '@/lib/buklodDzasRadio';
import BuklodAdMobBanner from '@/components/BuklodAdMobBanner';
import DzasSignalDeck from '@/components/dzas/DzasSignalDeck';

const DZAS_FAVORITE_KEY = 'buklod.radio.favorite.702dzas';

export default function BuklodRadioScreen() {
  const player = useMemo(() => getDzasPlayer(), []);
  const status = useAudioPlayerStatus(player);

  const [favorite, setFavorite] = useState(false);
  const connection = useSyncExternalStore(subscribeDzasConnectionState, getDzasConnectionState, getDzasConnectionState);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const requestRef = useRef(0);

  const playing = Boolean(status?.playing);

  useEffect(() => {
    let mounted = true;

    void AsyncStorage.getItem(DZAS_FAVORITE_KEY).then((value) => {
      if (mounted) setFavorite(value === '1');
    });

    return () => {
      mounted = false;
    };
  }, []);

  const play = async (forceReload = false) => {
    const requestId = ++requestRef.current;
    setBusy(true);
    setError('');

    try {
      await playDzasRadio(forceReload);
    } catch (playError: any) {
      if (requestRef.current !== requestId) return;
      const message =
        String(
          playError?.message ??
          ''
        ).trim();

      setError(
        message ||
          'Hindi mabuksan ang DZAS stream ngayon.'
      );
    } finally {
      if (requestRef.current === requestId) setBusy(false);
    }
  };

  const pause = () => {
    requestRef.current += 1;
    pauseDzasRadio();
    setBusy(false);
    setError('');
  };

  const toggleFavorite = () => {
    const next = !favorite;

    setFavorite(next);

    void AsyncStorage.setItem(
      DZAS_FAVORITE_KEY,
      next ? '1' : '0',
    );
  };

  return (
    <DzasSignalDeck
      playing={playing}
      busy={busy || connection.busy}
      buffering={Boolean(status?.isBuffering) || connection.busy}
      error={connection.error || error}
      favorite={favorite}
      onPlay={() => void play(false)}
      onPause={pause}
      onRetry={() => void play(true)}
      onFavorite={toggleFavorite}
      ad={(
        <BuklodAdMobBanner
          placement="content"
          placementId="dzas_radio_medium_rectangle"
          format="mediumRectangle"
          requireViewport
          showLabel
        />
      )}
    />
  );
}
