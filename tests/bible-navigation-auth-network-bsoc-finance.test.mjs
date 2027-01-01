import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import * as network from '../src/lib/buklodNetworkQuality.ts';

const read = path => readFileSync(path,'utf8');
const dns = 'java.net.UnknownHostException: Unable to resolve host "fixture.supabase.co": No address associated with hostname';
const down = () => network.noteNetInfoHint({isConnected:true,isInternetReachable:false});
const up = () => network.noteNetInfoHint({isConnected:true,isInternetReachable:true});
const server = {message:dns,status:503};
const invalid = {message:'Invalid credentials',status:401,code:'invalid_credentials'};
const permission = {message:'permission denied',code:'42501'};
const actionable = [server,invalid,permission,{code:'PGRST301',message:dns},
 {response:{status:429},message:dns},new Error('certificate verification failed: '+dns),
 {message:'Payment was declined. Network request failed'},new Error('JWT expired'),
 {message:'Failed to fetch',cause:permission},new Error('Storage full'),new Error('Request timed out'),
 new Error('Network policy violation'),new Error('Unknown failure'),
 new Error('503 Failed to fetch'), new Error('invalid_grant: Network request failed')];

// Load the production functions with explicit dependencies. No installed SDK,
// app build, credential store or real network request is required for this test.
function load(path,deps,names) {
 const js = stripTypeScriptTypes(read(path)).replace(/^import [^;]*;/gm,'').replace(/\bexport\s+/g,'');
 return Function(...Object.keys(deps),js+'\nreturn {'+names.join(',')+'};')(...Object.values(deps));
}
test.afterEach(()=>network.resetNetworkQualityForTests());
test('Android DNS, web disconnect and confirmed transport errors use one safe label',()=>{
 for(const err of [new Error(dns),{code:'ENETUNREACH'}, {cause:{message:dns}}, 'ERR_INTERNET_DISCONNECTED']){
  assert.equal(network.requestFailureMessage(err,'fallback'),'No network');
 }
 assert.equal(network.requestFailureMessage(server,'Service unavailable'),'Service unavailable');
 network.noteNetInfoHint({isConnected:true,isInternetReachable:null,cellularGeneration:'3g'});
 network.noteMeasuredRead(4000,false);
 assert.equal(network.hasOfflineEvidence(),false);
 assert.equal(network.isConnectivityFailure(new Error('Failed to fetch')),false);
 down();
 for(const text of ['Failed to fetch','TypeError: Network request failed','NetworkError when attempting to fetch resource.']){
  assert.ok(network.isConnectivityFailure(new Error(text)));
 }
 for(const err of actionable)assert.equal(network.isConnectivityFailure(err),false,err.message);
});
test('BSOC needs both verified loss and a transport failure. Escalation resumes for persistent faults',()=>{
 const window=network.offlineFailureWindow();
 assert.equal(window.defer(dns),false);
 down();
 for(const err of actionable)assert.equal(window.defer(err),false);
 assert.equal(window.defer(dns,true,0),true);
 assert.equal(window.defer(dns,true,5000),true);
 assert.equal(window.defer(dns,true,8000),false);
 window.reset();
 assert.equal(window.defer(dns,true,0),true);
 assert.equal(window.defer(dns,true,60000),false);
 assert.equal(network.offlineRouteFailure('/faith/bible-month',dns),true);
 for(const route of ['unknown','/:id/:id','/login','/admin/test','/points','/bayanihan/payout-profile','/security']){
  assert.equal(network.offlineRouteFailure(route,dns),false);
 }
 up();assert.equal(window.defer(dns),false);
});
test('a stuck, mixed, financial, unknown or exhausted queue stays actionable',()=>{
 const row={kind:'wall_comment',createdAt:0,attempts:1,maxAttempts:5,lastError:dns};
 assert.ok(network.transientOfflineQueue([row],true,62000));
 assert.ok(!network.transientOfflineQueue([row],false,62000));
 assert.ok(!network.transientOfflineQueue([row],true,300000));
 assert.ok(!network.transientOfflineQueue([],true,62000));
 for(const patch of [{lastError:'denied'},{lastError:null},{attempts:3},{maxAttempts:1},{kind:'wall_claim'},
                     {kind:'transfer'},{kind:'bible_grade'},{kind:'wallet_payment'},{kind:'unrecognized'}]){
  assert.equal(network.transientOfflineQueue([row,{...row,...patch}],true,62000),false);
 }
 assert.equal(row.attempts,1);
});
test('shared banner preserves authority, security, server, timeout and rate-limit categories',()=>{
 const {buildBuklodUserFeedback:build}=load('src/lib/buklodUserFeedback.ts',network,['buildBuklodUserFeedback']);
 down();
 const quiet=build({message:dns});
 assert.deepEqual([quiet.title,quiet.tone,quiet.needsSupport,quiet.supportCode],['No network','info',false,null]);
 assert.ok(!JSON.stringify(quiet).includes('supabase'));
 for(const [err,category] of [[permission,'PERMISSION_ERROR'],[invalid,'AUTH_ERROR'],[server,'SERVICE_UNAVAILABLE'],
  [{message:dns,status:429},'RATE_LIMIT'],[new Error('Request timed out'),'TIMEOUT_ERROR']]){
   assert.equal(build(err).category,category);
 }
 for(const err of actionable)assert.notEqual(build(err).category,'NETWORK_ERROR');
});
test('real sign-in handler keeps unknown, repeated and auth failures and never retries credentials',async()=>{
 let fault=null,calls=0;
 const logged=[];
 const deps={...network,withBuklodTimeout:promise=>promise,
  supabase:{auth:{signInWithPassword:async()=>{calls++;if(fault instanceof Error)throw fault;return {data:{},error:fault};}}},
  enqueueDeferredBuklodFailure:async code=>logged.push(code)};
 const {signInWithPasswordResilient:login}=load('src/lib/buklodAuthResilience.ts',deps,['signInWithPasswordResilient']);
 down();fault={message:dns};await login({});fault=new Error(dns);await login({});
 assert.equal(logged.length,0);
 await login({}); assert.deepEqual(logged,['AUTH_REQUEST_FAILED']);
 fault=invalid;await login({});fault=server;await login({});
 up();fault=new Error(dns);await login({});
 assert.equal(calls,6);assert.equal(logged.length,4);
});
test('events use read-only reconnect, retain account ownership and protect financial controls',()=>{
 const bible=read('src/app/faith/bible-month.tsx');
 for(const path of ['src/app/faith/bible-month.tsx','src/app/events/mzb-anniversary.tsx']){
  const source=read(path);
  assert.match(source,/useReconnectRead\(uid, loading \|\| busy, read\)/);
  assert.match(source,/loaded && loaded.owner === uid/);
  assert.match(source,/if \(message === NO_NETWORK\) return 'offline';\s*setLoaded\(null\)/);
 }
 assert.match(bible,/setFunding\(null\); setSelected\(''\)/);
 assert.match(bible,/!fund\?\.enabled \|\| !fund\.economics_enabled \|\| !fund\.withdrawals_enabled/);
 const health=read('src/components/BuklodMainHealthAgent.tsx');
 assert.match(health,/transientOfflineQueue\(after, offlineRef.current\)/);
 assert.match(health,/authOutage.current.defer\(failure, offlineRef.current\)/);
 assert.match(health,/errorSignature: 'SYNC_QUEUE_STUCK'/);
 assert.match(health,/errorSignature: 'AUTH_SESSION_STALE'/);
});
