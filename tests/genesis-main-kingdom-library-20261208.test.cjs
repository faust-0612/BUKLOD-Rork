const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');
const {act, create} = require('react-test-renderer');
const catalog = require('../src/features/games/kingdom/platform/game-catalog.json');
const profile = require('../eas.json').build['season2-genesis-production-aab'];
const root = path.resolve(__dirname, '../src');
const noop = () => {};
const subscription = () => ({remove: noop});
const translation = en => en;

test('signed Genesis member opens Kingdom from Home, visits Living World and chooses all authorized games', async t => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  for (const [key, value] of Object.entries(profile.env)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => previous === undefined ? delete process.env[key] : process.env[key] = previous);
  }
  let pathname = '/(tabs)/hub';
  const navigate = next => { pathname = next; };
  const user = {id: 'synthetic-kingdom-member'};
  let visible = [];
  const cache = new Map();
  const real = new Set([
    'buklodSafeArea','buklodNavTypography','GenesisVisuals','GenesisKingdomPortal','GenesisKingdomLoreMaps','genesisContract',
    'klKingdomVisualMotifs','KingdomInteriorCenter','kingdomRoutePolicy','BuklodFocusAppAdStrip',
  ]);
  const motionListeners = new Set();
  const initialMotionReads = [];
  const accessibility = {
    isReduceMotionEnabled: () => new Promise(resolve => initialMotionReads.push(resolve)),
    addEventListener: (event, listener) => {
      assert.equal(event, 'reduceMotionChanged');
      motionListeners.add(listener);
      return {remove: () => motionListeners.delete(listener)};
    },
  };
  async function changeMotion(value) {
    await act(async () => {
      for (const listener of motionListeners) listener(value);
    });
  }
  const rn = {
    Platform: {OS:'android'}, StyleSheet: {create: value => value}, Keyboard: {addListener: subscription},
    useWindowDimensions: () => ({width:390,height:844}), AppState: {currentState:'active',addEventListener:subscription},
    AccessibilityInfo: accessibility,
    Animated: {View:'AnimatedView',Value:class {setValue(){} stopAnimation(){}}},
  };
  const mocks = {
    react: React, 'react/jsx-runtime': require('react/jsx-runtime'),
    'expo-router': {router:{push:navigate,replace:navigate,navigate}, Slot:'Slot',Redirect:'Redirect',
      usePathname:()=>pathname,useFocusEffect:fn=>React.useEffect(fn,[fn])},
    BuklodThemeProvider:{useBuklodTheme:()=>({theme:{},paletteId:'cloudWhite'})},
    AuthProvider:{useAuth:()=>({user,session:{user},profile:{}})},
    buklodVisual:{buklodVisual:{space:{screen:12}}},
    'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:24,bottom:12})},
    buklodRouteDiagnostics:{rememberBuklodRoute:noop},
    'game-catalog.json':catalog,
    genesisDeviceQuality:{getGenesisDeviceQuality:()=>'minimal'},
    genesisLivingWorldScenes:{getVillageHeroCount:()=>1},
    'genesisLivingWorldAtlas.generated':{APPROVED_WORLD_ATLASES:[]},
    buklodCharacterSelectionV2:{getMyBuklodCharacterSelectionV2:async owner=>{
      assert.equal(owner,user.id); return {visible_special_character_ids:visible};
    }},
    progress:{emptyKingdomPreviewProgress:()=>({stations:{}}),loadBuklodKingdomPreviewProgress:async()=>({stations:{}}),
      subscribeBuklodKingdomPreviewProgress:()=>noop},
    genesisNativeFeedback:{pulseGenesisTouch:noop}, rorkAudio:{useRorkGameAmbience:()=>({}),playRorkSignatureSfx:noop},
    BuklodGameLanguage:{useBuklodGameLanguage:()=>({t:translation})},
    previewStore:{readKingdomPreviewRecord:async()=>null},KingdomCinematicScenes:{getKingdomCinematicScene:()=>null},
    buklodSpecialCharacterAssets:{getBuklodSpecialLevelAsset:()=>1},
  };
  function hosts(name, fields = {}) {
    return new Proxy({__esModule:true,default:name,...fields}, {get:(obj,key)=>{
      if (key in obj) return obj[key];
      if (typeof key === 'string' && /^[A-Z]/.test(key)) return key;
    }});
  }
  function load(file) {
    if (cache.has(file)) return cache.get(file);
    const source = fs.readFileSync(file,'utf8');
    const {outputText} = ts.transpileModule(source,{compilerOptions:{
      module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,esModuleInterop:true,
    }});
    const exports = {};
    function dependency(id) {
      const name = path.basename(id);
      if (id === 'react-native') return hosts(name,rn);
      if (Object.hasOwn(mocks,id)) return mocks[id];
      if (Object.hasOwn(mocks,name)) return mocks[name];
      if (/\.(webp|png|jpg)$/.test(id)) return 1;
      if (real.has(name)) {
        const base = id.startsWith('@/') ? path.join(root,id.slice(2)) : path.resolve(path.dirname(file),id);
        return load(fs.existsSync(base+'.tsx') ? base+'.tsx' : base+'.ts');
      }
      // Native artwork, SDKs and game engines are leaf component boundaries.
      if (id.startsWith('@/components/') && /ContributionCard|DrawerWallCard|PttEntryButton|TodayCard|CommunityMapHeader|CommunityHelp/.test(name)) {
        return {__esModule:true, default:()=>null};
      }
      return hosts(name);
    }
    new Function('exports','require',outputText)(exports,dependency);
    cache.set(file,exports);
    return exports;
  }
  const component = file => load(path.join(root,file+'.tsx')).default;
  const Shell = component('components/BuklodNavSafeShell');
  const layout = component('app/games/_layout');
  let tree;
  async function open() {
    if (pathname.startsWith('/games')) assert.equal(layout().type,'Slot',pathname);
    const file = pathname === '/games' ? '/games/index' : pathname;
    const element = React.createElement(Shell,null,React.createElement(component('app'+file)));
    await act(async()=>{ if(tree) tree.update(element); else tree=create(element); });
  }
  const buttons = () => tree.root.findAllByType('Pressable');
  async function press(label) {
    const target = buttons().find(b=>b.props.accessibilityLabel===label);
    assert.ok(target,label);
    assert.ok(!target.props.disabled,label);
    await act(async()=>target.props.onPress());
  }
  t.after(async()=>{if(tree) await act(async()=>tree.unmount());});
  pathname = '/buklod-map';
  await open();
  const redirect = tree.root.findByType('Redirect');
  assert.equal(redirect.props.href, '/(tabs)/hub');
  navigate(redirect.props.href);
  await open();
  assert.equal(tree.root.findAllByType('BuklodPersistentBottomNav').length, 1);
  await press('Kingdom · Living World');
  assert.equal(pathname,'/games');
  await open();
  const motionActive = () => tree.root.findByType('GenesisOrbitHalo').props.active;
  assert.equal(motionActive(), false, 'wait for the initial accessibility preference');
  await changeMotion(false);
  assert.equal(motionActive(), true);
  await changeMotion(true);
  await act(async () => initialMotionReads.splice(0).forEach(resolve => resolve(false)));
  assert.equal(motionActive(), false, 'a stale initial read must not override a newer event');
  assert.equal(tree.root.findByType('GenesisRiveCharacter').props.active, false);
  const [footer] = tree.root.findAllByType('BuklodKingdomAdSlot');
  assert.equal(tree.root.findAllByType('BuklodKingdomAdSlot').length,1);
  assert.equal(tree.root.findAllByType('BuklodAdMobBanner').length,0);
  assert.equal(footer.props.placementId,'kingdom_map_footer');
  const scroll = tree.root.findAllByType('ScrollView')[0];
  assert.equal(scroll.children.at(-1),footer.parent);
  assert.ok(!scroll.props.stickyHeaderIndices?.length);
  assert.notEqual(footer.parent.props.style.position,'absolute');
  await press('Explore Living World');
  assert.equal(pathname,'/genesis-kingdom');
  await open();
  assert.equal(tree.root.findAllByType('GenesisLivingWorldLayer').length,1);
  const realmChoice = text => buttons().find(button => button.findAllByType('Text').some(n=>n.children.includes(text)));
  for (const [label,scene] of [['Kingdom panorama','kingdom'],['Living village','village']]) {
    await act(async()=>realmChoice(label).props.onPress());
    const layers = tree.root.findAllByType('GenesisLivingWorldLayer');
    assert.deepEqual(layers.map(layer=>layer.props.scene),[scene]);
    function sceneImages(node) {
      if (!node || typeof node !== 'object') return [];
      const children = (node.children ?? []).flatMap(sceneImages);
      return node.type === 'Image' ? [node.props.accessibilityLabel,...children] : children;
    }
    assert.deepEqual(sceneImages(tree.toJSON()), [scene === 'kingdom'
      ? 'Illustrated kingdom panorama' : 'Illustrated village with farms, bridges and community market']);
  }
  await press('Play Kingdom games');
  assert.equal(pathname,'/games');
  await open();
  const specialTab='Special Characters map, eight stations';
  await press(specialTab);
  assert.equal(buttons().filter(b=>b.props.disabled && /^Locked Special/.test(b.props.accessibilityLabel)).length,8);
  visible=catalog.characters.map(c=>c.characterId);
  const games = new Set();
  const engines = new Set();
  for (const station of catalog.characters) {
    await press('Main Characters map, five stations');
    const label='Enter '+(station.characterId==='ellusur'?'ELESUR':station.characterId[0].toUpperCase()+station.characterId.slice(1))+' character station';
    if (!buttons().some(b=>b.props.accessibilityLabel===label)) await press(specialTab);
    await press(label);
    assert.equal(pathname,'/games/'+station.stationId);
    await open();
    const choices=()=>buttons().filter(b=>typeof b.props.accessibilityState?.selected==='boolean');
    assert.equal(choices().length,3,station.stationId);
    for (let i=0;i<3;i++) {
      await act(async()=>choices()[i].props.onPress());
      assert.equal(choices()[i].props.accessibilityState.selected,true);
      const id=tree.root.findByType('KingdomCinematicScene').props.gameId;
      assert.ok(station.games.some(g=>g.id===id),id);
      assert.ok(!games.has(id),id);
      const engine=tree.root.findAll(n=>typeof n.type==='string' && typeof n.props.onFinish==='function');
      assert.equal(engine.length,1,id);
      if(engine[0].props.gameId) assert.equal(engine[0].props.gameId,id);
      assert.match(engine[0].type,/GameV\d+$/);
      engines.add(engine[0].type + '/' + (engine[0].props.gameId ?? ''));
      games.add(id);
    }
    await press('Back to Kingdom map');
    assert.equal(pathname,'/games');
    await open();
  }
  assert.equal(games.size,39);
  assert.equal(engines.size,39);
  await press('Back to BUKLOD Home');
  assert.equal(pathname,'/(tabs)/hub');
});
