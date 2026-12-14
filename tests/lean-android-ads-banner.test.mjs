import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

// Drive the actual request and deadline effects with React dependency semantics.
function slot(){
  const src=readFileSync('src/components/BuklodCommunityInlineAd.android.tsx','utf8');
  const start=src.indexOf('  useEffect(() => {\n    if (\n      !canAttempt');
  const run=new vm.Script(src.slice(start,src.indexOf('  const recoverFailedSlot',start)));
  const hooks=[],timers=new Map(),events=[];
  let index=0,id=0;
  const state={canAttempt:true,currentlyVisible:true,nativeFailed:true,bannerUnitId:'unit',
    bannerRequestStarted:{current:false},nativeRequestStarted:{current:true},bannerFailed:false,
    bannerRequestReady:false,bannerLoaded:false,diagnosticPlacement:'fixture',pathname:'/buklod',
    placementId:'public_wall_feed',requestKey:'slot',reservationTick:0,bannerFailedAt:{current:0},
    bannerTimeoutRef:{current:null},bannerFallbackTimeoutMs:14000,
    setBannerRequestReady:v=>state.bannerRequestReady=v,setBannerFailed:v=>state.bannerFailed=v,
    recordBuklodAdEvent:(_,event)=>events.push(event),
    setTimeout:(fn,delay)=>{assert.equal(delay,14000);timers.set(++id,fn);return id;},
    clearTimeout:key=>timers.delete(key),
    useEffect(fn,deps){
      const i=index++,old=hooks[i];
      if(old && deps.every((v,j)=>v===old.deps[j]))return;
      old?.cleanup?.();
      hooks[i]={deps,cleanup:fn()};
    }};
  const ctx=vm.createContext(state);
  const render=patch=>{Object.assign(state,patch);index=0;run.runInContext(ctx);};
  render({});render({});
  return {render,timers,events,state,unmount:()=>hooks.forEach(h=>h.cleanup?.())};
}
test('a visibility transition cannot strand the accepted banner without its deadline',()=>{
  const s=slot();
  const [initial]=s.timers.keys();
  s.render({currentlyVisible:false});
  s.render({currentlyVisible:true,reservationTick:1});
  assert.deepEqual([...s.timers.keys()],[initial]);
  s.timers.get(initial)();
  assert.equal(s.state.bannerFailed,true);
  assert.deepEqual(s.events,['ad_request','ad_failed']);
});
test('success, no-fill, disposal and unmount cancel pending deadlines',()=>{
  for(const change of [{bannerLoaded:true},{bannerFailed:true},{bannerRequestReady:false},null]){
    const s=slot();
    assert.equal(s.timers.size,1);
    if(change)s.render(change);else s.unmount();
    assert.equal(s.timers.size,0);
    assert.deepEqual(s.events,['ad_request']);
  }
});
