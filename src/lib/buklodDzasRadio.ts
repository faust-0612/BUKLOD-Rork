import {
  createAudioPlayer,
  setAudioModeAsync,
  setIsAudioActiveAsync,
  type AudioPlayer,
  type AudioStatus,
} from 'expo-audio';
import { requestBuklodAudioFocus, subscribeBuklodAudioFocus } from '@/lib/buklodAudioFocus';

// BUKLOD_DZAS_STARTUP_R4: one persistent player; bounded HTTPS source failover.
const DZAS_STREAM_URLS = Array.from(new Set([
  String(process.env.EXPO_PUBLIC_DZAS_STREAM_URL || '').trim(),
  'https://stream.zeno.fm/rrw3tw8yheruv',
  'https://sg-icecast.eradioportal.com:8443/febc_dzas',
].filter(url => /^https:\/\/[^\s]+$/i.test(url))));
const PLAY_TIMEOUT_MS = 15000;
const BUFFERING_TIMEOUT_MS = 25000;
const POLL_INTERVAL_MS = 200;
const MAX_RECOVERIES = 2;
const RECOVERY_RESET_MS = 60000;

let player: AudioPlayer | null = null;
let loadedUrl = '';
let playRequest: Promise<void> | null = null;
let requestGeneration = 0;
let wantsPlayback = false;
let recoveries = 0;
let stableSince = 0;
let stallTimer: ReturnType<typeof setTimeout> | null = null;
let state = { busy: false, error: '' };
const listeners = new Set<() => void>();
const isCurrent = (generation: number) => generation === requestGeneration && wantsPlayback;
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export const getDzasConnectionState = () => state;
export function subscribeDzasConnectionState(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function publish(busy: boolean, error = '') {
  if (state.busy === busy && state.error === error) return;
  state = { busy, error };
  for (const listener of listeners) listener();
}
function clearStall() {
  if (stallTimer !== null) clearTimeout(stallTimer);
  stallTimer = null;
}

export function getDzasPlayer() {
  if (!player) {
    player = createAudioPlayer(null, { updateInterval: 250 });
    player.addListener('playbackStatusUpdate', observeStatus);
  }
  return player;
}

async function waitUntilPlaying(audio: AudioPlayer, generation: number) {
  const startedAt = Date.now();
  while (isCurrent(generation) && Date.now() - startedAt < PLAY_TIMEOUT_MS) {
    const status = audio.currentStatus;
    if (status?.playing && !status.isBuffering) return;
    if (status?.error) throw new Error('DZAS source rejected');
    await sleep(POLL_INTERVAL_MS);
  }
  if (isCurrent(generation)) throw new Error('DZAS startup timed out');
}
function activateMediaControls(audio: AudioPlayer) {
  try {
    audio.setActiveForLockScreen(true, {
      title: '702 DZAS', artist: 'FEBC Philippines', albumTitle: 'BUKLOD Radio Live',
    }, { showSeekBackward: false, showSeekForward: false });
  } catch { /* Optional media controls must not block audio. */ }
}

async function startAttempt(audio: AudioPlayer, url: string, generation: number) {
  if (!isCurrent(generation)) return;
  try { audio.pause(); } catch { /* A source may not be loaded yet. */ }
  audio.replace(url);
  loadedUrl = url;
  audio.volume = 1;
  audio.play();
  await waitUntilPlaying(audio, generation);
  if (isCurrent(generation)) activateMediaControls(audio);
}

async function startDzasRadio(forceReload: boolean, generation: number, recovery: boolean) {
  try {
    const audio = getDzasPlayer();
    if (!recovery) {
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
    }
    // A previously successful source is preferred; after a dropout try the
    // alternate source first. Never retry a failed URL in a tight loop.
    const urls = [...DZAS_STREAM_URLS];
    if (loadedUrl && urls.includes(loadedUrl)) {
      urls.splice(urls.indexOf(loadedUrl), 1);
      if (recovery) urls.push(loadedUrl);
      else if (!forceReload) urls.unshift(loadedUrl);
      else urls.push(loadedUrl);
    }
    for (const url of urls) {
      if (!isCurrent(generation)) return;
      try {
        await startAttempt(audio, url, generation);
        if (!isCurrent(generation)) return;
        stableSince = Date.now();
        publish(false);
        return;
      } catch {
        if (!isCurrent(generation)) return;
      }
    }
    throw new Error('Hindi ma-play ang DZAS sa mga available na source. Tap Retry o Source para sa official station.');
  } catch (reason) {
    if (!isCurrent(generation)) return;
    pauseDzasRadio();
    const message = reason instanceof Error ? reason.message : '';
    publish(false, message || 'Hindi mabuksan ang DZAS audio ngayon. Tap Retry o Source.');
    throw reason;
  }
}

function begin(forceReload: boolean, recovery: boolean): Promise<void> {
  if (playRequest) return playRequest;
  wantsPlayback = true;
  if (!recovery) recoveries = 0;
  clearStall();
  publish(true);
  const generation = ++requestGeneration;
  // Defer execution so synchronous status events cannot race playRequest.
  const request = Promise.resolve().then(() =>
    isCurrent(generation) ? startDzasRadio(forceReload, generation, recovery) : undefined
  ).finally(() => {
    if (playRequest === request) playRequest = null;
  });
  playRequest = request;
  return request;
}

export function playDzasRadio(forceReload = false): Promise<void> {
  if (!forceReload && peekDzasPlaying() && !state.busy) return Promise.resolve();
  return begin(forceReload, false);
}

function recover(generation: number) {
  if (!isCurrent(generation) || playRequest) return;
  if (recoveries >= MAX_RECOVERIES) {
    pauseDzasRadio();
    publish(false, 'Naputol ang DZAS stream. Tap Retry o Source.');
    return;
  }
  recoveries += 1;
  void begin(true, true).catch(() => { /* Error is published to the screen. */ });
}

function observeStatus(status: AudioStatus) {
  if (!wantsPlayback || playRequest) return;
  if (status.playing && !status.isBuffering && !status.error) {
    clearStall();
    if (Date.now() - stableSince >= RECOVERY_RESET_MS) recoveries = 0;
    return;
  }
  if (status.error || status.didJustFinish) {
    clearStall();
    recover(requestGeneration);
    return;
  }
  if (status.isBuffering) {
    if (stallTimer === null) {
      const generation = requestGeneration;
      stallTimer = setTimeout(() => {
        stallTimer = null;
        if (isCurrent(generation) && player?.currentStatus.isBuffering) recover(generation);
      }, BUFFERING_TIMEOUT_MS);
    }
    return;
  }
  // An ordinary pause (including lock-screen pause) is not a network failure.
  clearStall();
  wantsPlayback = false;
  publish(false);
}

export function pauseDzasRadio() {
  requestGeneration += 1;
  wantsPlayback = false;
  playRequest = null;
  clearStall();
  try { player?.pause(); } catch { /* no-op */ }
  publish(false);
}

export function peekDzasPlaying(): boolean {
  try { return Boolean(player?.playing); } catch { return false; }
}

subscribeBuklodAudioFocus(owner => {
  if (owner !== 'dzas' && (wantsPlayback || playRequest || peekDzasPlaying())) pauseDzasRadio();
});
