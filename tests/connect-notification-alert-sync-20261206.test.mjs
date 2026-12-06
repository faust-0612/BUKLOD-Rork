import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('native and web subscribe to confirmed account read; native count never increments on duplicated push',()=>{
 const native=read('src/providers/NotificationProvider.tsx'),web=read('src/providers/NotificationProvider.web.tsx');
 for(const s of [native,web]){assert.match(s,/subscribeConnectRead\(id=>\{/);assert.match(s,/id!==user\.id/);assert.match(s,/clearTimeout\(timer\)/);}
 assert.match(native,/sequence!==countSequence\.current\|\|accountKeyRef\.current!==accountKey/);
 assert.doesNotMatch(native,/const next=current\+1/);
 assert.match(read('src/app/notifications/index.tsx'),/resolved==='DUPLICATE'/);
});
test('notification loads cannot restore an obsolete account or read snapshot',()=>{
 const s=read('src/app/notifications/index.tsx');
 assert.match(s,/sequence===loadSequence\.current&&listKeyRef\.current===listKey/);
 assert.match(s,/data=\{itemsKey===listKey\?items:\[\]\}/);
 assert.match(s,/if\(!error&&listKeyRef\.current===listKey\)\{\s*\+\+loadSequence\.current/);
 assert.match(read('src/providers/NotificationProvider.tsx'),/if\(timer\)return;\s*timer=setTimeout/);
});
test('standalone keeps kind allowlist and independent release boundary',()=>{
 const native=read('src/providers/NotificationProvider.tsx');
 assert.equal((native.match(/query=query.in\('kind',\[\.\.\.CONNECT_ALERT_KINDS\]\)/g)||[]).length,2);
 assert.match(native,/isBuklodConnectStandalone && !isConnectStandaloneAlertKind\(kind\)/);
 assert.match(read('src/app/notifications/index.tsx'),/if\(isBuklodConnectStandalone\)query=query.in\('kind',\[\.\.\.CONNECT_ALERT_KINDS\]\)/);
});
