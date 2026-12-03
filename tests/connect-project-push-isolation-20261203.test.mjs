import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('standalone push dispatch filters only its own project and separates all Expo experiences',()=>{
 const push=read('supabase/functions/push/index.ts');
 const start=push.indexOf('const CONNECT_EXPO_PROJECT =');
 const end=push.indexOf('function asObject',start);
 const source=push.slice(start,end).replace(/kind: string, project: string \| null \| undefined\): boolean/,'kind, project)').replace(/projectIds: \(string \| null \| undefined\)\[\], tokenIndexes: number\[\]\): number\[\]\[\]/,'projectIds, tokenIndexes)').replace(/new Map<string, number\[\]>\(\)/,'new Map()');
 const ctx=runInNewContext(source+';({shouldDeliverProject,groupMessageIndexes,CONNECT_EXPO_PROJECT,CONNECT_TRANSPORT_KINDS})');
 for(const kind of ['direct_message','connect_message','ptt_incoming','ptt_priority','ptt_sos','community_emergency','cluster_invite','call_missed'])assert.equal(ctx.shouldDeliverProject(kind,ctx.CONNECT_EXPO_PROJECT),true);
 for(const kind of ['faith_reminder','daily_reading','reward_claim','wall_post']){assert.equal(ctx.shouldDeliverProject(kind,ctx.CONNECT_EXPO_PROJECT),false);assert.equal(ctx.shouldDeliverProject(kind,'main-project'),true);assert.equal(ctx.shouldDeliverProject(kind,null),true)}
 assert.equal(JSON.stringify(ctx.groupMessageIndexes(['main','connect',null,null],[0,1,1,2,3])),JSON.stringify([[0],[1,2],[3],[4]]));
 assert.match(push,/batch\.map\(index=>messages\[index\]\)/);
 assert.match(push,/tickets\[index\]=rows\[j\]/);
 assert.match(push,/PARTIAL_EXPO_DELIVERY/);
 assert.match(read('src/lib/pushNotifications.ts'),/p_project_id: projectId/);
 assert.match(read('src/app/\(tabs\)/messages.tsx'),/await readConnectSafety\(userId\)/);
});
