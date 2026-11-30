import {
  createAudioPlayer,
  setAudioModeAsync,
  setIsAudioActiveAsync,
  type AudioPlayer,
} from 'expo-audio';
import { requestBuklodAudioFocus, subscribeBuklodAudioFocus } from '@/lib/buklodAudioFocus';

/*
 * BUKLOD_DZAS_STARTUP_R3
 *
 * Keep one process-wide player so playback survives route changes. A start
 * request queues native playback immediately after assigning the source,
 * then confirms playback. One bounded reload is permitted if startup stalls.
 */
const DZAS_STREAM_URL = 'https://stream.zeno.fm/rrw3tw8yheruv';
const PLAY_TIMEOUT_MS = 8000;
const POLL_INTERVAL_MS = 100;

let player: AudioPlayer | null = null;
let loadedUrl = '';
let playRequest: Promise<void> | null = null;
let requestGeneration = 0;
const isCurrent = (generation: number) => generation === requestGeneration;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export function getDzasPlayer() {
  if (!player) {
    player = createAudioPlayer(null, { updateInterval: 250 });
  }
  return player;
}

async function waitUntilPlaying(audio: AudioPlayer, generation: number) {
  const startedAt = Date.now();
  while (isCurrent(generation) && !audio.playing && Date.now() - startedAt < PLAY_TIMEOUT_MS) {
    await sleep(POLL_INTERVAL_MS);
  }
  if (isCurrent(generation) && !audio.playing) {
    throw new Error('Hindi nagsimula ang DZAS audio. Tingnan ang internet at subukan muli.');
  }
}

function activateMediaControls(audio: AudioPlayer) {
  try {
    audio.setActiveForLockScreen(
      true,
      {
        title: '702 DZAS',
        artist: 'FEBC Philippines',
        albumTitle: 'BUKLOD Radio Live',
      },
      {
        showSeekBackward: false,
        showSeekForward: false,
      },
    );
  } catch {
    // Lock-screen controls are optional and must not block playback.
  }
}

async function startAttempt(audio: AudioPlayer, reloadSource: boolean, generation: number) {
  if (!isCurrent(generation)) return;
  if (reloadSource || loadedUrl !== DZAS_STREAM_URL) {
    try {
      audio.pause();
    } catch {
      // Player may not have a loaded source yet.
    }

    audio.replace(DZAS_STREAM_URL);
    loadedUrl = DZAS_STREAM_URL;
  }

  audio.volume = 1;
  audio.play();
  activateMediaControls(audio);
  await waitUntilPlaying(audio, generation);
}

async function startDzasRadio(forceReload: boolean, generation: number) {
  if (!DZAS_STREAM_URL) {
    throw new Error('Walang configured DZAS stream URL.');
  }

  const audio = getDzasPlayer();

  // Re-activate the audio session on every explicit user start. Other BUKLOD
  // audio features may have changed the global audio mode while this route
  // was not mounted.
  await setIsAudioActiveAsync(true);
  if (!isCurrent(generation)) return;
  await setAudioModeAsync({
    playsInSilentMode: true,
    shouldPlayInBackground: true,
    interruptionMode: 'mixWithOthers',
    shouldRouteThroughEarpiece: false,
  });

  if (!isCurrent(generation)) return;
  requestBuklodAudioFocus('dzas');
  try {
    await startAttempt(
      audio,
      forceReload || loadedUrl !== DZAS_STREAM_URL,
      generation,
    );
  } catch (firstError) {
    if (!isCurrent(generation)) return;
    // One bounded recovery: replace the stream source and wait for real
    // playback before reporting success. Do not leave the UI in false LIVE.
    try {
      await startAttempt(audio, true, generation);
    } catch (retryError) {
      if (!isCurrent(generation)) return;
      pauseDzasRadio();
      const reason = String(
        (retryError as any)?.message ??
          (firstError as any)?.message ??
          '',
      ).trim();

      throw new Error(
        reason || 'Hindi mabuksan ang DZAS stream. Tingnan ang internet at subukan muli.',
      );
    }
  }
}

/** Starts once per tap; concurrent taps share the same in-flight operation. */
export function playDzasRadio(forceReload = false): Promise<void> {
  if (playRequest) return playRequest;

  const generation = ++requestGeneration;
  const request = startDzasRadio(forceReload, generation).finally(() => {
    if (playRequest === request) playRequest = null;
  });

  playRequest = request;
  return request;
}

export function pauseDzasRadio() {
  requestGeneration += 1;
  playRequest = null;
  try {
    player?.pause();
  } catch {
    // no-op
  }
}

/** Read-only. Does not create a player or change DZAS playback. */
export function peekDzasPlaying(): boolean {
  try {
    const active = player as { playing?: boolean } | null;
    return Boolean(active?.playing);
  } catch {
    return false;
  }
}

// A voluntary music Play action releases DZAS before opening another track.
subscribeBuklodAudioFocus(owner => {
  if (owner !== 'dzas' && (playRequest || peekDzasPlaying())) pauseDzasRadio();
});
