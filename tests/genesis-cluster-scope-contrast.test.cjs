const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const React = require('react');
const {act, create} = require('react-test-renderer');

function load(path, ports) {
  const js = ts.transpileModule(fs.readFileSync(path, 'utf8'), {compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  }}).outputText;
  const exports = {};
  new Function('require', 'exports', js)(name => {
    if (name === 'react' || name.startsWith('react/')) return require(name);
    if (name in ports) return ports[name];
    // Unrelated child screens and platform views are leaves in this renderer.
    if (name.startsWith('@/components/') || name.startsWith('./Buklod')) return name;
    return {};
  }, exports);
  return exports;
}

const style = node => Object.assign({}, ...[node.props.style].flat(Infinity).filter(Boolean));
function rgb(hex) {
  assert.match(hex, /^#(?:[\da-f]{3}|[\da-f]{6})$/i);
  const digits = hex.slice(1);
  return (digits.length === 3 ? [...digits].map(x => x+x) : digits.match(/../g)).map(x => parseInt(x,16));
}
function blend(front, back, opacity) {
  return front.map((channel,i) => channel*opacity + back[i]*(1-opacity));
}
function surface(color, behind) {
  if (color.startsWith('#')) return rgb(color);
  const channels = color.match(/^rgba\((\d+),(\d+),(\d+),([.\d]+)\)$/);
  assert.ok(channels, color);
  return blend(channels.slice(1,4).map(Number), behind, Number(channels[4]));
}
function luminance(channels) {
  const linear = channels.map(n => n/255).map(f => f <= 0.04045 ? f/12.92 : ((f+0.055)/1.055)**2.4);
  return linear[0]*0.2126 + linear[1]*0.7152 + linear[2]*0.0722;
}
function check(label, ink, background) {
  const a = luminance(rgb(ink)), b = luminance(background);
  const ratio = (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
  assert.ok(ratio >= 4.5, label+' '+ink+' on RGB '+background+' = '+ratio.toFixed(2));
}

async function verifyClusterScope(t, appearance = 'nightPine') {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const scope = {scope_id:'sample',scope_type:'CLUSTER',name:'Sample',is_admin:true};
  const rows = {
    buklod_cluster_home_notices:[{id:'n',priority:'EMERGENCY',title:'Storm drill'}],
    buklod_cluster_tasks:[{id:'t',status:'DONE',title:'Completed drill'}],
    buklod_cluster_recognitions:[{id:'r',title:'Recognition',recipient_name:'Sample team'}],
  };
  let online = true;
  const platform = new Proxy({
    StyleSheet:{create:x=>x,absoluteFill:{position:'absolute'},hairlineWidth:1},
    Platform:{OS:'web'},Modal:({visible,children})=>visible?children:null,
  }, {get:(obj,key)=>obj[key] ?? key});
  const ports = {
    'react-native':platform, '@expo/vector-icons':{MaterialCommunityIcons:'Icon'},
    'expo-router':{router:{setParams(){}},useLocalSearchParams:()=>({scopeId:'sample'}),
      useFocusEffect:fn=>React.useEffect(fn,[fn])},
    '@/lib/supabase':{supabase:{rpc:async()=>({data:true}),from(table){
      const result = Promise.resolve({data:rows[table] ?? []});
      const q = {then:result.then.bind(result),select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,maybeSingle:async()=>({data:null})};
      return q;
    }}},
    '@/providers/AuthProvider':{useAuth:()=>({user:{id:'tester'}})},
    '@/providers/NetworkProvider':{useNetwork:()=>({online})},
    '@/providers/BuklodScopeProvider':{useBuklodScope:()=>({activeScope:scope,scopes:[scope]})},
    '@/hooks/useResolvedScope':{useResolvedScope:()=>({scope,access:'authorized'})},
    '@/hooks/useBuklodAccess':{useBuklodAccess:()=>({isAdmin:true})},
    '@/lib/buklodSafeArea':{useBuklodDrawerBottomInset:()=>0,useBuklodScrollBottomInset:()=>0},
    '@/lib/buklodClusterInvite':{buildClusterInviteUrl:()=>'https://example.invalid/invite'},
    '@/lib/buklodDashboardScroll':{resetBuklodDashboardScroll(){}},
    '@/lib/buklodScopeRoute':{readRouteScopeId:params=>params.scopeId},
    '@/components/BuklodDashboardCustomizer':{DEFAULT_DASHBOARD_THEME:{}},
    '@/lib/buklodDashboardTheme':{loadScopeDashboardTheme:async()=>({})},
    '@/components/character/BuklodCharacterEventProvider':{useBuklodCharacterEventsOptional:()=>null},
    '@/features/season2/genesis/genesisGalleryAssets':{GENESIS_GALAXY_IMAGES:{earth:'earth'}},
    '@/features/season2/genesis/GenesisVisuals':{GenesisCosmosBackground:'Cosmos'},
    '@/features/season2/genesis/GenesisCosmicSky':'Sky',
    '@/features/season2/genesis/GenesisFirstLightScene':{GenesisFirstLightScene:'FirstLight'},
    '@/components/BuklodQrMatrix':{BuklodQrMatrix:'QR'},
    '@/lib/buklodScopeHomeAssets':{pickBuklodScopeHomeMedia:async()=>({name:'sample.png',mediaType:'image',mimeType:'image/png',size:100,uri:'local'})},
  };
  for (const file of ['lib/theme','lib/clusterHomeLoading','lib/buklodTheme','features/season2/genesis/genesisContract','features/season2/genesis/genesisAppearance']) {
    ports['@/'+file] = load('src/'+file+'.ts',ports);
  }
  const genesis = '@/features/season2/genesis/';
  ports[genesis+'genesisContract'].isGenesisPreviewBuild = ()=>true;
  Object.assign(ports,{
    './genesisContract':ports[genesis+'genesisContract'],
    './genesisAppearance':ports[genesis+'genesisAppearance'],
  });
  const authority = load('src/features/season2/genesis/seasonThemeAuthority.ts',ports);
  ports[genesis+'seasonThemeAuthority'] = authority;
  ports['@/providers/BuklodThemeProvider'] = {useBuklodTheme:()=>({
    theme:authority.GENESIS_GLOBAL_ROLES,paletteId:appearance,
  })};
  for (const name of ['BuklodClusterHomeCommandCenterImpl','BuklodClusterHomeCommandCenter']) {
    ports['@/components/'+name] = load('src/components/'+name+'.tsx',ports).default;
  }
  const Screen = load('src/app/scope/index.tsx',ports).default;
  let tree;
  await act(async()=>{tree=create(React.createElement(Screen))});
  t.after(async()=>{await act(async()=>tree.unmount())});
  const root = tree.root;
  const text = label => {
    const node = root.findAllByType('Text').find(n=>[n.props.children].flat().join('')===label);
    assert.ok(node,label);
    return node;
  };
  const control = label => root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel===label);
  const tap = node => act(async()=>{await node.props.onPress()});
  const nearestSurface = node => {
    for(let p=node.parent;p;p=p.parent) {
      const bg=style(p).backgroundColor;
      if(bg && bg !== 'transparent') return p;
    }
    assert.fail('Missing painted background');
  };
  const white = [255,255,255];
  const checkText = label => {
    const node = text(label), parent = nearestSurface(node);
    let bg = surface(style(parent).backgroundColor,white);
    // Bound the card against a white backdrop and a white pixel anywhere in its artwork.
    const art = parent.children.find(n=>n.props?.pointerEvents==='none');
    if(art) bg=blend(white,bg,style(art).opacity ?? 1);
    check(label,style(node).color,bg);
  };
  const verifyNav = () => {
    for(const label of ['HOME','COMMUNITY','CONNECT']) {
      const tab = control(label);
      assert.equal(tab.props.accessibilityRole,'tab');
      const icon = tab.findByType('Icon');
      check(label,icon.props.color,rgb(style(nearestSurface(icon)).backgroundColor));
    }
  };
  const taskTile = control('Open Tasks & Assignments');
  const isLight = appearance === 'cloudWhite';
  const artwork = root.findAllByType(isLight ? 'FirstLight' : 'Sky');
  assert.ok(artwork.length, 'Cluster should render artwork for this appearance');
  assert.ok(artwork.every(node => node.parent.props.pointerEvents === 'none'),
    'The decorative background must not intercept gestures');
  assert.equal(taskTile.props.accessibilityState.expanded, false);
  if (isLight) {
    await tap(taskTile);
    assert.equal(taskTile.props.accessibilityState.expanded, true);
    assert.equal(style(taskTile).backgroundColor, '#16665F');
    checkText('Open · tap to close');
    checkText('Tasks & Assignments');
    await tap(taskTile);
    assert.equal(taskTile.props.accessibilityState.expanded, false);
    return;
  }
  verifyNav();
  checkText('Storm drill');
  checkText('EMERGENCY NOTICE');
  const tasks = control('Open Tasks & Assignments');
  check('Feature label',style(tasks.findAllByType('Text')[0]).color,surface(style(tasks).backgroundColor,white));
  checkText('Explore');
  await tap(tasks);
  checkText('Open · tap to close');
  checkText('Tasks & Assignments');
  checkText('Completed drill');
  checkText('DONE');
  await tap(control('Open Recognition / Milestones'));
  checkText('Sample team');
  await tap(control('Open Invite / QR'));
  checkText('https://example.invalid/invite');
  const edit = text('EDIT').parent;
  await tap(edit);
  await tap(control('Choose photo or video'));
  checkText('sample.png');
  checkText('IMAGE · 0.0 MB · Upload starts when you save');
  checkText('REMOVE SELECTED FILE');
  await tap(control('Close editor'));
  online=false;
  await tap(control('Open Today / This Week'));
  checkText('RETRY');
  await tap(control('COMMUNITY'));
  assert.equal(control('COMMUNITY').props.accessibilityState.selected,true);
  verifyNav();
  scope.scope_type='ORGANIZATION';
  await act(async()=>tree.update(React.createElement(Screen)));
  verifyNav();
  await tap(control('HOME'));
  assert.equal(control('HOME').props.accessibilityState.selected,true);
  verifyNav();
}

module.exports = verifyClusterScope;
if (require.main === module) {
  const test = require('node:test');
  test('Cluster and managed-scope dark contrast through the mounted workspace', verifyClusterScope);
  test('Expanded Cluster panels keep light appearance labels readable', t => verifyClusterScope(t, 'cloudWhite'));
}
