import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';

const read = p => readFileSync(new URL('../'+p, import.meta.url), 'utf8');
const native = read('src/lib/buklodAds.ts');

function fixture(manual=false) {
  const listeners=new Map();
  const emit=event=>listeners.get(event)?.();
  let state={pathname:'/hub',remoteFeatures:{ads_all:true}};
  let allowed=true, pass=false, reserve=true, loaded=true, shown=0, finished=[], requests=0;
  let pendingCheck=null;
  const timers=new Map(); let id=0;
  const source=native.slice(native.indexOf('type EntryBreakGuard'), native.length)
    .replaceAll('export async function','async function').replaceAll('export function','function');
  const env={
    Promise, Set, Object, Date, console:{warn(){}},
    getBuklodGlobalAdSafetySnapshot:()=>state,
    canWarmBuklodFullScreenAd:()=>allowed,
    isBuklodAdLightPassActive:()=>pendingCheck||Promise.resolve(pass),
    reserveBuklodFullScreenAd:async()=>reserve,
    finishBuklodFullScreenAd:async value=>{finished.push(value)},
    prepareInterstitial:async()=>{requests++},
    warmBuklodInterstitial:()=>{requests++},
    recordBuklodAdEvent:()=>{}, cleanupInterstitialListeners:()=>{},
    INTERSTITIAL_FAILURE_BACKOFF_MS:60000,nextLoadAt:0,
    AdEventType:{OPENED:'opened', CLOSED:'closed', ERROR:'error'},
    interstitial:{
      addAdEventListener:(event,fn)=>{listeners.set(event,fn);return ()=>listeners.delete(event)},
      show:async()=>{shown++;if(!manual){emit('opened');emit('closed');}}
    },
    get interstitialLoaded(){return loaded},set interstitialLoaded(v){loaded=v},
    setTimeout:fn=>{timers.set(++id,fn);return id},
    clearTimeout:key=>timers.delete(key),
  };
  const api=vm.runInNewContext(stripTypeScriptTypes(source)+'\n({maybeShowBuklodEntryInterstitial,maybeShowBuklodInterstitial})',env);
  return {...api, state, emit, listeners, setAllowed:v=>allowed=v,setPass:v=>pass=v,setReserve:v=>reserve=v,
    setLoaded:v=>loaded=v,setPending:v=>pendingCheck=v, stats:()=>({shown,finished,requests}),
    expire:()=>{for(const fn of [...timers.values()])fn()}};
}
test('only explicit safe Home content entries may use a ready creative',async()=>{
  for(const target of ['/bible','/kabihasnang-ligaw','/faith/hymns']){
    const f=fixture(); assert.equal(await f.maybeShowBuklodEntryInterstitial(target,()=>true),true);
    assert.equal(f.stats().shown,1);assert.equal(f.stats().requests,0);
  }
});
test('sensitive targets, non-Home, disabled feature and ad-light pass skip',async()=>{
  for(const target of ['/quiz','/faith/bible-quiz','/connect','/admin','/emergency','/feature-search']){
    const f=fixture();assert.equal(await f.maybeShowBuklodEntryInterstitial(target,()=>true),false);assert.equal(f.stats().shown,0);
  }
  const f=fixture();f.state.pathname='/connect';assert.equal(await f.maybeShowBuklodEntryInterstitial('/bible',()=>true),false);
  f.state.pathname='/hub';f.setAllowed(false);assert.equal(await f.maybeShowBuklodEntryInterstitial('/bible',()=>true),false);
  f.setAllowed(true);f.setPass(true);assert.equal(await f.maybeShowBuklodEntryInterstitial('/bible',()=>true),false);
  assert.equal(f.stats().shown,0);
});
test('no fill and cadence denial never request an ad during entry',async()=>{
  const f=fixture();f.setLoaded(false);
  assert.equal(await f.maybeShowBuklodEntryInterstitial('/bible',()=>true),false);
  f.setLoaded(true);f.setReserve(false);
  assert.equal(await f.maybeShowBuklodEntryInterstitial('/bible',()=>true),false);
  assert.equal(f.stats().requests,0);assert.equal(f.stats().shown,0);
});
test('late eligibility cannot display after the entry decision expires',async()=>{
  const f=fixture();let release;
  f.setPending(new Promise(r=>release=r));
  const pending=f.maybeShowBuklodEntryInterstitial('/bible',()=>true);
  f.expire();assert.equal(await pending,false);release(false);
  await new Promise(r=>setImmediate(r));
  assert.equal(f.stats().shown,0);
});
test('Home taps are single-flight and Quiz/web remain direct; no route-effect display',()=>{
  const home=read('src/components/home/BuklodExecutiveQuickAccess.tsx');
  assert.match(home,/if \(entryBusy\.current \|\| !entryActive\.current\) return/);
  assert.match(home,/Platform\.OS !== 'android' \|\| item\.route === '\/faith\/bible-quiz'/);
  assert.match(home,/if \(sameScreen\(\)\) router\.push\(item\.route/);
  assert.match(read('src/lib/buklodAds.web.ts'),/maybeShowBuklodEntryInterstitial/);
  assert.doesNotMatch(read('src/components/BuklodAdSafetyRouteBridge.tsx'),/maybeShowBuklodEntryInterstitial/);
});

test('native dispatch and open do not complete navigation before dismissal',async()=>{
  const f=fixture(true);
  const result=f.maybeShowBuklodEntryInterstitial('/bible',()=>true);
  await new Promise(r=>setImmediate(r));
  assert.equal(f.stats().shown,1);
  assert.deepEqual(f.stats().finished,[]);
  f.emit('opened');
  await new Promise(r=>setImmediate(r));
  assert.deepEqual(f.stats().finished,[]);
  f.emit('closed');
  assert.equal(await result,true);
  assert.deepEqual(f.stats().finished,[true]);
  assert.equal(f.listeners.size,0);
});
test('failed or missing callbacks release the reservation exactly once',async()=>{
  for(const error of [true,false]){
    const f=fixture(true);
    const result=f.maybeShowBuklodEntryInterstitial('/faith/hymns',()=>true);
    await new Promise(r=>setImmediate(r));
    if(error) f.emit('error'); else f.expire();
    assert.equal(await result,false);
    f.emit('closed');
    assert.deepEqual(f.stats().finished,[false]);
    assert.equal(f.listeners.size,0);
  }
});
