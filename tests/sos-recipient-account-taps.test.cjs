const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const React = require('react');
const {act, create} = require('react-test-renderer');
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// Compile the app's entry points with their real React hooks. Substitute only
// the surrounding platform, network and unrelated provider dependencies.
function load(path, ports) {
  const js = ts.transpileModule(fs.readFileSync(path, 'utf8'), {compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  }}).outputText;
  const exports = {};
  new Function('require', 'exports', js)(name => name.startsWith('react/') || name === 'react'
    ? require(name) : ports[name] ?? {}, exports);
  return exports;
}

test('SOS taps recheck recipient entitlement and proximity through the mounted app', async t => {
  const id = '00000000-0000-4000-8000-000000000010';
  const row = {id, kind:'EMERGENCY', status:'ACTIVE', category:'GENERAL', creator_id:'creator',
    message:'Synthetic verified incident', expires_at:new Date(Date.now()+600000).toISOString()};
  let owner = 'account-a', nearby = [row], entitled = true, verification, tapListener, sequence = 0;
  const routes = [], writes = [], prompts = [], inbox = [], appListeners = new Set();
  const receipts = new Set();
  const data = {kind:'community_emergency', help_request_id:id};
  const signal = load('src/lib/buklodEmergencySignal.ts', {});
  const ports = {
    'react-native': {
      View:'View', Text:'Text', ScrollView:'ScrollView', Pressable:'Pressable', ActivityIndicator:'Spinner',
      Modal:({visible,children})=>visible ? children : null,
      FlatList:({data,renderItem})=>data.map(item=>React.createElement(React.Fragment,{key:item.id},renderItem({item}))),
      StyleSheet:{create:value=>value}, Alert:{alert:(...args)=>prompts.push(args)},
      AppState:{currentState:'active',addEventListener:(_,fn)=>{
        appListeners.add(fn); return {remove:()=>appListeners.delete(fn)};
      }}, InteractionManager:{runAfterInteractions:()=>({cancel(){}})},
    },
    'expo-router':{router:{push:path=>routes.push(path)},useFocusEffect:fn=>React.useEffect(fn,[fn])},
    'expo-notifications':{setNotificationHandler(){},getLastNotificationResponse:()=>null,
      async setBadgeCountAsync(){},clearLastNotificationResponse(){},DEFAULT_ACTION_IDENTIFIER:'default',
      addNotificationReceivedListener:fn=>{receipts.add(fn);return {remove:()=>receipts.delete(fn)}},
      addNotificationResponseReceivedListener:fn=>{tapListener=fn;return {remove(){}}}},
    '@expo/vector-icons':{MaterialCommunityIcons:'Icon'},
    '@react-native-async-storage/async-storage':{getItem:async()=>null,setItem:async()=>{}},
    '@/providers/AuthProvider':{useAuth:()=>({user:{id:owner}})},
    '@/providers/RuntimeConfigProvider':{useRuntimeConfig:()=>({config:{}})},
    '@/providers/BuklodScopeProvider':{useBuklodScope:()=>({scopes:[],activeScope:{show_faith_content:true}})},
    '@/lib/connectInboxSignal':{isConnectMessageNotification:()=>false},
    '@/lib/connectReadSync':{subscribeConnectRead:()=>()=>{}},
    '@/lib/buklodGlobalAdController':{acquireBuklodAdSafetyLock:()=>()=>{}},
    '@/lib/buklodEmergencySignal':signal,
    '@/lib/supabase':{supabase:{
      from(table){
        assert.equal(table,'notifications');
        const filters = {};
        let columns;
        const q = {select(value){columns=value;return q},eq(k,v){filters[k]=v;return q},
          contains(k,v){filters[k]=v;return q},gte(){return q},order(){return q},neq(){return q},
          limit(){return q},is(){return q},
          then(resolve){resolve({data:columns.includes('title') ? inbox : []})},
          async maybeSingle(){
            assert.deepEqual(filters,{user_id:owner,kind:'community_emergency',data:{help_request_id:id}});
            return {data:entitled ? {id:'canonical-row'} : null};
          }};
        return q;
      },
      async rpc(name,args){
        if(name==='buklod_help_list_nearby') return verification ?? {data:nearby};
        writes.push([owner,name,args]);return {};
      },
    }},
    '@/components/BuklodPressable':'Row', '@/components/ClusterNotificationActions':'Actions',
    '@/features/season2/genesis/GenesisEditorialArtwork':'Artwork','expo-status-bar':{StatusBar:'StatusBar'},
    'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:0})},
    '@/components/UI':{Card:'Card',useThemedShared:()=>({})},
    '@/providers/BuklodThemeProvider':{useBuklodTheme:()=>({theme:{}})},
    '@/lib/buklodSafeArea':{useBuklodScrollBottomInset:()=>0},
    '@/lib/buklodInstantNavigation':{buklodInstantPush:path=>routes.push(path)},
  };
  ports['@/components/BuklodEmergencyPushBridge']=load('src/components/BuklodEmergencyPushBridge.native.tsx',ports).default;
  const {NotificationProvider,useNotifications} = load('src/providers/NotificationProvider.tsx',ports);
  ports['@/providers/NotificationProvider']={useNotifications};
  const Host=load('src/components/BuklodGlobalEmergencyHost.tsx',ports).default;
  const Inbox=load('src/app/notifications/index.tsx',ports).default;
  const app=()=>React.createElement(NotificationProvider,null,React.createElement(Host),React.createElement(Inbox));
  inbox.push({id:'synthetic-inbox-row',title:'Test alert',read_at:'read',kind:data.kind,data});
  let tree;
  await act(async()=>{tree=create(app())});
  t.after(async()=>{await act(async()=>tree.unmount())});
  const tap=async payload=>act(async()=>tapListener({actionIdentifier:'default',notification:{
    request:{identifier:String(++sequence),content:{data:payload}}}}));
  const displayed=()=>JSON.stringify(tree.toJSON());
  const changeAccount=async next=>act(async()=>{owner=next;tree.update(app())});
  const pressText=async label=>act(async()=>{
    const text=tree.root.findAllByType('Text').find(el=>el.props.children===label);
    assert.ok(text,label);
    let button=text;
    while(!button.props.onPress) button=button.parent;
    await button.props.onPress();
  });
  await act(async()=>{for(const receive of receipts)receive({request:{content:{data}}})});
  assert.match(displayed(),/Synthetic verified incident/);
  await act(async()=>tree.root.findByProps({accessibilityLabel:'Minimize SOS'}).props.onPress());
  await act(async()=>tree.root.findByType('Row').props.onPress());
  assert.match(displayed(),/Synthetic verified incident/);
  await pressText('ON MY WAY');
  assert.equal(writes[0][2].p_response_type,'ON_MY_WAY');
  await pressText('Report possible false alert');
  const confirm=prompts.at(-1)[2][1].onPress;
  let finish;
  verification=new Promise(resolve=>{finish=resolve});
  await tap(data);
  assert.doesNotMatch(displayed(),/Synthetic verified incident|ON MY WAY/);
  await changeAccount('account-b');
  await act(async()=>{confirm();finish({data:[row]})});
  assert.equal(writes.length,1);
  assert.doesNotMatch(displayed(),/Synthetic verified incident|ON MY WAY/);
  verification=null;
  entitled=false;
  await tap(data);
  assert.match(displayed(),/could not be verified/);
  assert.doesNotMatch(displayed(),/Synthetic verified incident|ON MY WAY/);
  entitled=true;
  for(const rows of [[],[{...row,creator_id:owner}],[{...row,expires_at:'2000-01-01'}]]){
    nearby=rows;await tap(data);
    assert.doesNotMatch(displayed(),/Synthetic verified incident|ON MY WAY/);
  }
  nearby=[row];
  await tap(data);
  await act(async()=>tree.root.findByProps({accessibilityLabel:'Minimize SOS'}).props.onPress());
  await tap(data);
  assert.match(displayed(),/Synthetic verified incident/);
  assert.deepEqual(routes,[]);
  await tap({kind:data.kind,route:'/unexpected'});
  await tap({...data,help_request_id:'invalid'});
  assert.deepEqual(routes,['/notifications','/notifications']);
  await act(async()=>{for(const fn of appListeners)fn('background')});
  await tap(data);
  assert.equal(routes.at(-1),'/buklod?help_request_id='+id);
  await act(async()=>{for(const fn of appListeners)fn('active')});
  assert.match(displayed(),/Synthetic verified incident/);
});

test('R2 Android registration claims the token after creating the activity channel', async () => {
  const calls=[];
  const {registerPushToken}=load('src/lib/pushNotifications.ts',{
    'react-native':{Platform:{OS:'android'}},
    'expo-constants':{easConfig:{projectId:'synthetic-project'}},
    'expo-notifications':{
      setNotificationHandler(){},AndroidImportance:{MAX:5},
      setNotificationChannelAsync:async id=>{calls.push(id)},
      getPermissionsAsync:async()=>({status:'granted'}),
      getExpoPushTokenAsync:async()=>({data:'synthetic-token'}),
    },
    '@/lib/supabase':{supabase:{rpc:async(name,args)=>{calls.push([name,args]);return {}}}},
  });
  assert.equal(await registerPushToken('account-a'),'synthetic-token');
  assert.deepEqual(calls,['buklod-activity-v2',['claim_device_token',{
    p_expo_push_token:'synthetic-token',p_platform:'android',
  }]]);
});
