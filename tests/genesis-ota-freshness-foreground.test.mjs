import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';

const read = (path) => readFileSync(new URL('../'+path, import.meta.url), 'utf8');
const policySource = read('src/lib/buklodSilentOtaPolicy.ts');
const hostSource = read('src/components/BuklodOtaFreshnessHost.native.tsx');

function mount({genesis=true, active=true, availability=[false], enabled=true}={}) {
  let now=0, checks=0, downloads=0, nextId=0, listener;
  const timers = new Map();
  const time={now:()=>now};
  const policy = new Function('Date', stripTypeScriptTypes(policySource).replace(/^export /gm,'') +
    '\nreturn {createSilentOtaDownloader, GENESIS_OTA_INITIAL_CHECK_MS: typeof GENESIS_OTA_INITIAL_CHECK_MS === "number" ? GENESIS_OTA_INITIAL_CHECK_MS : undefined};')(time);
  const appState = {
    currentState: active?'active':'background',
    addEventListener(_event,callback) {
      listener=callback;
      return {remove(){listener=undefined;}};
    },
  };
  const updates = {
    isEnabled:enabled,
    async checkForUpdateAsync() {
      const result=availability[checks++];
      if (result instanceof Error) throw result;
      return {isAvailable:result??false};
    },
    async fetchUpdateAsync(){downloads++; return {isNew:true};},
    reloadAsync(){assert.fail('OTA must not restart the active app');},
  };
  let unmount;
  const host = new Function('Updates','useEffect','AppState','createSilentOtaDownloader','GENESIS_OTA_INITIAL_CHECK_MS',
    'isGenesisPreviewBuild','__DEV__','setTimeout','clearTimeout','Math',
    stripTypeScriptTypes(hostSource.replace(/^import .*;\r?$/gm,'')
      .replace('export default function','function')) + '\nreturn BuklodOtaFreshnessHost;')(
    updates, (effect)=>{unmount=effect();}, appState, policy.createSilentOtaDownloader,
    policy.GENESIS_OTA_INITIAL_CHECK_MS, ()=>genesis, false, (fn,after)=>{
      const id=++nextId;
      timers.set(id,{fn,at:now+after});
      return id;
    }, (id)=>timers.delete(id), {floor:Math.floor,random:()=>0});
  assert.equal(host(),null);
  return {
    checks:()=>checks, downloads:()=>downloads, unmount:()=>unmount?.(),
    state(state) {appState.currentState=state; listener?.(state);},
    async to(target) {
      while(true) {
        const next=[...timers.entries()].sort((a,b)=>a[1].at-b[1].at)[0];
        if(!next || next[1].at>target) break;
        now=next[1].at;
        timers.delete(next[0]);
        next[1].fn();
        for(let i=0;i<12;i++) await Promise.resolve();
      }
      now=target;
    },
  };
}
test('Genesis checks after cold start and continues at the normal interval without an AppState transition', async()=>{
  const host=mount({availability:[false,true]});
  await host.to(49999);
  assert.equal(host.checks(),0);
  await host.to(50000);
  assert.equal(host.checks(),1);
  await host.to(3654999);
  assert.equal(host.checks(),1);
  await host.to(3655000);
  assert.equal(host.checks(),2);
  assert.equal(host.downloads(),1);
  await host.to(10000000);
  assert.equal(host.checks(),2,'downloaded update waits for next launch');
});
test('Legacy retains the hourly interval and an unmounted host performs no work', async()=>{
  const host=mount({genesis:false});
  await host.to(3604999);
  assert.equal(host.checks(),0);
  await host.to(3605000);
  assert.equal(host.checks(),1);
  host.unmount();
  await host.to(12000000);
  assert.equal(host.checks(),1);
});
test('Foreground retry observes the failure cooldown and never checks in background', async()=>{
  const host=mount({availability:[new Error('offline'),true]});
  host.state('background');
  await host.to(80000);
  assert.equal(host.checks(),0);
  host.state('active');
  host.state('active');
  await host.to(85000);
  assert.equal(host.checks(),1);
  await host.to(1889999);
  assert.equal(host.checks(),1);
  await host.to(1890000);
  assert.equal(host.downloads(),1);
});
test('An updates-disabled build never schedules a check',async()=>{
  const host=mount({enabled:false});
  host.state('active');
  await host.to(12000000);
  assert.equal(host.checks(),0);
});
