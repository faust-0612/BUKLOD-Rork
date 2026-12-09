const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const React=require('react');
const {act,create}=require('react-test-renderer');
const marketing=require('../src/lib/communityCoordinatorMarketing.ts');
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');

for(const os of ['android','web'])test('coordinator '+os+' route reopens independent drafts offline and retries only the original bound campaign',async t=>{
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 let switchDuringBind=false, authOverride=null;
 let owner=uuid(1), online=false, loseReply=true, sequence=10, root;
 const appointment=uuid(3), requests=[], committed=new Set();
 const legacy={version:1,owner,id:uuid(4),kind:'PROMOTION',title:'Legacy event',plan:'Public community invitation',appointment:null};
 const key=marketing.coordinatorDraftKey(owner);
 const locks=[];
 const lockDescriptor=Object.getOwnPropertyDescriptor(globalThis.navigator,'locks');
 if(os==='web'){
  Object.defineProperty(globalThis.navigator,'locks',{configurable:true,value:undefined});
  t.after(()=>{if(lockDescriptor)Object.defineProperty(globalThis.navigator,'locks',lockDescriptor);else delete globalThis.navigator.locks;});
 }
 const device=new Map([[key,JSON.stringify(legacy)]]);
 const storage={
  getAllKeys:async()=>[...device.keys()],multiGet:async keys=>{assert.ok(keys.length,'skip empty batch');return keys.map(k=>[k,device.get(k)]);},
  getItem:async k=>device.get(k)??null,setItem:async(k,v)=>{
   device.set(k,v);
   if(switchDuringBind&&JSON.parse(v).appointment)authOverride=uuid(2);
  },removeItem:async k=>device.delete(k),
 };
 const session=()=>({user:{id:owner}});
 const ports={
  'expo-router':{useFocusEffect:callback=>React.useEffect(callback,[callback])},
  'react-native':{AppState:{currentState:'active',addEventListener:()=>({remove(){}})},Platform:{OS:os},...Object.fromEntries(['ActivityIndicator','Pressable','ScrollView','Text','TextInput','View'].map(x=>[x,x]))},
  'expo-crypto':{randomUUID:()=>uuid(sequence++)},
  'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:0,bottom:0})},
  '@react-native-async-storage/async-storage':storage,
  '@/providers/NetworkProvider':{useNetwork:()=>({online})},
  '@/providers/AuthProvider':{useAuth:()=>({session:session()})},
  '@/providers/BuklodThemeProvider':{useBuklodTheme:()=>({theme:{}})},
  '@/providers/BuklodScopeProvider':{useBuklodScope:()=>({scopes:[]})},
  '@/lib/communityCoordinatorMarketing':{...marketing},
  '@/lib/communityCoordinatorOrientation':require('../src/lib/communityCoordinatorOrientation.ts'),
  '@/lib/communityCoordinatorVolunteer':require('../src/lib/communityCoordinatorVolunteer.ts'),
  '@/lib/supabase':{supabase:{auth:{getSession:async()=>({data:{session:{user:{id:authOverride??owner}}}})},rpc:async(name,args)=>{
   if(name==='buklod_ccs_campaign_create_v1'){
    requests.push({...args});committed.add(args.p_id);
    if(loseReply)throw Error('Lost response after commit');
    return {data:args.p_id};
   }
   if(online&&name==='buklod_ccs_home_v1')return {data:{admin:false,applications:[],appointments:[{id:appointment,status:'ACTIVE',territory:'Demo territory'}],cases:[],review_cases:[],review_applications:[]}};
   return {error:'unavailable'};
  }}},
 };
 const code=ts.transpileModule(fs.readFileSync('src/app/community-coordinator.tsx','utf8'),{compilerOptions:{
  jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,esModuleInterop:true,target:ts.ScriptTarget.ES2022,
 }}).outputText;
 const exports={};
 new Function('require','exports',code)(name=>name==='react'||name.startsWith('react/')?require(name):ports[name]??{},exports);
 const route=()=>React.createElement(exports.default);
 const mount=async()=>act(async()=>{root=create(route());});
 const reopen=async()=>{await act(async()=>root.unmount());await mount();};
 const buttons=()=>root.root.findAllByType('Pressable');
 const find=label=>buttons().find(n=>n.findByType('Text').children.join('')===label);
 const press=async label=>{const node=find(label);assert.ok(node,label);assert.ok(!node.props.disabled,label);await act(async()=>node.props.onPress());};
 const input=async(label,value)=>act(async()=>root.root.findByProps({placeholder:label}).props.onChangeText(value));
 t.after(async()=>{if(root)await act(async()=>root.unmount());});
 await mount();
 assert.equal(marketing.COORDINATOR_RELEASE_ENABLED,false);
 assert.ok(!find('Open Legacy event'));
 ports['@/lib/communityCoordinatorMarketing'].COORDINATOR_RELEASE_ENABLED=true;
 await reopen();
 await press('Open Legacy event');await press('Edit saved draft');
 await input('Public campaign title','Updated legacy');
 if(os==='web'){
  await press('Save on this device');
  assert.equal(JSON.parse(device.get(key)).title,'Legacy event');
  Object.defineProperty(globalThis.navigator,'locks',{configurable:true,value:{request:async(key,fn)=>{locks.push(key);return fn();}}});
 }
 await press('Save on this device');
 assert.equal(JSON.parse(device.get(key)).id,legacy.id);
 await press('New campaign draft');
 await input('Public campaign title','Second event');await input('Non-confidential marketing plan','Second public invitation');
 await press('Save on this device');await reopen();
 assert.ok(find('Open Updated legacy'));await press('Open Second event');
 assert.ok(find('Sync saved campaign').props.disabled);
 online=true;await act(async()=>root.update(route()));
 assert.equal(requests.length,0,'reconnect must not submit a draft');
 await press('Demo territory');
 owner=uuid(2);await act(async()=>root.update(route()));
 assert.ok(!find('Open Second event'));assert.ok(!find('Open Updated legacy'));
 await input('Public campaign title','Fresh account draft');
 await input('Non-confidential marketing plan','A separate public campaign');
 await press('Save on this device');
 await press('Discard unsent draft');
 owner=uuid(1);await act(async()=>root.update(route()));
 assert.equal(requests.length,0);
 await press('Open Second event');await press('Demo territory');
 online=false;await act(async()=>root.update(route()));assert.ok(find('Sync saved campaign').props.disabled);
 online=true;await act(async()=>root.update(route()));
 switchDuringBind=true;await press('Sync saved campaign');assert.equal(requests.length,0);
 switchDuringBind=false;authOverride=null;await press('Sync saved campaign');
 assert.equal(requests.length,1);assert.ok(!find('Edit saved draft'));assert.ok(!find('Discard unsent draft'));
 await reopen();await press('Open Second event');assert.equal(requests.length,1);
 loseReply=false;await press('Sync saved campaign');
 assert.deepEqual(requests[1],requests[0]);assert.equal(requests[0].p_appointment,appointment);
 assert.equal(committed.size,1);assert.ok(find('Open Updated legacy'));assert.ok(!find('Open Second event'));
 assert.deepEqual([...device.keys()],[key]);
 if(os==='web'){assert.ok(locks.includes(key));assert.ok(locks.some(k=>k.startsWith(key+'/')));}
});
