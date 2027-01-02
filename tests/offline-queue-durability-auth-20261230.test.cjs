const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { stripTypeScriptTypes } = require('node:module');

const root = process.env.BUKLOD_TEST_ROOT || path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const genericKey = '@buklod/offline-sync/v1';
const featureKey = '@buklod/offline/pending/v1';

function load(file, store, names) {
  const code = stripTypeScriptTypes(read(file))
    .replace(/^import[^\n]*\n/gm, '').replace(/^export\s+/gm, '');
  return new Function('AsyncStorage', 'SCALE_LIMITS', 'peekCommunityMediaUrl',
    code + '\nreturn {' + names + '};'
  )(store, { offlineSyncMaxRetries: 5, offlineCommunityCachePosts: 50 }, () => null);
}
function storage() {
  const map = new Map();
  return {
    map, failRead: false,
    async getItem(k) {
      if (this.failRead) throw new Error('local read failed');
      return map.get(k) ?? null;
    },
    async setItem(k, v) { map.set(k, v); },
  };
}
const generic = s => load('src/lib/offlineSyncQueue.ts', s,
  'enqueueOfflineAction,removeOfflineQueueItem,registerOfflineQueueHandler,drainOfflineQueue,getOfflineQueueSnapshot,getAccountRecoveryItems,OfflineQueuePermanentError');
const feature = s => load('src/lib/buklodOfflineSync.ts', s,
  'enqueuePendingAction,listPendingActions,removePendingAction,registerPendingActionHandler,hasReplayablePendingActions,flushPendingActions,countUnsyncedPendingActions,PendingActionDeferredError,orgAdminRecordsCacheKey');
const item = (v = 1) => ({kind:'submission', userId:'alice', dedupeKey:'lesson', payload:{v}});
const org = (ownerUserId, payload = {_record_id:'existing-record'}) => ({
  type:'org_upsert_record', ownerUserId, scopeKey:'org:module', label:'draft', payload,
});
const deferred = () => {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
};

test('generic outbox refuses destructive enqueue/remove/replay after unreadable or malformed storage', async () => {
  const s = storage(), q = generic(s);
  const row = await q.enqueueOfflineAction(item());
  const original = s.map.get(genericKey);
  s.failRead = true;
  await assert.rejects(q.enqueueOfflineAction(item(2)), /read failed/);
  await assert.rejects(q.removeOfflineQueueItem(row.id), /read failed/);
  await assert.rejects(q.drainOfflineQueue({userId:'alice'}), /read failed/);
  assert.equal(s.map.get(genericKey), original);
  s.failRead = false;
  for (const malformed of ['{"corrupt":true}', '[null]', '[{"kind":"submission"}]']) {
    s.map.set(genericKey, malformed);
    await assert.rejects(q.enqueueOfflineAction(item(2)));
    assert.equal(s.map.get(genericKey), malformed);
  }
  s.map.set(genericKey, original);
  await q.enqueueOfflineAction(item(2));
  assert.equal((await q.getAccountRecoveryItems('alice'))[0].payload.v, 2);
  assert.deepEqual(await q.getAccountRecoveryItems('bob'), []);
});

test('same-millisecond edits retain new payload after either older success or older failure', async () => {
  const realNow = Date.now;
  Date.now = () => 123456;
  try {
    for (const rejectOld of [false, true]) {
      const s = storage(), q = generic(s);
      const first = await q.enqueueOfflineAction(item());
      const running = deferred(), release = deferred();
      q.registerOfflineQueueHandler('submission', async () => {
        running.resolve();
        await release.promise;
        if (rejectOld) throw new Error('old failed');
        return {serverAcknowledged:true};
      });
      const drain = q.drainOfflineQueue({userId:'alice', concurrency:1});
      await running.promise;
      const next = await q.enqueueOfflineAction(item(2));
      assert.ok(next.updatedAt > first.updatedAt);
      release.resolve();
      await drain;
      const [saved] = (await q.getOfflineQueueSnapshot()).items;
      assert.equal(saved.payload.v, 2);
      assert.equal(saved.attempts, 0);
      assert.equal(saved.lastError, null);
    }
  } finally { Date.now = realNow; }
});

test('editing a previously exhausted action restores its retry budget', async () => {
  const q=generic(storage());
  await q.enqueueOfflineAction({...item(),maxAttempts:1});
  q.registerOfflineQueueHandler('submission', async () => { throw new Error('transient'); });
  await q.drainOfflineQueue({userId:'alice'});
  assert.equal((await q.getOfflineQueueSnapshot()).items[0].attempts,1);
  await q.enqueueOfflineAction(item(2));
  q.registerOfflineQueueHandler('submission', async row => { assert.equal(row.payload.v,2); });
  assert.equal((await q.drainOfflineQueue({userId:'alice'})).pendingCount,0);
});

test('bounded replay skips snapshot actions edited or removed before dispatch', async () => {
  const q=generic(storage());
  await q.enqueueOfflineAction({...item(),dedupeKey:'first'});
  const edited = await q.enqueueOfflineAction({...item(),dedupeKey:'second'});
  const removed = await q.enqueueOfflineAction({...item(),dedupeKey:'third'});
  const started = deferred(), release = deferred();
  const calls = [];
  q.registerOfflineQueueHandler('submission', async row => {
    calls.push([row.dedupeKey,row.payload.v]);
    if (row.dedupeKey==='first') {started.resolve(); await release.promise;}
  });
  const running=q.drainOfflineQueue({userId:'alice',concurrency:1});
  await started.promise;
  await q.enqueueOfflineAction({...item(99),dedupeKey:'second'});
  await q.removeOfflineQueueItem(removed.id);
  release.resolve();
  await running;
  assert.deepEqual(calls,[['first',1]]);
  const [row]=(await q.getOfflineQueueSnapshot()).items;
  assert.equal(row.id,edited.id);
  assert.equal(row.payload.v,99);
  await q.drainOfflineQueue({userId:'alice',concurrency:1});
  assert.deepEqual(calls,[['first',1],['second',99]]);
});

test('legacy pending store also fails closed on storage failures or malformed rows', async () => {
  const s=storage(), q=feature(s);
  const row=await q.enqueuePendingAction(org('alice'));
  const original=s.map.get(featureKey);
  s.failRead=true;
  await assert.rejects(q.enqueuePendingAction(org('alice')), /read failed/);
  await assert.rejects(q.removePendingAction(row.id,'alice'), /read failed/);
  assert.equal(s.map.get(featureKey),original);
  s.failRead=false;
  for(const malformed of ['{"x":1}','[null]']){
    s.map.set(featureKey,malformed);
    await assert.rejects(q.enqueuePendingAction(org('alice')));
    assert.equal(s.map.get(featureKey),malformed);
  }
  s.map.set(featureKey,original);
  assert.equal((await q.listPendingActions('alice')).length,1);
});

test('original-account feature eligibility, listing and removal quarantine ownerless records', async () => {
  const s=storage(), q=feature(s);
  const a=await q.enqueuePendingAction(org('alice'));
  const b=await q.enqueuePendingAction(org('bob'));
  await assert.rejects(q.enqueuePendingAction(org('')));
  const rows=JSON.parse(s.map.get(featureKey));
  const {ownerUserId,...legacy}=a;
  rows.push({...legacy,id:'legacy'});
  s.map.set(featureKey,JSON.stringify(rows));
  await q.removePendingAction(a.id,'bob');
  assert.deepEqual((await q.listPendingActions('alice')).map(x=>x.id),[a.id]);
  assert.deepEqual((await q.listPendingActions('bob')).map(x=>x.id),[b.id]);
  assert.deepEqual(await q.listPendingActions(null),[]);
  const sent=[];
  q.registerPendingActionHandler('org_upsert_record',async x=>sent.push(x.id));
  await q.flushPendingActions({ownerUserId:'bob',maxItems:1});
  assert.deepEqual(sent,[b.id]);
  await q.flushPendingActions({ownerUserId:'alice',maxItems:1});
  assert.deepEqual(sent,[b.id,a.id]);
  assert.deepEqual(JSON.parse(s.map.get(featureKey)).map(x=>x.id),['legacy']);
  assert.equal(await q.hasReplayablePendingActions('alice'),false);
  assert.notEqual(q.orgAdminRecordsCacheKey('scope','module','alice'),q.orgAdminRecordsCacheKey('scope','module','bob'));
});

test('unknown and exhausted feature queue items do not starve eligible current-owner work', async () => {
  const s=storage(),q=feature(s);
  for(let i=0;i<12;i++) await q.enqueuePendingAction({...org('alice'),type:'community_post_draft'});
  const exhausted=await q.enqueuePendingAction(org('alice'));
  const rows=JSON.parse(s.map.get(featureKey));
  const terminal=rows.find(x=>x.id===exhausted.id);
  terminal.retryCount=5;
  terminal.status='failed_to_sync';
  s.map.set(featureKey,JSON.stringify(rows));
  const target=await q.enqueuePendingAction(org('alice'));
  const sent=[];
  q.registerPendingActionHandler('org_upsert_record',async x=>sent.push(x.id));
  assert.deepEqual(await q.flushPendingActions({ownerUserId:'alice',maxItems:1}),{processed:1,failed:1});
  assert.deepEqual(sent,[target.id]);
  assert.equal((await q.listPendingActions('alice')).length,13);
});

test('ambiguous non-idempotent create and interrupted sends stay pending but cannot auto-repeat; account deferral preserves retries', async () => {
  const s=storage(), q=feature(s);
  await q.enqueuePendingAction(org('alice',{_record_id:null}));
  let sent=0;
  q.registerPendingActionHandler('org_upsert_record',async()=>{sent++;throw new Error('response lost');});
  await q.flushPendingActions({ownerUserId:'alice'});
  await q.flushPendingActions({ownerUserId:'alice'});
  assert.equal(sent,1);
  const [failed]=await q.listPendingActions('alice');
  assert.equal(failed.status,'failed_to_sync');
  assert.equal(await q.countUnsyncedPendingActions('alice'),1);
  await q.enqueuePendingAction({...org('alice'),status:'syncing'});
  assert.equal(await q.countUnsyncedPendingActions('alice'),2);
  await q.enqueuePendingAction(org('alice'));
  q.registerPendingActionHandler('org_upsert_record',async()=>{throw new q.PendingActionDeferredError();});
  await q.flushPendingActions({ownerUserId:'alice'});
  const queued=(await q.listPendingActions('alice')).find(x=>x.status==='waiting_to_sync');
  assert.equal(queued.retryCount,0);
  assert.equal(await q.countUnsyncedPendingActions('alice'),3);
});

test('organization route and provider wire account isolation to live replay and cache',()=>{
  const provider=read('src/providers/BuklodOfflineSyncProvider.tsx');
  const route=read('src/app/organizations/admin-module.tsx');
  assert.match(provider,/await supabase\.auth\.getUser\(\)/);
  assert.match(provider,/data\.user\?\.id === action\.ownerUserId/);
  assert.equal((provider.match(/await requireOriginalAccount\(action\)/g)||[]).length,2);
  assert.match(provider,/snapshot\.ownerUserId === ownerUserId/);
  assert.match(provider,/activeOwner\.current !== ownerUserId/);
  assert.match(provider,/flushPendingActions\(\{ ownerUserId,/);
  assert.match(route,/key=\{JSON\.stringify\(\[user\.id, scope, params\.module\]\)\}/);
  assert.match(route,/ownerUserId: accountId/);
  assert.match(route,/orgAdminRecordsCacheKey\(\s*scopeId,\s*moduleKey,\s*accountId/);
});
