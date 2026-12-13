const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { stripTypeScriptTypes } = require('node:module');
const root = process.env.BUKLOD_TEST_ROOT || path.resolve(__dirname, '..');
function load(file, storage, names) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const code = stripTypeScriptTypes(source).replace(/^import[^\n]*\n/gm, '').replace(/^export\s+/gm, '');
  return new Function('AsyncStorage','SCALE_LIMITS','peekCommunityMediaUrl',code+'\nreturn {'+names+'};')(storage,{offlineSyncMaxRetries:8},()=>null);
}
function storage() {
  const map = new Map();
  return {map,fail:false,async getItem(k){if(this.fail)throw new Error('read failed');return map.get(k)??null;},async setItem(k,v){map.set(k,v);}};
}
test('both outboxes refuse writes after storage read failure or corrupt payload',async()=>{
  for(const legacy of [false,true]){
    const s=storage();
    const q=legacy?load('src/lib/buklodOfflineSync.ts',s,'enqueuePendingAction,listPendingActions'):load('src/lib/offlineSyncQueue.ts',s,'enqueueOfflineAction,getOfflineQueueSnapshot');
    const enqueue=legacy?()=>q.enqueuePendingAction({type:'org_upsert_record',scopeKey:'a',label:'record',payload:{x:1}}):()=>q.enqueueOfflineAction({kind:'submission',userId:'a',payload:{x:1}});
    await enqueue();
    const [key,original]=[...s.map.entries()][0];
    s.fail=true;await assert.rejects(enqueue);assert.equal(s.map.get(key),original);
    s.fail=false;s.map.set(key,'{"corrupt":true}');await assert.rejects(enqueue);assert.equal(s.map.get(key),'{"corrupt":true}');
    s.map.set(key,original);await enqueue();assert.equal(JSON.parse(s.map.get(key)).length,2);
  }
});
test('older failed replay cannot consume a newer saved edit retry',async()=>{
  const s=storage(),q=load('src/lib/offlineSyncQueue.ts',s,'enqueueOfflineAction,registerOfflineQueueHandler,drainOfflineQueue,getOfflineQueueSnapshot');
  const input={kind:'submission',userId:'a',dedupeKey:'lesson',payload:{v:1}};
  await q.enqueueOfflineAction(input);
  let started,release;const ready=new Promise(r=>started=r),gate=new Promise(r=>release=r);
  q.registerOfflineQueueHandler('submission',async()=>{started();await gate;throw new Error('old attempt failed');});
  const running=q.drainOfflineQueue({userId:'a'});await ready;
  await q.enqueueOfflineAction({...input,payload:{v:2}});release();await running;
  const [item]=(await q.getOfflineQueueSnapshot()).items;
  assert.equal(item.payload.v,2);assert.equal(item.attempts,0);assert.equal(item.lastError,null);
});
