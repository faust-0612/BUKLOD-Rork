const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {stripTypeScriptTypes}=require('node:module');
const root=process.env.BUKLOD_TEST_ROOT||path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
function setup(){
  const values=new Map();
  const storage={getItem:async k=>values.get(k)??null,setItem:async(k,v)=>{values.set(k,v);}};
  const code=stripTypeScriptTypes(read('src/lib/offlineSyncQueue.ts')).replace(/^import[^\n]*\n/gm,'').replace(/^export\s+/gm,'');
  const api=new Function('AsyncStorage',code+'\nreturn {enqueueOfflineAction,registerOfflineQueueHandler,drainOfflineQueue,getAccountRecoveryItems,hasOfflineRecoveryReceipt,removeOfflineQueueItem};')(storage);
  return {api,storage};
}
const add=(api,user='A')=>api.enqueueOfflineAction({kind:'test',payload:{},userId:user,dedupeKey:'a'});
test('server-confirmed handler receipt, not just a smaller queue, proves completion',async()=>{
  const {api}=setup();const item=await add(api);
  api.registerOfflineQueueHandler('test',async()=>({serverAcknowledged:true}));
  await api.drainOfflineQueue({userId:'A'});
  assert.equal((await api.getAccountRecoveryItems('A')).length,0);
  assert.equal(api.hasOfflineRecoveryReceipt(item),true);
});
test('void handler or manual removal is not proof of server acknowledgement',async()=>{
  const {api}=setup();const item=await add(api);
  api.registerOfflineQueueHandler('test',async()=>{});
  await api.drainOfflineQueue({userId:'A'});
  assert.equal(api.hasOfflineRecoveryReceipt(item),false);
  const next=await add(api);await api.removeOfflineQueueItem(next.id);
  assert.equal(api.hasOfflineRecoveryReceipt(next),false);
});
test('other account and no-op do not yield receipts',async()=>{
  const {api}=setup();const item=await add(api,'B');
  api.registerOfflineQueueHandler('test',async()=>({serverAcknowledged:true}));
  await api.drainOfflineQueue({userId:'A'});
  assert.equal((await api.getAccountRecoveryItems('A')).length,0);
  assert.equal((await api.getAccountRecoveryItems('B')).length,1);
  assert.equal(api.hasOfflineRecoveryReceipt(item),false);
});
test('failed server handler retains work and cannot verify recovery',async()=>{
  const {api}=setup();const item=await add(api);
  api.registerOfflineQueueHandler('test',async()=>{throw Error('server unavailable')});
  await api.drainOfflineQueue({userId:'A'});
  assert.equal((await api.getAccountRecoveryItems('A')).length,1);
  assert.equal(api.hasOfflineRecoveryReceipt(item),false);
});
test('newer edit survives completion of an older in-flight replay',async()=>{
  const {api,storage}=setup();const item=await add(api);
  let start,finish;const started=new Promise(r=>{start=r;});const release=new Promise(r=>{finish=r;});
  api.registerOfflineQueueHandler('test',async()=>{start();await release;return {serverAcknowledged:true};});
  const run=api.drainOfflineQueue({userId:'A'});await started;
  await storage.setItem('@buklod/offline-sync/v1',JSON.stringify([{...item,updatedAt:item.updatedAt+1,payload:{new:true}}]));
  finish();await run;
  assert.equal((await api.getAccountRecoveryItems('A'))[0].payload.new,true);
  assert.equal(api.hasOfflineRecoveryReceipt(item),false);
});
test('auth and sync verification reject legacy boolean-only evidence',()=>{
  const a=read('src/components/BuklodMainHealthAgent.tsx');
  assert.match(a,/before > 0 && after === 0 && original.every\(hasOfflineRecoveryReceipt\)/);
  assert.doesNotMatch(a,/after <= before/);
  assert.match(a,/supabase.auth.getUser\(\)/);
  assert.match(a,/getMyBuklodScopes\(\{fresh:true,expectedUserId:initialUserId\}\)/);
  const sql=read('docs/BSOC_CLOSED_LOOP_RECOVERY_R2.sql');
  assert.match(sql,/pg_advisory_xact_lock/);
  assert.match(sql,/SYNC_EVIDENCE_INSUFFICIENT/);
  assert.match(sql,/AUTH_EVIDENCE_INSUFFICIENT/);
});

test('device-scoped polling, expiry, idempotent receipt and no legacy bypass contracts',()=>{
  const sql=read('docs/BSOC_CLOSED_LOOP_RECOVERY_R2.sql');
  const h=read('src/lib/buklodMainHealth.ts');
  assert.match(sql,/c\.action_payload->>'target_device_ref_hash'=md5\(trim\(p_device_ref\)\)/);
  assert.match(sql,/not \(c\.action_payload \? 'target_device_ref_hash'\)/);
  assert.match(sql,/Recovery device mismatch/);
  assert.match(sql,/target_command\.expires_at<=now\(\)/);
  assert.match(sql,/'replayed',true/);
  assert.match(sql,/c\.status in \('PENDING','DELIVERED','EXPIRED'\)/);
  assert.match(h,/buklod_poll_recovery_commands_v2/);
  assert.match(h,/buklod_record_recovery_verification_v2/);
  assert.match(h,/p_device_ref: await getOrCreateDeviceRef\(\)/);
});
