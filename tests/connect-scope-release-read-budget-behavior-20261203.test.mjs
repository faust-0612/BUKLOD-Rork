import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
const read = p => readFileSync(new URL('../'+p, import.meta.url),'utf8');
const url = s => 'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const timeout = url(stripTypeScriptTypes(read('src/lib/buklodAsyncTimeout.ts'),{mode:'transform'}));
const mock = url('export const supabase = {rpc: (...args) => globalThis.__scopeReadBudgetTestRpc(...args)};');
const source = read('src/lib/buklodReadBudget.ts').replace("'@/lib/supabase'",JSON.stringify(mock)).replace("'@/lib/buklodAsyncTimeout'",JSON.stringify(timeout));
const {boundedBuklodRead,readBuklodRoomDetails} = await import(url(stripTypeScriptTypes(source,{mode:'transform'})));
function pending() { let resolve,reject; const promise=new Promise((a,b)=>{resolve=a;reject=b;}); return {promise,resolve,reject}; }
test('bounded reads abort transport on timeout and settle promptly',async()=>{
 let signal; const d=pending();
 const builder={then:d.promise.then.bind(d.promise),abortSignal(s){signal=s;return d.promise;}};
 await assert.rejects(boundedBuklodRead(builder,10,'test read'),/test read timed out/);
 assert.equal(signal.aborted,true);
 d.resolve('late result');
});
test('coalesces only active requests for same account and scope; evicts success and failure',async()=>{
 const calls=[];
 globalThis.__scopeReadBudgetTestRpc=(name,args)=>{const d=pending();calls.push({name,args,d});return d.promise;};
 try{
  const a=readBuklodRoomDetails('one','alice');
  assert.equal(readBuklodRoomDetails('one','alice'),a);
  const b=readBuklodRoomDetails('one','bob'),c=readBuklodRoomDetails('two','alice');
  assert.notEqual(a,b);assert.notEqual(a,c);
  await assert.rejects(readBuklodRoomDetails('one',null),/Authentication required/);
  assert.equal(calls.length,3);
  calls[0].d.resolve({data:'alice'});calls[1].d.resolve({data:'bob'});calls[2].d.reject(new Error('offline'));
  assert.deepEqual(await a,{data:'alice'});assert.deepEqual(await b,{data:'bob'});await assert.rejects(c,/offline/);
  const d=readBuklodRoomDetails('one','alice'),e=readBuklodRoomDetails('two','alice');
  assert.equal(calls.length,5);calls[3].d.resolve('fresh');calls[4].d.resolve('recovered');
  assert.equal(await d,'fresh');assert.equal(await e,'recovered');
 }finally{delete globalThis.__scopeReadBudgetTestRpc;}
});
test('release gate retains source and behavioral tests',()=>{
 const s=read('scripts/release-gate.mjs');
 assert.match(s,/spawnSync\(process.execPath/);
 assert.ok(s.includes('genesis-shared-scope-read-budget-20261203.test.mjs'));
 assert.ok(s.includes('connect-scope-release-read-budget-behavior-20261203.test.mjs'));
});
