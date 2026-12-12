import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

test('Genesis enters canonical Home after boot guards; legacy retains Public Wall',()=>{
  const boot=src('src/app/index.tsx');
  const genesis=boot.indexOf('if (isGenesisPreviewBuild()) return <Redirect href="/(tabs)/hub"');
  assert.ok(genesis>0);
  for(const gate of ['if (!session)','maintenance_mode','update_required','pilot_access_required','requiresAcceptance','if (!bootReady)']){
    assert.ok(boot.lastIndexOf(gate)>=0 && boot.lastIndexOf(gate)<genesis,gate);
  }
  assert.ok(boot.indexOf('return <Redirect href="/(tabs)/buklod"',genesis)>genesis);
  assert.match(boot,/selectScope/);
});
test('Retired map redirects saved links to guarded Home without remounting the preview',()=>{
 const entry=src('src/app/buklod-map.tsx');
 const layout=src('src/app/(tabs)/_layout.tsx');
 assert.match(entry,/<Redirect href="\/\(tabs\)\/hub" \/>/);
 assert.doesNotMatch(entry,/BuklodMapHeader|GenesisApprovedEntryMap|features\/season2/);
 assert.match(layout,/<Redirect href="\/\(auth\)\/login" \/>/);
 assert.match(layout,/<Redirect href="\/privacy\/consent" \/>/);
 assert.match(layout,/<Redirect href="\/system\/update-required" \/>/);
 assert.match(layout,/!desktopWebShell \? <SwipeDashboardHeader/);
});
test('One persistent navigation bar remains; retired map does not get a return shortcut',()=>{
  const shell=src('src/components/BuklodNavSafeShell.tsx');
  assert.equal((shell.match(/<BuklodPersistentBottomNav \/>/g)||[]).length,1);
  assert.match(shell,/!immersiveIgpat && !immersiveConversation && rawNavOccupied > 0/);
  assert.doesNotMatch(shell,/worldReturnEligible|router\.replace\('\/buklod-map'/);
  assert.match(shell,/keyboardVisible/);
});
test('map-first future assets cannot falsely advertise active purchases or user rewards',()=>{
  const map=src('src/components/world/BuklodGenesisWorldHome.tsx');
  const registry=src('src/features/world/worldCatalog.ts');
  assert.match(map,/WORLD_COMPLETE_DESTINATION_DIRECTORY/);
  assert.match(registry,/state: 'available' \| 'preview'/);
  assert.match(map,/No wallet, land ownership or purchases are active in this preview/);
  assert.doesNotMatch(map,/(?:supabase\.rpc|\.from\(['"]buklod_points|claimBp|awardBp|purchaseBp)/i);
  for(const area of ['cluster','wall','connect','faith','learning','kingdom','myworld','market','government','health','family','profile'])
    assert.ok(map.includes("id:'"+area+"'"),area);
});
test('existing source-owned audio and sponsors stay permissioned and mounted without new native SDKs',()=>{
  const map=src('src/components/world/BuklodGenesisWorldHome.tsx');
  assert.match(map,/kingdom-village\.ogg/);
  assert.match(map,/subscribeBuklodAudioFocus/);
  assert.match(map,/musicEnabled/);
  assert.match(map,/player\.pause\(\)/);
  assert.match(map,/AppState\.addEventListener/);
  assert.match(map,/AccessibilityInfo\.isReduceMotionEnabled/);
  assert.match(map,/BuklodFirstViewAd/);
  assert.match(map,/BuklodCommunitySponsoredAd/);
  assert.match(map,/BuklodNativeSponsoredCard/);
  assert.match(map,/BuklodScreenBottomBanner/);
});

test('Retired map mounts no inventory; current Home keeps approved ad and Kingdom entry',()=>{
 const home=src('src/app/(tabs)/hub.tsx'),map=src('src/app/buklod-map.tsx');
 const layout=src('src/app/(tabs)/_layout.tsx');
 assert.match(home,/BuklodFirstViewAd placement="home" placementId="new_home_first_view"/);
 assert.match(home,/BuklodCommunitySponsoredAd audience="public" placement="home"/);
 assert.match(home,/router\.push\('\/games'/);
 assert.doesNotMatch(home,/<Redirect href="\/buklod-map"/);
 assert.doesNotMatch(map,/BuklodAdMobBanner|genesis_entry_footer_banner|toggleMusic|Music on/);
 assert.match(layout,/BuklodDashboardAdWarmup/);
});
