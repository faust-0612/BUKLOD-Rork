// Run with node --test after installing the locked React and TypeScript dependencies.
const test = globalThis.test ?? require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const ts = require('typescript');
const React = require('react');
const { act, create } = require('react-test-renderer');
const { WALL_PLAYFUL_STARTERS: starters } = require('../src/lib/communityWallEntertainment.ts');
const { text: thanks } = starters.find(s => s.label === 'Salamat');
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const screen = ts.transpileModule(readFileSync('src/app/(tabs)/buklod.tsx', 'utf8'), {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;

async function mountWall(os, run) {
  let owner = 'alice';
  const writes = [], queued = [], alerts = [];
  const photo = { id:'one', uri:'file:///test.jpg', mimeType:'image/jpeg', sizeBytes:1024 };
  const native = new Proxy({
    Platform:{ OS:os, select:values=>values[os] ?? values.default },
    StyleSheet:{create:s=>s}, Dimensions:{get:()=>({width:390,height:844})},
    Modal:({visible, children})=>visible ? children : null,
    Alert:{alert:(...args)=>alerts.push(args)},
  }, {get:(obj,key)=>obj[key] ?? key});
  const gesture = new Proxy({}, {get:()=>()=>gesture});
  const fixtures = {
    ...require('../src/lib/communityWallEntertainment.ts'),
    ...require('../src/lib/communityWallLean.ts'),
    ...require('../src/lib/buklodMentionCompose.ts'),
    Gesture:gesture, useAuth:()=>({user:{id:owner},profile:{}}),
    useLocalSearchParams:()=>({}), useBuklodScope:()=>({activeScope:{scope_type:'PUBLIC'}}),
    useRuntimeConfig:()=>({featureEnabled:()=>true,config:{features:{wall_photo_capacity_available:true}}}),
    useBuklodPresentation:()=>({colors:{},shared:{},paletteId:'nightPine'}),
    buklodVisual:{size:{touch:44}}, useNetwork:()=>({online:os==='web'}),
    FlashList:({ListHeaderComponent,...props})=>React.createElement('Feed',props,ListHeaderComponent),
    buildCommunityFeedWithInlineAds:rows=>rows, useWallReading:()=>({marks:[]}), useWallPending:()=>[],
    BUKLOD_POST_MOTION_PRESETS:[], pickCommunityGallery:async()=>({photos:[photo]}),
    getNativeWallOutbox:()=>({inspect:async()=>null}), readWallPublishCheckpoint:async()=>null,
    queueWallAction:async(...args)=>queued.push(args),
    enqueueCommunityPublish:(_owner,_notice,post)=>queued.push(post),
    beginWallPublishCheckpoint:async()=>'checkpoint', extractCreatedRecordId:()=> 'post-id',
    supabase:{ auth:{getSession:async()=>({data:{session:{user:{id:owner}}}})},
      rpc:async(name,args)=>{writes.push([name,args]);return {data:'post-id'};} },
  };
  // Keep the canonical route, header, controls and publish handler. Isolate unrelated feed effects and I/O.
  const route = {};
  new Function('exports','require',screen)(route, name=>{
    if (name === 'react') return {...React,useEffect:()=>{},useLayoutEffect:()=>{}};
    if (name.startsWith('react/')) return require(name);
    if (name === 'react-native') return native;
    return new Proxy({__esModule:true,default:name.split('/').pop()}, {
      get:(obj,key)=>obj[key] ?? fixtures[key] ?? (/^[A-Z]/.test(key) ? key : ()=>({})),
    });
  });
  let tree;
  const render = ()=>React.createElement(route.default);
  const find = props=>tree.root.findByProps(props);
  const press = props=>act(async()=>{await find(props).props.onPress();});
  const field = ()=>tree.root.findByType('BuklodMentionField').props;
  const button = title=>press({title});
  const start = label=>press({accessibilityLabel:'Start '+label+' post'});
  const edit = text=>act(async()=>field().onChangeText(text));
  try {
    await act(async()=>{tree=create(render());});
    await run({find,press,field,button,start,edit,writes,queued,photo,
      changeOwner:next=>act(async()=>{owner=next;tree.update(render());})});
    assert.deepEqual(alerts,[]);
  } finally {if(tree)await act(async()=>tree.unmount());}
}

for(const os of ['android','web']) {
  test(os+' Wall switches Salamat and every starter, publishes only on POST and resets',()=>mountWall(os,
    async({find,field,button,start,writes,queued})=>{
      await start('Salamat');
      assert.equal(field().value,thanks);
      for(const starter of starters){
        await start(starter.label);
        assert.equal(field().value,starter.text);
        assert.equal(field().audience,'public');
      }
      assert.deepEqual([queued.length,writes.length],[0,0]);
      await button('POST');
      assert.equal(queued.length,1);
      const body=starters.at(-1).text.trim();
      if(os==='web'){
        await act(async()=>queued[0](()=>{}));
        const posts=writes.filter(([name])=>name==='create_buklod_community_post_v3');
        assert.equal(posts.length,1);
        assert.equal(posts[0][1].p_body,body);
        assert.equal(posts[0][1].p_audience,'public');
        assert.equal(posts[0][1].p_category,'discussion');
      }else{
        assert.deepEqual(queued[0].slice(0,2),['alice',{kind:'post',body,audience:'public',
          category:'discussion',groupId:null,churchId:null,mentions:[]}]);
      }
      find({accessibilityLabel:'Write a Community post'});
      await start('Joke');
      assert.equal(field().value,starters.find(s=>s.label==='Joke').text);
      assert.equal(queued.length,1);
    }));
  test(os+' edited starters, manual copies, cancel, stale confirmation and explicit replacement',()=>mountWall(os,
    async({start,field,edit,find,button,queued,writes})=>{
      await start('Salamat');
      await edit(thanks+'my family');
      await start('Hot Take');
      assert.equal(field().value,thanks+'my family');
      const stale=find({title:'Replace text'}).props.onPress;
      await button('Keep draft');
      await act(async()=>stale());
      assert.equal(field().value,thanks+'my family');
      await edit(thanks);
      await start('Joke');
      assert.equal(field().value,thanks);
      const old=find({title:'Replace text'}).props.onPress;
      await edit('Newer work');
      await act(async()=>old());
      assert.equal(field().value,'Newer work');
      await start('Question');
      await button('Replace text');
      assert.equal(field().value,starters.find(s=>s.label==='Question').text);
      await start('Salamat');
      assert.equal(field().value,thanks);
      assert.deepEqual([queued.length,writes.length],[0,0]);
    }));
}
test('Media-only and mentioned drafts stay private, replacement keeps the photo and drops stale mentions',()=>mountWall('android',
  async({press,start,field,edit,button,queued,photo})=>{
    await press({accessibilityLabel:'Add one photo to Community post'});
    await start('Joke');
    await button('Keep draft');
    assert.equal(field().value,'');
    await edit('Hello @Friend');
    await act(async()=>field().onMentionsChange([{user_id:'peer',full_name:'Friend'}]));
    await start('Salamat');
    await button('Keep draft');
    assert.equal(field().value,'Hello @Friend');
    assert.equal(field().mentions[0].user_id,'peer');
    await start('Salamat');
    await button('Replace text');
    assert.deepEqual(field().mentions,[]);
    assert.equal(field().value,thanks);
    await start('Joke');
    await button('Keep draft');
    assert.equal(queued.length,0);
    await button('POST');
    assert.equal(queued.length,1);
    assert.equal(queued[0][2].uri,photo.uri);
    assert.deepEqual(queued[0][1].mentions,[]);
  }));
test('Account changes discard stale starter confirmations and never inherit text, mentions or media',()=>mountWall('web',
  async({start,edit,find,field,changeOwner,queued,press})=>{
    await press({accessibilityLabel:'Add one photo to Community post'});
    await start('Salamat');
    await press({title:'Replace text'});
    await edit('Alice only @Friend');
    await act(async()=>field().onMentionsChange([{user_id:'peer',full_name:'Friend'}]));
    await start('Joke');
    const stale=find({title:'Replace text'}).props.onPress;
    await changeOwner('bob');
    find({accessibilityLabel:'Write a Community post'});
    await start('Question');
    await act(async()=>stale());
    assert.equal(field().value,starters.find(s=>s.label==='Question').text);
    assert.deepEqual(field().mentions,[]);
    await changeOwner('alice');
    find({accessibilityLabel:'Write a Community post'});
    assert.deepEqual(queued,[]);
  }));
