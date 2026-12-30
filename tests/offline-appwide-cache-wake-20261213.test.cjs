const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=process.env.BUKLOD_TEST_ROOT||path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
test('cluster member read models persist under account and scope before network is required',()=>{
 const s=read('src/components/BuklodClusterHomeCommandCenterImpl.tsx');
 assert.ok(s.indexOf('await getOfflineCache<any>(diskKey')<s.indexOf("if(!online){if(latest()&&cached===undefined)"));
 assert.match(s,/diskKey='cluster-home-v3:'\+scope\.scope_id/);
 assert.match(s,/userId:user\.id,allowStale:true/);
 assert.match(s,/if\(persistable\)void setOfflineCache/);
 const policy=s.match(/const persistable=\[([^\]]+)\]/)[1];
 assert.doesNotMatch(policy,/members|attendance|polls|rsvps|resources/);
});
test('network state does not blank a current-account current-Word screen',()=>{
 const s=read('src/app/devotional/[id].tsx');
 assert.doesNotMatch(s,/setItem\(null\)/);
 assert.match(s,/item\.id !== id \|\| itemOwner !== accountId/);
 const b=read('src/components/BuklodFaithRouteBoundary.tsx');
 assert.match(b,/if \(!activeScope\)/);
 assert.match(b,/if \(!activeScope\.show_faith_content\)/);
});
test('new ready queue actions wake sync without retry feedback loops',()=>{
 const s=read('src/components/BuklodSyncCoordinator.tsx');
 assert.match(s,/return subscribeOfflineQueue/);
 assert.match(s,/item\.userId === user\.id && item\.attempts === 0/);
 assert.match(s,/previous\.get\(id\) !== version/);
 assert.match(s,/if \(added && !runningRef\.current\) scheduleSync/);
});