import test from 'node:test';
import assert from 'node:assert/strict';
import history from './helpers/season2-historical-checkout.cjs';
const readHistorical = history.historicalReader('4e26efbacf4c3ea1fe1069eaf31f79fdc52639e6');
import { readFileSync } from 'node:fs';
const text = path => readFileSync(new URL('../'+path,import.meta.url),'utf8');
test('forward-porting must remain fail-closed until the backend is verified',()=>{
  assert.ok(text('src/features/world/worldEconomyBlueprint.ts').includes('WORLD_TRADING_ENABLED = false'));
  assert.ok(text('src/features/world/worldQmpPolicyDraft.ts').includes('WORLD_QMP_ACTIVATION_ENABLED = false'));
  assert.ok(text('src/features/world/worldDevelopmentCatalog.ts').includes('WORLD_DEVELOPMENT_ENABLED = false'));
  assert.ok(text('src/lib/buklodAssetTradePolicy.ts').includes('newBpPerTrade: 0'));
});
test('historical Genesis intake retained map entry, navigation and AdMob bootstrap',()=>{
  const boot=readHistorical('src/app/index.tsx');
  assert.ok(boot.includes('isGenesisPreviewBuild()'));
  assert.ok(boot.includes("'/buklod-map' : '/(tabs)/buklod'"));
  assert.ok(text('src/app/(tabs)/_layout.tsx').includes('BuklodDashboardAdWarmup'));
  assert.ok(text('src/app/(tabs)/_layout.tsx').includes('BuklodAndroidDashboardTabs'));
});
test('arena still returns server-only plans, never a client-declared match payment',()=>{
  assert.ok(text('src/features/empire-arena/arenaCore.mjs').includes('fixed_tick_required'));
  assert.ok(text('src/features/empire-arena/settlementPolicy.mjs').includes('planned_not_committed'));
});

test('historical map-first intake and current Home preserve independent navigation and ad coverage',()=>{
  const hub=text('src/app/(tabs)/hub.tsx');
  const world=text('src/components/world/BuklodGenesisWorldHome.tsx');
  const priorTabs=readHistorical('src/app/(tabs)/_layout.tsx');
  const tabs=text('src/app/(tabs)/_layout.tsx');
  const shell=text('src/components/BuklodNavSafeShell.tsx');
  assert.doesNotMatch(hub,/<Redirect href="\/buklod-map" \/>/);
  assert.match(hub,/BuklodFirstViewAd placement="home"/);
  assert.match(readHistorical('src/app/index.tsx'),/isGenesisPreviewBuild\(\) \? '\/buklod-map'/);
  assert.ok(priorTabs.includes('!desktopWebShell && !isGenesisPreviewBuild() ? <SwipeDashboardHeader />'));
  assert.equal(tabs.split('<SwipeDashboardHeader />').length-1,1);
  assert.equal(shell.split('<BuklodPersistentBottomNav />').length-1,1);
  assert.ok(shell.includes('!immersiveIgpat && !immersiveConversation && rawNavOccupied > 0'));
  assert.ok(world.includes('WORLD_COMPLETE_DESTINATION_DIRECTORY'));
  assert.ok(world.includes('BuklodFirstViewAd'));
  assert.ok(world.includes('BuklodScreenBottomBanner'));
  assert.ok(world.includes('require(\'../../../assets/sounds/kingdom-premium/kingdom-village.ogg\')'));
  assert.ok(world.includes('setMusicEnabled'));
  assert.ok(world.includes('GENESIS_GALAXY_IMAGES.creation'));
  assert.ok(world.includes('Preview'));
});
