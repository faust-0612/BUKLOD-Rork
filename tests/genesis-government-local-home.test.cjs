const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const React=require('react');
const {act,create}=require('react-test-renderer');
const ts=require('typescript');

test('Home Local tab reads bounded official snapshots across agency categories and distinguishes source failure',async t=>{
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 const {SOURCES,directRss,mergeItems,localSourceCoverage,durableSnapshot,retainUncheckedLocalHeadlines,snapshotResponse}=await import('../supabase/functions/buklod-government-updates/core.mjs');
 const agency=SOURCES.find(s=>s.id==='deped');
 const now=Date.now(), date=new Date(now-60000).toUTCString();
 const names=['Antique','Occidental Mindoro'];
 const rss=Array.from({length:12},(_,i)=>{
  const province=names[i-9];
  return '<item><title>School bulletin '+i+'</title><link>https://www.deped.gov.ph/story/'+i+'</link><pubDate>'+date+'</pubDate><description>'+(province?'Held in San Jose, '+province+'.':'General briefing')+'</description></item>';
 }).join('');
 const reports=directRss('<rss><channel>'+rss+'</channel></rss>',agency,false,now);
 const national=Array.from({length:80},(_,i)=>({...reports[0],id:'recent:'+i,title:'National '+i,publishedAt:new Date(now).toISOString()}));
 const items=mergeItems([...national,...reports]);
 assert.equal(items.length,80);
 assert.equal(items[0].title,'National 0');
 let state='fulfilled';
 const previous=durableSnapshot({generatedAt:new Date(now-60000).toISOString(),items});
 const snapshot=()=>{
  const next=durableSnapshot({ok:true,generatedAt:new Date(now).toISOString(),sources:[agency],items:state==='fulfilled'?items:[],
   localCoverage:localSourceCoverage([{id:'pia',results:[{status:state,value:[]}]}])});
  return snapshotResponse(state==='rejected'?retainUncheckedLocalHeadlines(next,previous,new Set(['deped:direct-rss'])):next,now);
 };
 const modules={
  react:React,'react-native':Object.fromEntries(['Text','Pressable','ActivityIndicator','Image','TextInput','View'].map(x=>[x,x])),
  '@expo/vector-icons':{MaterialCommunityIcons:'Icon'},'expo-web-browser':{},
  '@react-native-async-storage/async-storage':{getItem:async()=>null,setItem:async()=>{}},
  '@/lib/supabase':{supabase:{functions:{invoke:async(name,options)=>{
   assert.equal(name,'buklod-government-updates');assert.deepEqual(options,{body:{}});
   return {data:snapshot()};
  }}}},'@/providers/BuklodThemeProvider':{useBuklodTheme:()=>({theme:{}})}
 };
 function component(path,resolve){
  const source=fs.readFileSync(path,'utf8');
  const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
  const mod={};
  new Function('exports','require',code)(mod,resolve);
  return mod.default;
 }
 const card=component('src/components/home/BuklodLocalUpdates.tsx',id=>{assert.ok(modules[id],id);return modules[id];});
 const homeModules={...modules,
  'react-native':{...modules['react-native'],ScrollView:'ScrollView',Platform:{OS:'android'},useWindowDimensions:()=>({width:392}),AppState:{currentState:'active',addEventListener:()=>({remove(){}})}},
  'expo-router':{useFocusEffect:callback=>React.useEffect(callback,[callback])},
  '@/components/home/BuklodLocalUpdates':card,
  '@/components/BuklodSystemAnnouncementBoard':{BuklodSystemAnnouncementBoard:'Announcement'},
  '@/features/season2/genesis/GenesisVisuals':{GenesisHomeHero:'Hero',GenesisCosmosBackground:'Background'},
  '@/features/season2/genesis/genesisContract':{isGenesisPreviewBuild:()=>true},
  '@/lib/buklodVisual':{buklodVisual:{space:{screen:12}}}
 };
 const home=component('src/app/(tabs)/hub.tsx',id=>homeModules[id]??(id.startsWith('@/components/')?()=>null:{}));
 let root;
 t.after(async()=>{if(root)await act(async()=>root.unmount());});
 await act(async()=>{root=create(React.createElement(home));});
 const press=label=>act(async()=>root.root.findAllByType('Pressable').find(p=>p.findAllByType('Text').some(x=>x.children.includes(label))).props.onPress());
 const input=(label,value)=>act(async()=>root.root.findByProps({accessibilityLabel:label}).props.onChangeText(value));
 const visible=()=>JSON.stringify(root.toJSON());
 await press('Local News & Government Updates');
 await press('Local');
 await input('Filter by city or municipality','San Jose');
 await input('Filter by province or NCR area','Antique');
 assert.match(visible(),/School bulletin 9/);assert.doesNotMatch(visible(),/School bulletin 10/);
 assert.match(visible(),/San Jose, Antique/);
 assert.ok(visible().includes(agency.name)&&visible().includes(new Date(date).toLocaleString()));
 await input('Filter by province or NCR area','Occidental Mindoro');
 assert.match(visible(),/School bulletin 10/);assert.doesNotMatch(visible(),/School bulletin 9/);
 await input('Filter by city or municipality','');
 assert.match(visible(),/School bulletin 10/);
 await input('Filter by province or NCR area','Siquijor');
 assert.match(visible(),/Walang tugma sa mga nasuring opisyal na feed/);
 state='rejected';await press('Refresh');
 assert.match(visible(),/Hindi makumpirma ngayon/);
 assert.doesNotMatch(visible(),/School bulletin|Walang tugma/);
 await input('Filter by city or municipality','San Jose');
 await input('Filter by province or NCR area','Antique');
 assert.match(visible(),/School bulletin 9/);
 assert.match(visible(),/Previously verified headline · source update unavailable/);
 assert.doesNotMatch(visible(),/School bulletin 10/);
});

test('snapshot keeps separate local stories with the same source and headline',async()=>{
 const {mergeItems}=await import('../supabase/functions/buklod-government-updates/core.mjs');
 const bulletin={sourceId:'deped',title:'School closure advisory',mode:'headline',origin:'direct-rss',publishedAt:'2026-12-09T00:00:00Z'};
 const antique={...bulletin,id:'antique',localities:[{municipality:'San Jose',province:'Antique'}]};
 const mindoro={...bulletin,id:'mindoro',localities:[{municipality:'San Jose',province:'Occidental Mindoro'}]};
 assert.deepEqual(mergeItems([antique,mindoro,{...antique,id:'duplicate'}]).map(item=>item.id),['antique','mindoro']);
});
