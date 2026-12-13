const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const React=require('react');
const {act,create}=require('react-test-renderer');
const ts=require('typescript');

for(const platform of ['android','web']){
 test('Genesis /hub on '+platform+' opens without loading Government Updates',async()=>{
  globalThis.IS_REACT_ACT_ENVIRONMENT=true;
  const modules={
   react:React,
   'react-native':{
    ...Object.fromEntries(['ActivityIndicator','Text','View','Pressable','ScrollView'].map(x=>[x,x])),
    Platform:{OS:platform},useWindowDimensions:()=>({width:platform==='web'?1440:392}),
    AppState:{currentState:'active',addEventListener:()=>({remove(){}})}
   },
   'expo-router':{useFocusEffect:callback=>React.useEffect(callback,[callback])},
   '@expo/vector-icons':{MaterialCommunityIcons:'Icon'},
   '@/lib/buklodWebResponsivePolicy':{BUKLOD_DESKTOP_DASHBOARD_MIN_WIDTH:1024,shouldUseBuklodPublicDesktopShell:()=>platform==='web'},
   '@/features/season2/genesis/genesisContract':{isGenesisPreviewBuild:()=>true},
   '@/features/season2/genesis/GenesisVisuals':{GenesisHomeHero:'Hero',GenesisCosmosBackground:'Background'},
   '@/providers/BuklodThemeProvider':{useBuklodTheme:()=>({theme:{}})},
   '@/lib/buklodVisual':{buklodVisual:{space:{screen:12},radius:{card:12}}},
   '@/components/BuklodSystemAnnouncementBoard':{BuklodSystemAnnouncementBoard:'Announcement'},
   '@/components/home/BuklodHomeUtilityCards':'UtilityCards'
  };
  const source=fs.readFileSync('src/app/(tabs)/hub.tsx','utf8');
  const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
  const mod={};
  new Function('exports','require',code)(mod,id=>{
   assert.doesNotMatch(id,/BuklodLocalUpdates|government-updates/);
   return modules[id]??(id.startsWith('@/components/')?()=>null:{});
  });
  let root;
  try{
   await act(async()=>{root=create(React.createElement(mod.default));});
   for(const name of ['Hero','Announcement','UtilityCards']) assert.equal(root.root.findAllByType(name).length,1);
   assert.doesNotMatch(JSON.stringify(root.toJSON()),/Government Updates/i);
   assert.equal(root.root.findAllByProps({accessibilityLabel:'Show home tools'}).length>0,platform==='web');
  }finally{if(root)await act(async()=>root.unmount());}
 });
}
