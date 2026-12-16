import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';

const source = readFileSync('src/app/clusters/index.tsx','utf8');
const callback = source.split('const load = useCallback(')[1].split(',\n    [query, owner, online, exploring]')[0];
function setup() {
  const calls = [];
  const noop = () => {};
  const context = {
    calls, owner:'a', clusterMemory:{owner:'a'}, searchRequest:{current:0},
    firstLoad:{current:true}, online:true, exploring:false, CLUSTER_CACHE_TTL_MS:60000,
    getMyClusters:async()=>{calls.push('mine');return ['member']},
    discoverClusters:async q=>{calls.push(q);return ['suggestion']},
    setDiscover:noop,setMyClusters:noop,setLoading:noop,setLoadError:noop,
    setSearching:noop,setRefreshing:noop,messageOf:String,
  };
  context.load = vm.runInNewContext(stripTypeScriptTypes('('+callback+')'),context);
  return context;
}
test('membership first, discovery on demand, refresh bypasses cache',async()=>{
  const c=setup();
  await c.load('');
  assert.deepEqual(c.calls,['mine']);
  assert.equal(c.clusterMemory.found,undefined);
  c.exploring=true;
  await c.load('');
  await c.load('church');
  assert.deepEqual(c.calls,['mine','','church']);
  await c.load('',true);
  assert.deepEqual(c.calls,['mine','','church','mine','']);
  assert.deepEqual(c.clusterMemory.found,['suggestion']);
});
test('offline, account change and superseded requests',async()=>{
  const c=setup();
  c.online=false;
  await c.load('');
  assert.deepEqual(c.calls,[]);
  c.online=true;
  const first=c.load('');
  c.searchRequest.current++;
  await first;
  assert.equal(c.clusterMemory.mine,undefined);
  const second=c.load('');
  c.clusterMemory={owner:'b'};
  await second;
  assert.deepEqual(c.clusterMemory,{owner:'b'});
});
