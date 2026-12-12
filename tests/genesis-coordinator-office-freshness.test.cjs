const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const React=require('react');
const {act,create}=require('react-test-renderer');

test('mounted Office refresh retains all history and rejects late private responses',async t=>{
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 t.mock.timers.enable({apis:['setInterval']});
 let owner='alice',sessionOwner=owner,focused=true,online=true,allowed=true,root;
 let appChange,delayNext=false,release,transient=false;
 const receipts=[],pages=[];
 const app={currentState:'active',addEventListener:(_,fn)=>{appChange=fn;return {remove(){appChange=null;}};}};
 const message=n=>({id:String(n).padStart(4,'0'),created_at:new Date(n*1000).toISOString(),mine:false,body:'Body '+n,sender_role:'CENTRAL'});
 let rows=Array.from({length:55},(_,i)=>message(i+1));
 const rpc=async(name,args)=>{
  switch(name){
   case 'buklod_ccs_home_v1':return {data:{admin:false,appointments:[],applications:[],cases:[],review_cases:[],review_applications:[]}};
   case 'buklod_ccs_office_threads_v1':return {data:allowed?[{appointment_id:'seat',title:'Office',territory:'Local',status:'ACTIVE',unread:0}]:[]};
   case 'buklod_ccs_office_messages_v1':{
    pages.push(args);
    const result=!allowed?{error:{code:'42501'}}:transient?{status:503,error:{code:'TEMPORARY'}}:{data:rows.filter(m=>!args.p_before_id||m.id<args.p_before_id).slice(-50)};
    if(delayNext){delayNext=false;await new Promise(ok=>{release=ok;});}
    return result;
   }
   case 'buklod_ccs_office_messages_read_v1':receipts.push(args.p_ids);return {data:null};
   default:return {error:'unavailable'};
  }
 };
 const ports={
  'react-native':{AppState:app,Platform:{OS:'android'},...Object.fromEntries(['ActivityIndicator','Pressable','ScrollView','Text','TextInput','View'].map(k=>[k,k]))},
  'expo-router':{useFocusEffect:fn=>React.useEffect(()=>focused?fn():undefined,[fn,focused])},
  'react-native-safe-area-context':{useSafeAreaInsets:()=>({})},
  '@react-native-async-storage/async-storage':{getAllKeys:async()=>[]},
  '@/lib/communityCoordinatorMarketing':{...require('../src/lib/communityCoordinatorMarketing.ts'),COORDINATOR_RELEASE_ENABLED:true},
  '@/lib/communityCoordinatorOrientation':require('../src/lib/communityCoordinatorOrientation.ts'),
  '@/lib/communityCoordinatorVolunteer':require('../src/lib/communityCoordinatorVolunteer.ts'),
  '@/providers/AuthProvider':{useAuth:()=>({session:{user:{id:owner}}})},
  '@/providers/NetworkProvider':{useNetwork:()=>({online})},
  '@/providers/BuklodThemeProvider':{useBuklodTheme:()=>({theme:{}})},
  '@/providers/BuklodScopeProvider':{useBuklodScope:()=>({scopes:[]})},
  '@/lib/supabase':{supabase:{auth:{getSession:async()=>({data:{session:{user:{id:sessionOwner}}}})},rpc}},
 };
 const compiled=ts.transpileModule(fs.readFileSync('src/app/community-coordinator.tsx','utf8'),{compilerOptions:{
  target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,esModuleInterop:true,
 }}).outputText;
 const exports={};
 new Function('require','exports',compiled)(name=>name==='react'||name.startsWith('react/')?require(name):ports[name]??{},exports);
 const route=()=>React.createElement(exports.default);
 const update=()=>act(async()=>root.update(route()));
 const button=label=>root.root.findAllByType('Pressable').find(x=>x.findByType('Text').children.join('')===label);
 const press=label=>act(async()=>button(label).props.onPress());
 const seen=n=>root.root.findAllByType('Text').filter(x=>x.children.join('')==='Body '+n).length;
 t.after(async()=>{if(root)await act(async()=>root.unmount());});
 await act(async()=>{root=create(route());});
 await press('Office • Local');
 await press('Load older messages');
 assert.deepEqual(receipts.map(ids=>ids.length),[50,5]);
 rows.push(message(56));delayNext=true;
 await act(async()=>t.mock.timers.tick(30000));await press('Refresh conversation');
 assert.equal(pages.length,3);
 await act(async()=>release());
 assert.equal(seen(1),1);assert.equal(seen(55),1);assert.equal(seen(56),1);
 assert.equal(receipts.length,2);
 const messageDraft=()=>root.root.findByProps({placeholder:'Operational office message'});
 await act(async()=>messageDraft().props.onChangeText('Unsent fixture draft'));
 transient=true;await press('Refresh conversation');
 assert.equal(messageDraft().props.value,'Unsent fixture draft');
 assert.equal(seen(1),1);
 assert.match(JSON.stringify(root.toJSON()),/Conversation refresh delayed/);
 assert.equal(receipts.length,2);
 transient=false;await press('Refresh conversation');
 assert.doesNotMatch(JSON.stringify(root.toJSON()),/Conversation refresh delayed/);
 // A burst larger than one page leaves a bridge back to the retained rows.
 rows.push(...Array.from({length:60},(_,i)=>message(i+57)));
 await press('Refresh conversation');
 assert.equal(seen(116),1);assert.equal(seen(56),1);
 await press('Load older messages');
 assert.equal(seen(57),1);assert.equal(seen(56),1);assert.equal(seen(1),1);
 const explicitReads=receipts.length;
 rows.push(message(117));delayNext=true;await press('Refresh conversation');
 focused=false;await update();await act(async()=>release());assert.equal(seen(117),0);
 focused=true;await update();assert.equal(seen(117),1);
 await act(async()=>{app.currentState='background';appChange();});
 const backgroundCount=pages.length;await act(async()=>t.mock.timers.tick(90000));await press('Refresh conversation');assert.equal(pages.length,backgroundCount);
 await act(async()=>{app.currentState='active';appChange();});assert.equal(pages.length,backgroundCount+1);
 rows.push(message(118));delayNext=true;await press('Refresh conversation');
 online=false;await update();allowed=false;online=true;await update();
 await act(async()=>release());assert.equal(seen(118),0);assert.equal(seen(1),0);
 allowed=true;online=false;await update();online=true;await update();
 await press('Office • Local');
 rows.push(message(119));delayNext=true;await press('Refresh conversation');
 sessionOwner='bob';await act(async()=>release());assert.equal(seen(119),0);assert.equal(seen(1),0);
 owner='bob';await update();assert.equal(seen(119),0);assert.equal(receipts.length,explicitReads+1);
});
