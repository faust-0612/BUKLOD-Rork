import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=(p)=>fs.readFileSync(p,'utf8');
const screen=read('src/app/scope/faith-monitoring/index.tsx');
const summary=read('src/components/BuklodScopeFaithMonitoringSummary.tsx');
const extended=read('src/components/BuklodFaithMonitoringExtended.tsx');
test('exact org/sub-org/cluster dashboard mounts monitoring without extra home requests',()=>{
 assert.match(screen,/scope_type === 'ORGANIZATION'.*scope_type === 'CLUSTER'/);
 assert.match(screen,/scope=\{scope\} showExtendedMonitoring/);
 assert.match(summary,/showExtendedMonitoring = false/);
 assert.match(summary,/showExtendedMonitoring \? <BuklodFaithMonitoringExtended scope=\{scope\} leadership=\{isAdmin\}/);
});
test('canonical verified SALIKSIK counts are explicit, not fabricated or mandatory',()=>{
 assert.match(extended,/fetchFaithPeriodReport\(scopeId,'week',todayInManila\(\)\)/);
 assert.match(extended,/accomplishmentTotal\(report.members,'saliksik_completed_count'\)/);
 assert.match(extended,/total===null\?null/);
 assert.match(extended,/data.scope_id===scopeId/);
 assert.match(read('src/components/BuklodFaithPeriodReport.tsx'),/SALIKSIK \{displayAccomplishment\(member.saliksik_completed_count\)\}/);
 assert.match(read('src/lib/buklodScopeFaithPeriodReport.ts'),/'SALIKSIK investigations': displayAccomplishment/);
});
test('notebook count is self-only and no confidential journal content enters reports',()=>{
 assert.match(extended,/select\('id',\{count:'exact',head:true\}\).eq\('user_id',userId\)/);
 assert.ok(extended.includes("key={user.id+':'+props.scope.scope_id+':'+props.leadership}"));
 assert.match(extended,/isSameSignedInAccount\(userId\)/);
 assert.match(extended,/return \(\)=>\{current=false;\}/);
 assert.doesNotMatch(extended,/select\([^\n]*\b(?:body|title|source_key)\b/);
});
test('existing follow-up and reports are reused, not duplicated',()=>{
 assert.match(extended,/pathname:'\/scope\/action-tracker',params:\{scopeId,sourceKind:'faith'\}/);
 assert.match(extended,/pathname:'\/scope\/faith-monitoring\/report',params:scopeRouteParams\(scopeId\)/);
 assert.match(extended,/router.push\('\/profile\/my-journey'/);
 assert.match(extended,/if\(leadership\) void loadReport\(\)/);
});
