const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const test = require('node:test');
const ts = require('typescript');

const js = ts.transpileModule(readFileSync('src/lib/smartDrawer/localStore.ts','utf8'),{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS},
}).outputText;
function deferred(){
  let resolve;
  const promise=new Promise(done=>{resolve=done;});
  return {promise,resolve};
}
function fixture({holdList=false,holdSigning=false}={}){
  let active='owner', listReads=0;
  const signingStarted=deferred(),signing=deferred(),listStarted=deferred(),list=deferred();
  const synthetic={user_id:'owner',id:'note',revision:1,updated_at:'2026-12-08T00:00:00Z',
    item:{id:'note',title:'Synthetic note',assets:[{id:'file',cloudPath:'owner/note/file'}]}};
  const backend={
    auth:{getSession:async()=>({data:{session:{user:{id:active}}}})},
    from(){
      const q={
        select(){return q;},eq(){return q;},not(){return q;},order(){return q;},
        limit(){
          listReads++;
          listStarted.resolve();
          return holdList?list.promise:Promise.resolve({data:[synthetic]});
        },
        maybeSingle:async()=>({data:synthetic}),
      };
      return q;
    },
    storage:{from:()=>({createSignedUrl:async()=>{
      signingStarted.resolve();
      return holdSigning?signing.promise:{data:{signedUrl:'https://example.invalid/fixture'}};
    }})},
  };
  const modules={
    '@react-native-async-storage/async-storage':{getItem:async()=>null},
    'expo-crypto':{},'expo-file-system/legacy':{},'base64-arraybuffer':{},
    'react-native':{Platform:{OS:'android'}},'@/lib/supabase':{supabase:backend},
    './legacyStore':{initializeSmartDrawerStore:async()=>{},querySmartDrawerItems:async()=>[],itemMatchesView:()=>true,relevanceScore:()=>0},
  };
  const exports={};
  new Function('exports','require',js)(exports,id=>{
    assert.ok(Object.hasOwn(modules,id),id);
    return modules[id];
  });
  return {exports,listStarted,signingStarted,list,signing,
    switchAccount:()=>{active='another-account';},
    count:()=>listReads,synthetic};
}

test('Drawer discards pending list and summary results after switching accounts',async()=>{
  const f=fixture({holdList:true});
  const list=f.exports.querySmartDrawerItems('owner');
  const summary=f.exports.getSmartDrawerSummary('owner');
  await f.listStarted.promise;
  await new Promise(setImmediate);
  assert.equal(f.count(),1,'list and summary share one in-flight read');
  f.switchAccount();
  f.list.resolve({data:[f.synthetic]});
  await Promise.all([assert.rejects(list,/Sign in to your Drawer account/),
    assert.rejects(summary,/Sign in to your Drawer account/)]);
});

test('Drawer only returns a hydrated detail to the still-current account',async()=>{
  const stable=fixture();
  const item=await stable.exports.getSmartDrawerItem('owner','note');
  assert.equal(item.title,'Synthetic note');
  assert.equal(item.assets[0].uri,'https://example.invalid/fixture');

  const f=fixture({holdSigning:true});
  const result=f.exports.getSmartDrawerItem('owner','note');
  await f.signingStarted.promise;
  f.switchAccount();
  f.signing.resolve({data:{signedUrl:'https://example.invalid/fixture'}});
  await assert.rejects(result,/Sign in to your Drawer account/);
});
