import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BUKLOD_FEATURE_LINKS, findBuklodFeatures } from '../src/lib/buklodNavigationV2.ts';
import { BUKLOD_NAV_HELP, findBuklodNavigationHelp } from '../src/lib/buklodNavHelp.ts';
const read = path => fs.readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('normal mobile and desktop Home no longer mount or import retired Drawer, map or nearby Help/SOS',()=>{
  const hub = read('src/app/(tabs)/hub.tsx');
  assert.doesNotMatch(hub,/SmartDrawerWallCard|DrawerCard|BuklodCommunityHelp|Buklod(?:Web|Native)CommunityMapHeader|Loading Home (?:map|SOS)|Map & SOS/);
  // Newer MAIN #1366 explicitly removed eager PTT Home mounts; do not restore them from stale DEV.
  assert.doesNotMatch(hub,/PttCard|Open Home Tools: PTT/);
  assert.match(hub,/<Contribution \/>/);
  assert.match(hub,/<BuklodSystemAnnouncementBoard slot="public_home" \/>/);
  assert.match(hub,/<BuklodFirstViewAd/);
  assert.match(hub,/<BuklodScreenBottomBanner/);
  assert.doesNotMatch(hub,/BuklodLocalUpdates|HomeChurchNewsCarousel|sync-church-news|sync-local-news/);
});
test('Drawer no longer appears in menu, suggestions, pinned/recent feature resolution or offline help',()=>{
  for(const query of ['drawer','My Drawer','notes','scan','dokumento']){
    assert.ok(!findBuklodFeatures(query,100).some(link=>link.route==='/drawer'));
    assert.ok(!findBuklodNavigationHelp(query).some(link=>link.route==='/drawer'));
  }
  assert.ok(BUKLOD_FEATURE_LINKS.every(link=>link.id!=='drawer'&&link.route!=='/drawer'));
  assert.ok(BUKLOD_NAV_HELP.every(link=>link.route!=='/drawer'));
  for(const p of ['src/components/BuklodNavigationSideMenu.tsx','src/components/home/BuklodHomeDestinations.tsx','src/features/world/worldCatalog.ts']){
    assert.doesNotMatch(read(p),/route:\s*'\/drawer'/);
  }
  assert.ok(findBuklodFeatures('Connect').some(link=>link.route==='/messages'));
  assert.ok(findBuklodFeatures('Bible').some(link=>link.route==='/bible'));
});
test('Wall preserves Today and Connect while standalone map mounts are removed',()=>{
  const web=read('src/components/BuklodMaritesBoard.web.tsx');
  assert.ok(web.indexOf('<BaseBuklodMaritesBoard {...props} />')<web.indexOf('<BuklodCommunityConnectHeaderWeb />'));
  assert.doesNotMatch(web,/BuklodWebCommunityMapHeader/);
  assert.match(read('src/components/BuklodCommunityMapNav.tsx'),/return null;/);
  assert.doesNotMatch(read('src/components/BuklodCommunityMapNav.tsx'),/import .*MapHeader/);
});
test('scope Home no longer starts the local news fetch subscription; formal notices, attendance and faith remain',()=>{
  const scope=read('src/app/scope/index.tsx');
  assert.doesNotMatch(scope,/BuklodCommunityBulletin/);
  for(const name of ['BuklodHomeScopeBulletins','BuklodScopeAttendanceCard','BuklodHomeFaithPanel']){
    assert.ok(scope.includes('<'+name),name);
  }
  const legacy=read('src/app/(tabs)/home.tsx');
  assert.doesNotMatch(legacy,/<HomeChurchNewsCarousel\b/);
});
test('newer MAIN retains no eager emergency/PTT bootstrap; historical recovery source stays intact',()=>{
  const layout=read('src/app/_layout.tsx');
  assert.doesNotMatch(layout,/<BuklodGlobalEmergencyHost \/>|<BuklodPttGlobalHost \/>|<Stack\.Screen name="drawer\/index" \/>/);
  assert.ok(read('src/app/drawer/index.tsx').includes('initializeSmartDrawerStore'));
  const emergency=read('src/components/BuklodGlobalEmergencyHost.tsx');
  assert.match(emergency,/buklod_help_resolve/);
  assert.match(emergency,/BuklodEmergencyPushBridge/);
});
