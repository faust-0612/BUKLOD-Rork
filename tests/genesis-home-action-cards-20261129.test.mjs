import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {scopeJoinRequestTarget} from '../src/lib/buklodScopeActionRoute.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('exact scope direct join routes, no unknown type or empty scope',()=>{
 assert.deepEqual(scopeJoinRequestTarget('o1','ORGANIZATION'),{path:'/organizations/join-requests?organization=o1',scopeId:'o1'});
 assert.equal(scopeJoinRequestTarget('s1','SUB_ORGANIZATION').path,'/organizations/join-requests?organization=s1');
 assert.equal(scopeJoinRequestTarget('c1','CLUSTER').path,'/clusters/join-requests?cluster=c1');
 assert.equal(scopeJoinRequestTarget('x&y','CLUSTER').path,'/clusters/join-requests?cluster=x%26y');
 assert.equal(scopeJoinRequestTarget('','CLUSTER'),null);
 assert.equal(scopeJoinRequestTarget('x','PUBLIC'),null);
});
test('both summary and shared action center use the exact direct target; gates stay intact',()=>{
 const h=read('src/components/BuklodScopeHomeDashboard.tsx'),a=read('src/components/BuklodScopeActionCenterSlot.tsx');
 assert.match(h,/scopeJoinRequestTarget\(scope.scope_id, scope.scope_type\)/);
 assert.match(h,/onPress=\{openJoinRequests\}/);
 assert.match(h,/onPress: joinTarget \? openJoinRequests/);
 assert.match(a,/onPress=\{item.onPress\}/);
 assert.match(a,/item.onPress \? \(/);
 assert.match(read('src/app/organizations/join-requests.tsx'),/<OrganizationManageGate key=\{scopeId\}/);
 assert.match(read('src/app/clusters/join-requests.tsx'),/<ClusterManageGate scopeId=\{scopeId\}/);
 assert.match(read('src/components/BuklodClusterHomeCommandCenterImpl.tsx'),/GENESIS_CLUSTER && isAdmin && user\?\.id \? <BuklodClusterJoinRequestAction/);
 assert.match(read('src/lib/buklodNotificationNavigation.ts'),/const target = scopeJoinRequestTarget\(id, type\)/);
});
test('shared home surfaces preserve legacy palette and translucent Genesis cards',()=>{
 const p=read('src/features/season2/genesis/genesisHomeSurface.ts');
 assert.match(p,/card: 'rgba\(16,30,60,0.82\)'/);
 assert.match(p,/isGenesisPreviewBuild\(\) \? GENESIS_HOME_SURFACE\[role\] : legacy/);
 for(const name of ['BuklodScopeHomeDashboard','BuklodScopeActionCenterSlot','BuklodOrgHomeBayanihanCard','BuklodOrgHomeClusterCard','BuklodScopeFaithMonitoringDoor','BuklodScopeBuklodLessonPanel','BuklodScopeFundCard','BuklodScopeAttendanceCard','BuklodReportDoorCard','BuklodScopeBPTop10','BuklodScopeProfilePhoto','BuklodNonFaithEncouragementDoor','BuklodHomeCheckinToday','BuklodHomeScopeBulletins','BuklodHomeFaithPanel']){
  assert.match(read('src/components/'+name+'.tsx'),/backgroundColor:\s*gc\([^,]+,\s*'card'\)/,name);
 }
});

test('all shared scope home cards use live provider-scoped appearance, preserving dark and legacy roles',()=>{
 const p=read('src/features/season2/genesis/genesisHomeSurface.ts');
 assert.match(p,/GENESIS_LIGHT_HOME_SURFACE/);
 assert.match(p,/card:'rgba\(255,254,250,0.86\)'/);
 assert.match(p,/resolveGenesisHomeColor\(legacy,role,genesis,light\)/);
 for(const name of ["BuklodScopeHomeDashboard","BuklodScopeActionCenterSlot","BuklodOrgHomeBayanihanCard","BuklodOrgHomeClusterCard","BuklodScopeFaithMonitoringDoor","BuklodScopeBuklodLessonPanel","BuklodScopeFundCard","BuklodScopeAttendanceCard","BuklodReportDoorCard","BuklodScopeBPTop10","BuklodScopeProfilePhoto","BuklodNonFaithEncouragementDoor","BuklodHomeCheckinToday","BuklodHomeScopeBulletins","BuklodHomeFaithPanel"]){
  const c=read('src/components/'+name+'.tsx');
  assert.match(c,/const gc=useGenesisHomeColor\(\)/,name);
  assert.doesNotMatch(c,/genesisHomeColor as gc/,name);
 }
});
