import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {latestVisibleConnectReadReceipt,connectReadReceiptDedupeKey,validConnectReadReceipt} from '../src/lib/connectReadReceiptIdentity.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
test('only visible server UUIDs can become replayable read receipts',()=>{
 const ctx={userId:id(1),mode:'direct',containerId:id(2)};
 const rows=[{id:id(3)},{id:id(4)},{id:'local-'+id(5),delivery_state:'pending'}];
 const seen=new Set([id(3),'local-'+id(5)]);
 const receipt=latestVisibleConnectReadReceipt(ctx,rows,seen);
 assert.equal(receipt.messageId,id(3));assert.equal(validConnectReadReceipt(receipt),true);
 assert.equal(latestVisibleConnectReadReceipt(ctx,rows,new Set()),null);
 assert.notEqual(connectReadReceiptDedupeKey(receipt),connectReadReceiptDedupeKey({...receipt,messageId:id(4)}));
 assert.equal(validConnectReadReceipt({...receipt,userId:''}),false);
});
test('replay is durable, exact, and never emits an optimistic read or calls the old now cursor',()=>{
 const s=read('src/lib/connectReadReceipt.ts'),thread=read('src/components/BuklodConnectThread.tsx'),root=read('src/components/BuklodConnectStandaloneRoot.tsx');
 assert.match(s,/dedupeKey:connectReadReceiptDedupeKey\(receipt\)/);
 assert.match(s,/_expected_user:receipt.userId/);
 assert.match(s,/auth.data.session\?\.user.id!==activeUserId/);
 assert.match(s,/if\(result.data\?\.status==='confirmed'\)notifyConnectRead\(activeUserId\)/);
 assert.doesNotMatch(s,/buklod_connect_mark_(?:scope|direct)_read['"]/);
 assert.match(thread,/latestVisibleConnectReadReceipt\(\{userId:profileId,mode,containerId:effectiveContainerId\},messagesRef.current,viewableMessageIdsRef.current\)/);
 assert.match(thread,/if\(!onlineRef.current\)\{void persist\(\);return;\}/);
 assert.match(thread,/if\(result.data\?\.status!=='confirmed'\)return;[\s\S]*?notifyConnectRead\(profileId\)/);
 assert.match(root,/<ConnectReadReceiptRecovery standalone\s*\/>/);
});

test('confirmed receipt updates do not alter the five-row inbox ad cadence or the protected call surface',()=>{
 const inbox=read('src/app/(tabs)/messages.tsx'),cadence=read('src/lib/connectInboxAdCadence.ts');
 assert.match(cadence,/CONNECT_INBOX_AD_INTERVAL = 5/);
 assert.match(inbox,/BuklodAdMobBanner placement="messages" placementId=\{item.id\}/);
 assert.match(read('src/components/BuklodConnectThread.tsx'),/BuklodScopeCallLauncher/);
});

test('Standalone cached opening uses measured viewability and has foreground replay recovery',()=>{
 const th=read('src/components/BuklodConnectThread.tsx'),r=read('src/components/connect/ConnectReadReceiptRecovery.tsx');
 assert.match(th,/if \(!isBuklodConnectStandalone \|\| online \|\| !offlineHydrated\) return;\s*initialLoadSettledRef.current = true;\s*scheduleInitialAnchor\(true\)/);
 assert.match(r,/syncNow\(\{userId,maxItems:8\}\)/);
 assert.match(r,/AppState.addEventListener\('change'/);
});
