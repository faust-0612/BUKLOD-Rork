import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const args = process.argv.slice(2);
const distIndex = args.indexOf('--dist');
const distDir = distIndex >= 0 ? path.resolve(ROOT, args[distIndex + 1] || 'dist') : null;

const GAME_IDS = [
  'jawo-forest-trail',
  'trudice-playground-memory',
  'ace-rescue-grid',
  'mitch-restore-mural',
  'niel-mission-trail',
  'angel-kingdom-treasury',
  'vhen-farm-to-market',
  'elesur-village-builder',
  'phan-enterprise-builder',
  'van-living-city-dispatch',
  'christian-civic-leadership',
  'lhen-rhythm-journey',
  'quin-discovery-expedition',
];

function absolute(rel) { return path.join(ROOT, rel); }
function exists(rel) {
  if (!fs.existsSync(absolute(rel))) {
    failures.push(`Missing Kingdom release file: ${rel}`);
    return false;
  }
  return true;
}
function read(rel) {
  return exists(rel) ? fs.readFileSync(absolute(rel), 'utf8') : '';
}
function requireTokens(rel, tokens) {
  const text = read(rel);
  for (const token of tokens) {
    if (!text.includes(token)) failures.push(`${rel} missing required Kingdom token: ${token}`);
  }
  return text;
}
function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  const output = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) output.push(...walk(file));
    else output.push(file);
  }
  return output;
}

console.log('BUKLOD KINGDOM GAME RELEASE CONTRACT');
console.log('====================================');

const registry = requireTokens('src/features/games/registry.ts', GAME_IDS);
if ((registry.match(/replayable:\s*true/g) || []).length < 13) {
  failures.push('Game registry no longer exposes 13 replayable current stations.');
}

requireTokens('src/app/games/index.tsx', ['BuklodKingdomMap']);
const map = requireTokens('src/features/games/kingdom/BuklodKingdomMap.tsx', [
  'BUKLOD KINGDOM',
  'A SMALL BEGINNING',
  'A BRIGHTER TOMORROW',
  'COMING SOON',
  'SCRIPTURE GARDEN',
  'BUKLOD CITADEL',
  'EXPLORE THE KINGDOM',
  'stageFor',
  'clearedCount',
]);
for (const gameId of GAME_IDS) {
  if (!map.includes(gameId)) failures.push(`Kingdom Map missing station: ${gameId}`);
}

const homeShortcut = requireTokens('src/components/BuklodPublicWordShortcut.tsx', [
  'BUKLOD_KINGDOM_PROFILE_RELOCATION_R1',
]);
if (homeShortcut.includes('BUKLOD_KINGDOM_HOME_DOOR_R1')) {
  failures.push('Home shortcut still contains the obsolete Kingdom Home door marker.');
}
if (homeShortcut.includes('BUKLOD KINGDOM') || homeShortcut.includes("router.push('/games'")) {
  failures.push('Obsolete Kingdom word shortcut returned; use the dedicated Home Hub Kingdom invitation instead.');
}
// Owner-approved gameplay retirement; keep all registry, historic route and collectible asset checks.
requireTokens('src/components/home/BuklodKingdomHubCard.tsx', ['return null']);
requireTokens('src/app/games/_layout.tsx', ["path.startsWith('/games/')", "path !== '/games/legacy'", "path !== '/games/genesis-collection'", 'Redirect href="/(tabs)/hub"']);
const homeHub = read('src/app/(tabs)/hub.tsx');
if (homeHub.includes('BuklodKingdomHubCard') || homeHub.includes('onKingdom=')) failures.push('Duplicate Kingdom card returned to Home.');
requireTokens('src/components/BuklodNavigationSideMenu.tsx', ['Badges & Character', "route: '/games/legacy'"]);
const profileNav = read('src/components/BuklodFoundationWorkspaceNav.tsx');
if (profileNav.includes('title="BUKLOD Kingdom"')) {
  failures.push('Duplicate Kingdom Profile door resurrected despite owner-approved Home Hub relocation.');
}

const language = requireTokens('src/features/games/runtime/BuklodGameLanguage.tsx', [
  "export type BuklodGameLanguage = 'en' | 'tl'",
  'TAGALOG GAME GUIDE',
  'PAANO LARUIN',
]);
for (const gameId of GAME_IDS) {
  if (!language.includes(`'${gameId}'`)) failures.push(`EN/TL guide missing game: ${gameId}`);
}

requireTokens('src/features/games/runtime/BuklodGameVisualFX.tsx', [
  'BuklodGameVisualFX',
  'BuklodGameEntrance',
  'Animated.loop',
]);
requireTokens('src/features/games/runtime/BuklodGameStage.web.tsx', [
  'BuklodGameVisualFX',
  'recordBuklodKingdomPreviewResult',
  'withResultHandler',
  'BuklodGameLanguageControl',
]);
requireTokens('src/features/games/runtime/BuklodGameStage.native.tsx', [
  '@shopify/react-native-skia',
  'BuklodGameVisualFX',
  'recordBuklodKingdomPreviewResult',
  'withResultHandler',
  'BuklodGameLanguageControl',
]);
requireTokens('src/features/games/runtime/BuklodGameFeedback.web.ts', [
  'AudioContext',
  "case 'collect'",
  "case 'impact'",
  "case 'success'",
  "case 'failure'",
]);
requireTokens('src/features/games/runtime/BuklodGameFeedback.native.ts', [
  'createAudioPlayer',
  'buklod-reaction.wav',
  'buklod-points-claim.wav',
  'expo-haptics',
]);
requireTokens('src/features/games/kingdom/progress.ts', [
  'recordBuklodKingdomPreviewResult',
  'bestScore',
  'bestStars',
  'clears',
]);

for (const gameId of GAME_IDS) {
  if (!exists(`src/app/games/${gameId}.tsx`)) failures.push(`Missing current game route: /games/${gameId}`);
}

if (distDir) {
  if (!fs.existsSync(distDir)) {
    failures.push(`Compiled web directory missing: ${path.relative(ROOT, distDir)}`);
  } else {
    const compiled = walk(distDir)
      .filter((file) => /\.(?:js|html)$/i.test(file))
      .map((file) => {
        try { return fs.readFileSync(file, 'utf8'); } catch { return ''; }
      })
      .join('\n');
    // The owner retired gameplay pages, but badge/character gallery and route
    // guard must still ship. Expo production uses a single-page Router export.
    for (const token of [
      'Badges & Character',
      '/games/legacy',
      '/games/genesis-collection',
      'Hall of Legacy',
      'Special Character Collection',
      'The Collection Vault',
    ]) {
      if (!compiled.includes(token)) failures.push(`Compiled bundle missing retained gallery token: ${token}`);
    }
    if (!walk(distDir).some(file => /buklod-circle-ranks-atlas\.[a-f0-9]+\.webp$/i.test(file))) {
      failures.push('Compiled web artifact is missing the retained circle rank badge artwork.');
    }
    if (!fs.existsSync(path.join(distDir, 'index.html'))) {
      failures.push('Compiled web artifact is missing its root shell.');
    }
    // Only a static export generates a separate shell per route. Require
    // shells for the retained gallery paths, not the owner-retired games.
    if (process.env.BUKLOD_WEB_OUTPUT === 'static') {
      for (const route of ['legacy', 'genesis-collection']) {
        if (!fs.existsSync(path.join(distDir, 'games', route, 'index.html'))) {
          failures.push(`Compiled static artifact missing retained gallery shell: /games/${route}`);
        }
      }
    }
  }
}

for (const failure of failures) console.error(`FAIL: ${failure}`);
if (failures.length) {
  console.error(`\nKINGDOM GAME RELEASE LOCK FAILED with ${failures.length} blocker(s).`);
  console.error('DEPLOYMENT MUST STOP. Restore the protected badge/gallery and retirement contract before publishing.');
  process.exit(1);
}

console.log('\nKINGDOM GAME RELEASE LOCK PASSED.');
