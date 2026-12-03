import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('Connect alerts use a strict kind allowlist, including count and bulk mark-read',()=>{
 const policy=read('src/lib/buklodConnectStandalone.ts');
 const kinds=policy.slice(policy.indexOf('export const CONNECT_ALERT_KINDS'),policy.indexOf('export function isConnectStandaloneAlertKind'));
 for(const kind of ['direct_message','connect_message','ptt_sos','cluster_invite'])assert.ok(kinds.includes("'"+kind+"'"));
 for(const kind of ['formation_approved','devotional_reminder','points_earned','community_post'])assert.ok(!kinds.includes("'"+kind+"'"));
 assert.match(read('src/app/notifications/index.tsx'),/if\(isBuklodConnectStandalone\)query=query.in\('kind',\[\.\.\.CONNECT_ALERT_KINDS\]\)/);
 assert.equal((read('src/providers/NotificationProvider.tsx').match(/query=query.in\('kind',\[\.\.\.CONNECT_ALERT_KINDS\]\)/g)||[]).length,2);
});
test('Cluster is third navigation destination, alerts is in header, Main directory unchanged',()=>{
 const home=read('src/components/BuklodConnectStandaloneHome.tsx');
 assert.match(home,/Connect alerts, \$\{unreadCount\} unread/);
 assert.match(home,/Open Cluster features/);
 assert.doesNotMatch(home,/styles.navAction[^\n]*Open notifications/);
 assert.match(read('src/app/clusters/index.tsx'),/isBuklodConnectStandalone.*\/clusters\/\[id\]/);
 assert.match(read('src/app/clusters/\[id\].tsx'),/isBuklodConnectStandalone.*\/connect\/community\/\[scopeId\]/);
});
