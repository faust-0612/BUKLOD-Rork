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

function receiptApi(storage){
  const code=stripTypeScriptTypes(read('src/lib/bsocRecoveryReceiptQueue.ts')).replace(/^import[^\n]*\n/gm,'').replace(/^export\s+/gm,'');
  return new Function('AsyncStorage',code+'\nreturn {persistRecoveryReceipt,flushRecoveryReceipts,claimRecoveryExecution};')(storage);
}
test('persisted verification retries after restart without re-execution or cross-account delivery',async()=>{
  const map=new Map();const storage={getItem:async k=>map.get(k)??null,setItem:async(k,v)=>{map.set(k,v);}};
  const account='00000000-0000-4000-8000-000000000002',other='00000000-0000-4000-8000-000000000003',id='10000000-0000-4000-8000-000000000001';
  const input={recoveryRunId:id,verificationType:'SYNC_ACK',success:true,evidenceCode:'SYNC_HANDLER_RECEIPTS_V2',safeMetrics:{server_ack:true,private_text:'no',pending_work_count:1,remaining_pending_count:0}};
  const api=receiptApi(storage);
  await api.persistRecoveryReceipt(account,Date.now()+60000,input);
  await api.flushRecoveryReceipts(account,async()=>true,async()=>{throw Error('network');});
  const restarted=receiptApi(storage);let sent=0;
  await restarted.flushRecoveryReceipts(other,async()=>true,async()=>{sent++;});
  await restarted.flushRecoveryReceipts(account,async()=>false,async()=>{sent++;});
  assert.equal(sent,0);
  await restarted.flushRecoveryReceipts(account,async()=>true,async(receipt)=>{
    sent++;assert.equal(receipt.safeMetrics.private_text,undefined);
    return {recovery_run_id:id,state:'AUTO_HEALED'};
  });
  await restarted.flushRecoveryReceipts(account,async()=>true,async()=>{sent++;});
  assert.equal(sent,1);
});
test('receipt queue rejects expired evidence and keeps first terminal proposal',async()=>{
  const map=new Map();const storage={getItem:async k=>map.get(k)??null,setItem:async(k,v)=>{map.set(k,v);}};
  const api=receiptApi(storage),account='00000000-0000-4000-8000-000000000002',id='10000000-0000-4000-8000-000000000001';
  const input={recoveryRunId:id,verificationType:'SYNC_ACK',success:false,evidenceCode:'SYNC_RECOVERY_FAILED'};
  await api.persistRecoveryReceipt(account,Date.now()-1000,input);
  await api.persistRecoveryReceipt(account,Date.now()+60000,input);
  await api.persistRecoveryReceipt(account,Date.now()+60000,{...input,success:true});
  await api.flushRecoveryReceipts(account,async()=>true,async(row)=>{assert.equal(row.success,false);return {recovery_run_id:id,state:'RECOVERY_FAILED'};});
});

test('positive same-device follow-up required for automatic support closure',()=>{
 const sql=read('docs/BSOC_CLOSED_LOOP_RECOVERY_R2.sql');
 assert.match(sql,/r.finished_at>now\(\)-interval '24 hours'/);
 assert.match(sql,/HUMAN_REVIEW_REQUIRED/);
 assert.match(sql,/INITIAL_PROOF_MISSING/);
 assert.match(sql,/RECURRENCE_OR_UNHEALTHY/);
 assert.match(sql,/SAME_DEVICE_POST_RECOVERY_PROBE/);
});


test('execution fence is durable, account scoped, atomic, and rejects invalid or expired commands',async()=>{
  const map=new Map();const storage={getItem:async k=>map.get(k)??null,setItem:async(k,v)=>{map.set(k,v);}};
  const account='00000000-0000-4000-8000-000000000002',other='00000000-0000-4000-8000-000000000003',id='10000000-0000-4000-8000-000000000001';
  const api=receiptApi(storage),expires=Date.now()+60000;
  assert.deepEqual(await Promise.all([api.claimRecoveryExecution(account,id,expires),api.claimRecoveryExecution(account,id,expires)]),[true,false]);
  const restarted=receiptApi(storage);
  assert.equal(await restarted.claimRecoveryExecution(account,id,expires),false);
  assert.equal(await restarted.claimRecoveryExecution(other,id,expires),true);
  assert.equal(await restarted.claimRecoveryExecution(account,'bad',expires),false);
  assert.equal(await restarted.claimRecoveryExecution(account,id,NaN),false);
  assert.equal(await restarted.claimRecoveryExecution(account,id,Date.now()-1),false);
});
test('an earlier persisted receipt fences execution and storage failure rejects the claim',async()=>{
  const map=new Map();const storage={getItem:async k=>map.get(k)??null,setItem:async(k,v)=>{map.set(k,v);}};
  const account='00000000-0000-4000-8000-000000000002',id='10000000-0000-4000-8000-000000000001',expires=Date.now()+60000;
  const api=receiptApi(storage);
  await api.persistRecoveryReceipt(account,expires,{recoveryRunId:id,verificationType:'SYNC_ACK',success:true,evidenceCode:'SYNC_HANDLER_RECEIPTS_V2'});
  assert.equal(await api.claimRecoveryExecution(account,id,expires),false);
  const unavailable=receiptApi({getItem:async()=>null,setItem:async()=>{throw Error('disk failure');}});
  await assert.rejects(unavailable.claimRecoveryExecution(account,id,expires),/disk failure/);
  const a=read('src/components/BuklodMainHealthAgent.tsx');
  assert.ok(a.indexOf('await claimRecoveryExecution(pollingUserId,runId,expiresAt)')<a.indexOf('await executeCommand(command)'));
});
