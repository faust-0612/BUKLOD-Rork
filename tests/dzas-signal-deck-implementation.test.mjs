import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(p, 'utf8');
const deck = read('src/components/dzas/DzasSignalDeck.tsx');
const native = read('src/app/personal-home/radio.tsx');
const web = read('src/app/personal-home/radio.web.tsx');
const player = read('src/lib/buklodDzasRadio.ts');

test('Hero and control layout are real, responsive, and accessible', () => {
  assert.match(deck, /DZAS Signal Deck/);
  assert.match(deck, /source=\{DZAS_LOGO_IMAGE\}/);
  assert.match(deck, /source=\{DZAS_PORTRAIT_IMAGE\}/);
  assert.match(deck, /playing \? 'Pause Live' : 'Listen Live'/);
  assert.match(deck, /disabled=\{busy\}/);
  assert.match(deck, /onPress=\{busy \|\| playing \? onPause : onPlay\}/);
  assert.match(deck, /accessibilityLabel="Retry live stream"/);
  assert.match(deck, /onPress=\{onFavorite\}/);
  assert.match(deck, /getPhilippineProgramDay/);
  assert.ok(deck.includes("timeZone: 'Asia/Manila'"));
  assert.match(deck, /<ScrollView horizontal/);
  assert.match(deck, /styles\.feedRow/);
  assert.match(deck, /styles\.sectionRule/);
});

test('Program guide matches verified official station and does not fake current live show', () => {
  assert.ok(deck.includes('https://dzas.febc.ph/on-air-programs/'));
  assert.ok(deck.includes('https://dzas.febc.ph/'));
  assert.ok(deck.includes('https://www.facebook.com/702DZAS/'));
  assert.ok(deck.includes('info@dzas.febc.ph'));
  assert.match(deck, /'Oras Na Pilipinas'/);
  assert.match(deck, /'Karunungang Buhay'/);
  assert.match(deck, /'Hardin ng Panalangin'/);
  assert.match(deck, /Published DZAS guide, subject to station changes/);
  assert.match(deck, /playing && !buffering \? 'ON AIR'/);
  assert.doesNotMatch(deck, /sponsored by 702 DZAS/i);
  assert.match(deck, /Updates open at the source/);
});

test('Native queues play without a source-loaded wait and confirms playback', () => {
  assert.match(native, /useAudioPlayerStatus\(player\)/);
  assert.match(native, /playDzasRadio\(forceReload\)/);
  assert.match(native, /onPlay=\{\(\) => void play\(false\)\}/);
  assert.match(native, /onRetry=\{\(\) => void play\(true\)\}/);
  assert.match(native, /onPause=\{pause\}/);
  assert.match(native, /DZAS_FAVORITE_KEY/);
  assert.match(native, /<BuklodAdMobBanner/);
  assert.match(native, /format="mediumRectangle"/);
  assert.match(native, /requireViewport/);
  assert.match(player, /shouldPlayInBackground: true/);
  assert.match(player, /setActiveForLockScreen/);
  assert.doesNotMatch(player, /waitUntilLoaded/);
  assert.match(player, /waitUntilPlaying/);
  assert.match(player, /audio\.play\(\);\s*await waitUntilPlaying\(audio, generation\)/);
  assert.match(player, /PLAY_TIMEOUT_MS = 15000/);
  assert.match(player, /await startAttempt\(audio, url, generation\)/);
  assert.match(player, /for \(const url of urls\)/);
  assert.match(player, /sg-icecast\.eradioportal\.com:8443\/febc_dzas/);
  assert.match(player, /MAX_RECOVERIES = 2/);
  assert.match(player, /status\.isBuffering/);
  assert.match(native, /useSyncExternalStore/);
  assert.match(player, /if \(!isCurrent\(generation\)\) return/);
  assert.match(player, /requestGeneration \+= 1/);
  assert.match(native, /requestRef\.current !== requestId/);
  assert.match(player, /if \(playRequest\) return playRequest/);
  assert.doesNotMatch(player, /while \(!audio\.isLoaded && Date\.now\(\) - startedAt < 7000\)[\s\S]*?\n}\n\nfunction activateMediaControls/);
  assert.doesNotMatch(deck, /BannerAd.*unitId/);
});

test('Web keeps browser user-gesture audio and cleanup, with no native AdMob import', () => {
  assert.match(web, /const started = audio\.play\(\)/);
  assert.match(web, /audio\.addEventListener\('error'/);
  assert.match(web, /audio\.removeEventListener\('playing'/);
  assert.match(web, /onPlay=\{\(\) => void play\(false\)\}/);
  assert.match(web, /onRetry=\{\(\) => void play\(true\)\}/);
  assert.doesNotMatch(web, /react-native-google-mobile-ads/);
});

test('Web stream recovery stays bounded, cancellable, HTTPS-only and independent of native player', () => {
  const source = read('src/app/personal-home/radio.web.tsx');
  assert.match(source, /EXPO_PUBLIC_DZAS_STREAM_URL/);
  assert.match(source, /stream\.zeno\.fm\/rrw3tw8yheruv/);
  assert.match(source, /sg-icecast\.eradioportal\.com:8443\/febc_dzas/);
  assert.match(source, /START_TIMEOUT_MS = 12000/);
  assert.match(source, /new Set\(/);
  assert.match(source, /cancelStartupRef\.current\?\.\(\)/);
  assert.match(source, /playbackRequestRef\.current \+= 1/);
  assert.match(source, /for \(const url of DZAS_STREAM_URLS\)/);
  assert.match(source, /reason\?\.name === 'NotAllowedError'/);
  assert.match(source, /audio\.addEventListener\('playing', onPlaying\)/);
  assert.match(source, /audio\.addEventListener\('error', onError\)/);
  assert.match(source, /const started = audio\.play\(\)/);
  assert.match(source, /if \(cancelStartupRef\.current === cancel\) cancelStartupRef\.current = null/);
  assert.match(source, /Hindi ma-play ang DZAS stream sa mga available na source/);
  assert.doesNotMatch(source, /'http:\/\//);
  assert.doesNotMatch(source, /^import .*?(expo-audio|react-native-google-mobile-ads)/m);
});

 test('Portrait and station identity occupy separate layout columns', () => {
  assert.match(deck, /heroIdentity: \{ flex: 1, minWidth: 0/);
  assert.match(deck, /portraitFrame: \{ width: '40%'/);
  assert.doesNotMatch(deck, /portraitFrame: \{ position: 'absolute'/);
});
