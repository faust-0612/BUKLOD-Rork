import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const read = p => readFileSync(new URL('../'+p,import.meta.url),'utf8');
function signals() {
  const inbox = read('src/lib/connectInboxSignal.ts').split('const MESSAGE_KINDS')[0]
    .replace(/export /g,'').replace(/new Map<string, number>/g,'new Map').replace(/new Set<\(profileId: string\) => void>/g,'new Set')
    .replace(/profileId: string/g,'profileId').replace(/listener: \(profileId\) => void,/g,'listener,').replace(/\): (number|void|\(\) => void) \{/g,') {');
  const readSync = read('src/lib/connectReadSync.ts').replace(/^import .*;$/m,'').replace(/^type Listener = .*;$/m,'')
    .replace(/export /g,'').replace(/new Set<Listener>/g,'new Set').replace(/listener: Listener/g,'listener')
    .replace(/profileId: string/g,'profileId').replace(/\): (void|\(\) => void) \{/g,') {');
  const i = runInNewContext(inbox+'\n({connectInboxRevision,subscribeConnectInboxChanged,notifyConnectInboxChanged})');
  const r = runInNewContext(readSync+'\n({subscribeConnectRead,notifyConnectRead})', {notifyConnectInboxChanged:i.notifyConnectInboxChanged});
  return {...i,...r};
}
test('confirmed read invalidates inbox even when it is unmounted; accounts isolated',()=>{
  const s=signals(); s.notifyConnectRead('a');
  assert.equal(s.connectInboxRevision('a'),1);
  assert.equal(s.connectInboxRevision('b'),0);
  s.notifyConnectRead(''); assert.equal(s.connectInboxRevision(''),0);
});
test('mounted inbox and global badge both receive read; unsubscribed listeners do not',()=>{
  const s=signals(), inbox=[], badge=[];
  const off=s.subscribeConnectInboxChanged(id=>inbox.push(id));
  const offBadge=s.subscribeConnectRead(id=>badge.push(id));
  s.notifyConnectRead('a'); assert.deepEqual(inbox,['a']); assert.deepEqual(badge,['a']);
  off();offBadge();s.notifyConnectRead('a');
  assert.deepEqual(inbox,['a']);assert.deepEqual(badge,['a']);assert.equal(s.connectInboxRevision('a'),2);
});
test('thread emits read only after confirmed RPC and inbox guards stale refresh',()=>{
  const thread=read('src/components/BuklodConnectThread.tsx');
  const start=thread.indexOf('const markVisibleRoomRead =');
  const end=thread.indexOf('const finishInitialAnchor =',start);
  const mark=thread.slice(start,end);
  assert.match(mark,/if \(result\.error\)[\s\S]*?return;[\s\S]*?notifyConnectRead\(profileId\)/);
  const inbox=read('src/app/(tabs)/messages.tsx');
  assert.match(inbox,/synced\.revision !== connectInboxRevision\(profileId\)/);
  assert.match(inbox,/subscribeConnectInboxChanged\(changedProfile => \{[\s\S]*?changedProfile !== profileId[\s\S]*?invalidateBuklodConnectUnreadCaches\('both'\)[\s\S]*?\+\+loadSequenceRef\.current/);
});
