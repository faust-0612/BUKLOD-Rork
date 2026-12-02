import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {getBuklodFeatureLinks,findBuklodFeatures} from '../src/lib/buklodNavigationV2.ts';
import {isGenesisKingdomRoute,shouldBlockGenesisGameRoute} from '../src/features/games/kingdom/kingdomRoutePolicy.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const catalog=JSON.parse(read('src/features/games/kingdom/platform/game-catalog.json'));
const stationIds=catalog.characters.map(c=>c.stationId);
test('Genesis and Season 1 can find and pin Kingdom without changing unrelated navigation',()=>{
 const genesis=getBuklodFeatureLinks(true),legacy=getBuklodFeatureLinks(false);
 for(const links of [genesis,legacy]){
  assert.equal(links.filter(x=>x.route==='/games').length,1);
  for(const q of ['laro','kingdom'])assert.ok(findBuklodFeatures(q,5,links).some(x=>x.route==='/games'));
 }
 for(const q of ['chat','basa','kontribusyon','tulong'])assert.equal(findBuklodFeatures(q,5,genesis)[0]?.route,findBuklodFeatures(q,5,legacy)[0]?.route);
 const finder=read('src/components/BuklodFeatureFinder.tsx');assert.ok(finder.includes('VISIBLE_FEATURE_LINKS.map(item => item.id)'));assert.ok(finder.includes('findBuklodFeatures(query, 5, VISIBLE_FEATURE_LINKS)'));assert.ok(finder.includes('if (!PINNABLE_FEATURE_IDS.includes(item.id)) return;'));
});
test('Genesis permits exactly the existing Kingdom destinations, never Empire or arbitrary routes',()=>{
 assert.equal(stationIds.length,13);assert.equal(new Set(stationIds).size,13);
 assert.equal(catalog.characters.flatMap(c=>c.games).length,39);
 for(const c of catalog.characters){
  assert.equal(c.games.length,3);
  assert.ok(isGenesisKingdomRoute('/games/'+c.stationId,stationIds));
  const route=read('src/app/games/'+c.stationId+'.tsx');
  for(const game of c.games)assert.ok(route.includes(game.id),game.id);
 }
 for(const p of ['/games','/games/','/games/practice','/games/legacy','/games/rewards','/games/genesis-collection'])assert.ok(isGenesisKingdomRoute(p,stationIds),p);
 for(const p of ['/games/empire-arena','/games/empire-arena/','/games/unknown','/games/legacy/unknown','/games-other','/buklod-map','/season2/my-world',''])assert.equal(isGenesisKingdomRoute(p,stationIds),false,p);
 for(const p of ['/games/empire-arena','/games/unknown','/games/legacy/unknown'])assert.equal(shouldBlockGenesisGameRoute(p,stationIds),true,p);
 for(const p of ['/games','/games/practice','/genesis-kingdom','/hub','/buklod','/notifications','/'])assert.equal(shouldBlockGenesisGameRoute(p,stationIds),false,p);
 const layout=read('src/app/games/_layout.tsx');assert.match(layout,/if \(isGenesisPreviewBuild\(\) && shouldBlockGenesisGameRoute\(pathname, stationIds\)\) return <Redirect/);assert.match(layout,/return <Slot \/>/);assert.match(layout,/gameCatalog.characters.map\(character => character.stationId\)/);
 const menu=read('src/components/BuklodNavigationSideMenu.tsx');assert.ok(menu.includes("route: '/games'"));assert.doesNotMatch(menu,/genesisMain/);
 const tabs=read('src/app/(tabs)/_layout.tsx');assert.ok(tabs.includes("? { initialRouteName: 'hub' }"));assert.ok(tabs.includes(": { initialRouteName: 'buklod' }"));
 const portal=read('src/features/season2/genesis/GenesisKingdomPortal.tsx');for(const id of stationIds)assert.ok(portal.includes(id));assert.match(portal,/allowedSpecialIds=verifiedSpecialOwner===userId\?visibleSpecialIds:\[\]/);
 const practice=read('src/app/games/practice.tsx');assert.ok(practice.includes('ALL_IDS.has(gameParam)'));assert.ok(practice.includes('!user?.id'));assert.ok(practice.includes('awards no BP, XP or cash'));
});
