// Mount /points against synthetic RLS rows. No network, ad SDK or credit backend.
const test = globalThis.test ?? require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const ts = require('typescript');
const React = require('react');
const { act, create } = require('react-test-renderer');
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const modules = new Map();
function load(path,resolve,bonus) {
  if(!modules.has(path)){
    const { outputText } = ts.transpileModule(readFileSync('src/'+path,'utf8'),{
      compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},
    });
    modules.set(path,new Function('exports','require','process','__DEV__',outputText));
  }
  const exports={};
  modules.get(path)(exports,resolve,{env:{EXPO_PUBLIC_APP_ENV:'production',
    EXPO_PUBLIC_POINTS_REWARDED_BONUS_ENABLED:String(bonus)}},false);
  return exports;
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const claimLabel='Claim 5 BUKLOD Points for this activity';
const claimRpc='claim_my_buklod_reward_event',rankRpc='get_my_buklod_rank_dashboard';
const receipt={claimed_points:5,available_points:43,lifetime_points:100,rank_up:true,rank_name:'New rank'};
async function mountPoints(options,run){
  let owner='alice', after=false, tree;
  const calls=[], events=[], ads=[], errors=[];
  const rows=Array.from({length:options.count??2},(_,i)=>({
    id:'ledger-'+i,activity_type:'community_post',direction:'credit',description:'Activity '+i,
    claim_state:'pending',points:i===0?5:3,created_at:new Date().toISOString(),
  }));
  const current=()=>after ? rows.slice(1) : rows;
  const supabase={
    auth:{getSession:async()=>({data:{session:{user:{id:options.session??owner}}}})},
    rpc:async(name,args)=>{
      calls.push(name);
      if(name===claimRpc){
        assert.deepEqual(args,{p_event_id:'event-ledger-0'});
        if(options.wait)await options.wait;
        if(options.error)return {error:options.error};
        after=true;
        return {data:options.result??receipt};
      }
      if(name===rankRpc){
        if(after&&options.rankWait)await options.rankWait;
        if(after&&options.rankError)return {error:options.rankError};
        return {data:{lifetime:{points:after?100:95,rank_name:after?'New rank':'Previous',points_to_next:after?20:5}}};
      }
      if(name==='get_buklod_points_leaderboard')return {data:[]};
      if(name==='get_my_buklod_points_dashboard')return {data:{
        available_points:owner==='bob'?11:after?43:34,lifetime_points:after?100:95,
        pending_claimable_points:current().reduce((n,r)=>n+r.points,0),weekly_rank:after?4:7,
      }};
      if(name==='get_my_buklod_claim_groups_v1')return {data:current().length?[{
        group_key:'posting',group_label:'Posting',event_count:current().length,total_points:current().reduce((n,r)=>n+r.points,0),
      }]:[]};
      if(name==='get_my_buklod_ad_points_status_v1')return {data:{enabled:true,remaining:2,points:5}};
      throw Error('Unexpected RPC '+name);
    },
    from(table){
      const eq={};
      return {
        select(){return this;}, order(){return this;}, is(){return this;},
        eq(key,value){eq[key]=value;return this;},
        async limit(n){
          calls.push(table+':'+n);
          return {data:table==='buklod_points_evaluations'?[]:rows.slice(0,n).map((r,i)=>after&&i===0?{...r,claim_state:'claimed'}:r)};
        },
        async range(start,end){
          calls.push('cards:'+start+'-'+end);
          assert.equal(eq.user_id,owner);
          return {data:current().slice(start,end+1)};
        },
        async in(key,ids){
          calls.push('events:'+ids.length);
          assert.equal(eq.user_id,owner);
          return {data:ids.map(id=>({id:'event-'+id,source_point_id:id}))};
        },
        async maybeSingle(){
          calls.push('ledger:'+eq.id);
          assert.equal(eq.user_id,owner);
          return {data:{...rows[0],claim_state:options.ledgerState??(after?'claimed':'pending')}};
        },
      };
    },
  };
  const native = new Proxy({
    StyleSheet:{create:x=>x},Animated:{View:'AnimatedView',Value:class{setValue(){} interpolate(){return 1;}}},
  },{get:(obj,k)=>obj[k]??k});
  const f={
    supabase, useAuth:()=>({user:{id:owner},profile:{},hasRole:()=>false}),
    useLocalSearchParams:()=>({}), useFocusEffect:fn=>React.useEffect(fn,[fn]),
    useBuklodReduceMotion:()=>true, isGenesisPreviewBuild:()=>false, shared:{},
    offlineFailureWindow:()=>({reset(){},defer:()=>false}),isConnectivityFailure:()=>false,
    CharacterEventType:{MILESTONE_REACHED:'rank',POINTS_CLAIMED:'points'},
    useBuklodCharacterEventsOptional:()=>({emit:e=>events.push(e)}),
    useAudioPlayer:()=>({seekTo:async()=>{},play(){}}), warmBuklodAdOpportunity:()=>{},
    notificationAsync:async kind=>{if(kind==='error')errors.push(kind);},
    NotificationFeedbackType:{Success:'ok',Error:'error'},selectionAsync:async()=>{},
    showBuklodAdOpportunity:async name=>{ads.push(name);if(options.noFill)throw Error('No fill');return options.ad??false;},
  };
  function resolve(name){
    if(name==='react'||name.startsWith('react/'))return require(name);
    if(name==='react-native')return native;
    if(name.endsWith('BuklodPointsRewardsScreen'))return f.screen;
    if(name.endsWith('buklodPointsClaimView'))return require('../src/lib/buklodPointsClaimView.ts');
    return new Proxy({__esModule:true,default:name.split('/').pop()},{
      get:(obj,k)=>obj[k]??f[k]??(/^[A-Z]/.test(k)?k:()=>({})),
    });
  }
  for(const path of ['lib/performance/queryCache.ts','lib/buklodRewards.ts','lib/buklodPointsAdBonus.ts'])
    Object.assign(f,load(path,resolve,options.bonus));
  f.screen=load('components/points/BuklodPointsRewardsScreen.tsx',resolve,options.bonus);
  const Screen=load('app/points/index.tsx',resolve,options.bonus).default;
  const previous=[globalThis.requestAnimationFrame,globalThis.cancelAnimationFrame];
  globalThis.requestAnimationFrame=fn=>setImmediate(fn);
  globalThis.cancelAnimationFrame=id=>clearImmediate(id);
  const render=()=>React.createElement(Screen);
  const label=accessibilityLabel=>tree.root.findAllByProps({accessibilityLabel});
  const press=async()=>{await act(async()=>{label(claimLabel)[0].props.onPress();await tick();});};
  const amount=label=>tree.root.findByProps({label}).props.value;
  const text=()=>tree.root.findAllByType('Text').map(n=>n.children.join('')).join('|');
  try{
    await act(async()=>{tree=create(render());await tick();});
    assert.equal(amount('Available Points'),34);
    assert.equal(label(claimLabel).length,1);
    calls.length=0;
    await run({press,calls,events,ads,errors,amount,text,label,tree,
      remount:async()=>{await act(async()=>tree.unmount());await act(async()=>{tree=create(render());await tick();});},
      tap:async title=>{await act(async()=>{
        let node=tree.root.findAllByType('Text').find(n=>n.children.join('')===title);
        while(node&&!node.props.onPress)node=node.parent;
        assert.ok(node,title);
        node.props.onPress();await tick();
      });},
      changeOwner:async id=>{owner=id;await act(async()=>{tree.update(render());await tick();});},
      refresh:()=>act(async()=>{await tree.root.findByType('BuklodPortalScrollView').props.refreshControl.props.onRefresh();}),
    });
  }finally{
    if(tree)await act(async()=>tree.unmount());
    [globalThis.requestAnimationFrame,globalThis.cancelAnimationFrame]=previous;
  }
}

test('positive claim uses the server balances, keeps history and emits rank and optional ad once',()=>mountPoints({bonus:true},
  async({press,calls,amount,text,label,ads,events,refresh})=>{
    await press();
    assert.equal(amount('Available Points'),43);
    assert.equal(amount('Lifetime Points'),100);
    assert.equal(amount('Ready to Claim'),3);
    assert.equal(label(claimLabel).length,0);
    assert.equal(label('Claim 3 BUKLOD Points for this activity').length,1);
    assert.match(text(),/New rank/);
    assert.match(text(),/2 recent records/);
    assert.deepEqual(events.map(e=>e.type),['rank','points']);
    assert.deepEqual(ads,['points_claim_success']);
    assert.equal(label('Optional watch ad to earn 5 more Points after claiming').length,1);
    assert.deepEqual(calls,[claimRpc,rankRpc]);
    calls.length=0;
    await refresh();
    assert.equal(calls.filter(c=>c==='buklod_points_ledger:300').length,1);
    assert.equal(calls.filter(c=>c==='buklod_points_evaluations:50').length,1);
  }));

test('a duplicate checks only the owned ledger and summaries, with no second reward or ad',()=>mountPoints({
  result:{claimed_points:0,available_points:0,lifetime_points:0,ack_only:true},bonus:true,
},async({press,calls,events,ads,label,amount,text})=>{
  await press();
  assert.deepEqual(calls,[claimRpc,'ledger:ledger-0','get_my_buklod_points_dashboard',rankRpc]);
  assert.equal(amount('Available Points'),43);
  assert.equal(amount('Ready to Claim'),3);
  assert.equal(label(claimLabel).length,0);
  assert.match(text(),/already claimed/);
  assert.deepEqual([events,ads],[[],[]]);
}));

test('a failed claim keeps the pending card and balance without retry or ad',()=>mountPoints({
  error:{message:'Permission denied'},
},async({press,calls,events,ads,label,amount,errors})=>{
  await press();
  assert.deepEqual(calls,[claimRpc]);
  assert.equal(amount('Available Points'),34);
  assert.equal(amount('Ready to Claim'),8);
  assert.equal(label(claimLabel).length,1);
  assert.deepEqual([events,ads,errors],[[],[],['error']]);
}));

test('an acknowledgement alone cannot remove a pending credit or show success',()=>mountPoints({
  ledgerState:'pending',result:{...receipt,ack_only:true},
},async({press,calls,events,ads,label,amount})=>{
  await press();
  assert.deepEqual(calls,[claimRpc,'ledger:ledger-0']);
  assert.equal(amount('Available Points'),34);
  assert.equal(label(claimLabel).length,1);
  assert.deepEqual([events,ads],[[],[]]);
}));

test('a malformed credit triggers a single bounded reconciliation and no invented award',()=>mountPoints({
  result:{...receipt,available_points:null},
},async({press,calls,events,ads,amount})=>{
  await press();
  assert.equal(calls.filter(x=>x===claimRpc).length,1);
  for(const name of ['buklod_points_ledger:300','buklod_points_evaluations:50','cards:0-99'])
    assert.equal(calls.filter(c=>c===name).length,1);
  assert.equal(amount('Available Points'),43);
  assert.deepEqual([events,ads],[[],[]]);
}));

test('double taps, refresh during claim, late rank and optional ad failure cannot replay a credit',async()=>{
  const wait=Promise.withResolvers(),rank=Promise.withResolvers();
  await mountPoints({wait:wait.promise,rankWait:rank.promise,noFill:true},async({label,refresh,events,calls,amount,text})=>{
    const stale=label(claimLabel)[0].props.onPress;
    await act(async()=>{stale();stale();await tick();});
    await refresh();
    assert.deepEqual(calls,[claimRpc]);
    assert.equal(amount('Available Points'),34);
    await act(async()=>{wait.resolve();await tick();});
    assert.equal(amount('Available Points'),43);
    assert.equal(label(claimLabel).length,0);
    assert.match(text(),/New rank/);
    await act(async()=>{rank.resolve();await tick();});
    await act(async()=>{stale();await tick();});
    assert.deepEqual(calls,[claimRpc,rankRpc]);
    assert.deepEqual(events.map(e=>e.type),['rank','points']);
  });
});

test('switching accounts while the claim is pending suppresses stale feedback, reads and ads',async()=>{
  const wait=Promise.withResolvers();
  await mountPoints({wait:wait.promise},async({press,changeOwner,calls,events,ads,amount,label})=>{
    await press();
    assert.deepEqual(calls,[claimRpc]);
    await changeOwner('bob');
    calls.length=0;
    await act(async()=>{wait.resolve();await tick();});
    assert.equal(amount('Available Points'),11);
    assert.equal(label(claimLabel).length,1);
    assert.deepEqual([calls,events,ads],[[],[],[]]);
  });
});

test('account mismatch blocks a stale button before the financial RPC',async()=>{
  const options={};
  await mountPoints(options,async({press,calls,events,ads})=>{
    options.session='someone-else';
    await press();
    assert.deepEqual([calls,events,ads],[[],[],[]]);
  });
});

test('rank read failure preserves receipt and the last card leaves no empty group',()=>mountPoints({
  count:1,rankError:{message:'offline'},
},async({press,calls,events,text,amount})=>{
  await press();
  assert.equal(amount('Available Points'),43);
  assert.equal(amount('Ready to Claim'),0);
  assert.match(text(),/New rank/);
  assert.match(text(),/refresh rank progress/);
  assert.deepEqual(calls,[claimRpc,rankRpc]);
  assert.deepEqual(events.map(e=>e.type),['rank','points']);
}));

test('cached remount preserves the next page offset and on-demand leaderboard positions',()=>mountPoints({
  count:101,result:{...receipt,rank_up:false},
},async({press,remount,tap,calls,amount,label,events,text})=>{
  await press();
  assert.deepEqual(events.map(e=>e.type),['points']);
  assert.deepEqual(calls,[claimRpc,rankRpc]);
  calls.length=0;
  await remount();
  assert.equal(label(claimLabel).length,0);
  assert.equal(amount('Available Points'),43);
  assert.equal(amount('Ready to Claim'),300);
  assert.deepEqual(calls,[]);
  await tap('LOAD MORE INDIVIDUAL REWARDS');
  assert.deepEqual(calls,['cards:99-198','events:1']);
  assert.equal(label('Claim 3 BUKLOD Points for this activity').length,100);
  calls.length=0;
  await tap('CIRCLE RANK');
  assert.deepEqual(calls.sort(),['get_buklod_points_leaderboard','get_my_buklod_points_dashboard']);
  assert.match(text(),/#4/);
}));
