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
 const notebook=read('src/app/profile/my-journey.tsx');
 assert.match(notebook,/select\('id',\{count:'exact',head:true\}\)\.eq\('user_id',userId\)/);
 assert.match(notebook,/token===generation.current/);
 assert.match(notebook,/<Journal key=\{user.id\}/);
 assert.ok(extended.includes("key={user.id+':'+props.scope.scope_id+':'+props.leadership}"));
 assert.match(extended,/isSameSignedInAccount\(userId\)/);
 assert.match(extended,/return \(\)=>\{current=false;\}/);
 assert.doesNotMatch(extended,/buklod_my_journey|select\([^\n]*\b(?:body|title|source_key)\b/);
});
test('Home reuses existing scoped tracker and private notebook without loading reports',()=>{
 const scope=read('src/app/scope/index.tsx');
 const home=read('src/components/home/BuklodHomeUtilityCards.tsx');
 assert.match(scope,/pathname:'\/scope\/action-tracker' as any,params:\{scopeId:workspaceScope.scope_id/);
 assert.match(scope,/section === 'home' && workspaceScope/);
 assert.match(scope,/router.push\('\/profile\/my-journey'/);
 assert.match(home,/router.push\('\/profile\/my-journey'/);
 assert.doesNotMatch(home,/fetchFaithPeriodReport|buklod_my_journey/);
 assert.doesNotMatch(extended,/scope\/action-tracker|profile\/my-journey/);
 assert.match(extended,/pathname:'\/scope\/faith-monitoring\/report',params:scopeRouteParams\(scopeId\)/);
 assert.match(extended,/if\(leadership\) void loadReport\(\)/);
 assert.match(extended,/Consolidated faith report and CSV/);
 assert.match(read('src/components/BuklodScopeBuklodLessonPanel.tsx'),/Lessons, mentoring sessions and exemptions/);
});
