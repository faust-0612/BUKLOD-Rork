const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const test = require('node:test');
const ts = require('typescript');
const React = require('react');
const {act,create} = require('react-test-renderer');

for(const [file,land] of [['index.tsx','/(tabs)/hub'],['index.web.tsx','/city']]){
  test(file+' isolates account boot and enforces its signed Genesis navigation contract',async t=>{
    const prior=globalThis.IS_REACT_ACT_ENVIRONMENT;
    globalThis.IS_REACT_ACT_ENVIRONMENT=true;
    const redirects=[], selections=[], pending=[];
    const state={id:'fixture-first',profile:{},scopeLoading:true,scopes:[{scope_id:'public-first',scope_type:'PUBLIC'}],active:{scope_id:'workspace-first',scope_type:'ORG'},runtime:{},requiresAcceptance:false};
    const profile=require('../eas.json').build['season2-genesis-production-aab'].env;
    const envKeys=['EXPO_PUBLIC_APP_ENV','EXPO_PUBLIC_BUKLOD_GENESIS_PRODUCTION_RC','EXPO_PUBLIC_BUKLOD_SEASON2_GENESIS_PREVIEW'];
    for(const key of envKeys){
      const old=process.env[key];
      process.env[key]=profile[key];
      t.after(()=>{if(old===undefined) delete process.env[key];else process.env[key]=old;});
    }
    const genesis=require('../src/features/season2/genesis/genesisContract.ts');
    assert.equal(genesis.isGenesisPreviewBuild(),true,'test must select the signed production profile');
    const selectScope=id=>new Promise(resolve=>{selections.push(id);pending.push(resolve);});
    const ports={
      react:React,
      'expo-router':{Redirect:({href})=>{redirects.push(href);return React.createElement('Redirect',{href});}},
      'react-native':{ActivityIndicator:'ActivityIndicator',View:'View'},
      '@/lib/theme':{colors:{}},
      '@/features/season2/genesis/genesisContract':genesis,
      '@/providers/AuthProvider':{useAuth:()=>({session:state.id?{user:{id:state.id}}:null,loading:false,profile:state.profile})},
      '@/providers/BuklodScopeProvider':{useBuklodScope:()=>({loading:state.scopeLoading,scopes:state.scopes,activeScope:state.active,selectScope})},
      '@/providers/ComplianceProvider':{useCompliance:()=>({loading:false,requiresAcceptance:state.requiresAcceptance})},
      '@/providers/RuntimeConfigProvider':{useRuntimeConfig:()=>({loading:false,config:state.runtime})},
    };
    const js=ts.transpileModule(readFileSync('src/app/'+file,'utf8'),{
      compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}
    }).outputText;
    ports['react/jsx-runtime']=require('react/jsx-runtime');
    const mod={exports:{}}, timers=new Map();let seq=0;
    new Function('require','module','exports','setTimeout','clearTimeout',js)(name=>{
      assert.ok(Object.hasOwn(ports,name),name);
      return ports[name];
    },mod,mod.exports,(fn,ms)=>{const id=++seq;timers.set(id,{fn,ms});return id;},id=>timers.delete(id));
    let tree;
    const element=()=>React.createElement(mod.exports.default);
    const update=async delta=>{Object.assign(state,delta);await act(async()=>tree.update(element()));};
    try {
      await act(async()=>{tree=create(element());});
      assert.equal(tree.root.findByType('Redirect').props.href,land);
      assert.deepEqual(selections,['public-first']);
      redirects.length=0;
      await update({id:'fixture-second',profile:{},scopes:[],active:null});
      assert.deepEqual(redirects,[],'previous account must not unlock the new index while its scope is loading');
      assert.equal(tree.root.findAllByType('ActivityIndicator').length,1);
      await update({scopes:[{scope_id:'public-second',scope_type:'PUBLIC'}]});
      assert.equal(tree.root.findByType('Redirect').props.href,land);
      assert.deepEqual(selections,['public-first','public-second']);
      await act(async()=>pending[0]());
      await update({profile:{...state.profile,refreshed:true}});
      assert.deepEqual(selections,['public-first','public-second'],'late completion must not clear another account’s pending reset');
      if(file==='index.tsx'){
        await update({runtime:{update_required:true}});
        assert.equal(tree.root.findByType('Redirect').props.href,'/system/update-required');
        await update({runtime:{}});
      }
      await update({runtime:{pilot_access_required:true,pilot_access_granted:false}});
      assert.equal(tree.root.findByType('Redirect').props.href,'/system/pilot-access');
      await update({runtime:{pilot_access_required:true,pilot_access_granted:true}});
      assert.equal(tree.root.findByType('Redirect').props.href,land);
      if(file==='index.tsx'){
        process.env.EXPO_PUBLIC_BUKLOD_GENESIS_PRODUCTION_RC='false';
        await update({profile:{...state.profile,legacy:true}});
        assert.equal(tree.root.findByType('Redirect').props.href,'/(tabs)/buklod');
        process.env.EXPO_PUBLIC_BUKLOD_GENESIS_PRODUCTION_RC=profile.EXPO_PUBLIC_BUKLOD_GENESIS_PRODUCTION_RC;
      }
      await update({requiresAcceptance:true});
      assert.equal(tree.root.findByType('Redirect').props.href,'/privacy/consent');
      await update({runtime:{maintenance_mode:true}});
      assert.equal(tree.root.findByType('Redirect').props.href,'/system/maintenance');
      await update({id:null});
      assert.equal(tree.root.findByType('Redirect').props.href,'/(auth)/login');
    } finally {
      if(tree)await act(async()=>tree.unmount());
      globalThis.IS_REACT_ACT_ENVIRONMENT=prior;
    }
  });
}
