const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=process.env.BUKLOD_TEST_ROOT||path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
test('membership notifications reconcile canonical account scope snapshot on native and web',()=>{
 const provider=read('src/providers/BuklodScopeProvider.tsx');
 const native=read('src/providers/NotificationProvider.tsx');
 const web=read('src/providers/NotificationProvider.web.tsx');
 assert.match(provider,/signalMembershipChange/);
 assert.match(provider,/getMyBuklodScopes\(true\)/);
 assert.match(provider,/snapshotEpoch\.current/);
 assert.match(native,/signalMembershipChange\(kind\)/);
 assert.match(web,/signalMembershipChange\(String/);
 assert.match(native,/signalMembershipChange\('foreground'\)/);
 assert.match(web,/signalMembershipChange\('foreground'\)/);
});
test('waiting screens retry automatically without global polling or optimistic authorization',()=>{
 const directory=read('src/app/clusters/index.tsx');
 const detail=read('src/app/clusters/[id].tsx');
 const queue=read('src/app/clusters/join-requests.tsx');
 assert.match(directory,/!online \|\| !hasPendingMembership/);
 assert.match(directory,/load\(query, false, true\)/);
 assert.match(detail,/if \(!waitingForApproval\) return/);
 for(const code of [directory,detail,queue]){assert.match(code,/AppState\.currentState !== 'active'/);assert.match(code,/clearInterval\(timer\)/);assert.match(code,/membershipRevision/);}
 assert.match(queue,/Unable to verify pending requests/);
});
