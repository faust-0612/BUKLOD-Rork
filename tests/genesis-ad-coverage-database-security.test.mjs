import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('client and database use exact static inventory; no financial or SDK impression semantics',()=>{
 const client=read('src/lib/buklodAdCoverageTelemetry.ts'),sql=read('scripts/sql/buklod-ad-coverage-v2-candidate.sql');
 const placements=JSON.parse(client.match(/COVERAGE_PLACEMENTS = (\[[^\]]+\])/)[1]);
 const outcomes=JSON.parse(client.match(/COVERAGE_OUTCOMES = (\[[^\]]+\])/)[1]);
 for(const [field,values] of [['placement_id',placements],['outcome',outcomes]]){
  const m=sql.match(new RegExp(field+" in \\(([^)]+)\\)"));
  assert.deepEqual([...m[1].matchAll(/'([^']+)'/g)].map(x=>x[1]),values);
  assert.ok(values.every(x=>!x.includes('impression')));
 }
 assert.match(sql,/e - array\['event_key','placement_id','outcome','runtime_version'\]/);
 assert.match(sql,/interval '30 days'/);assert.match(sql,/interval '48 hours'/);assert.match(sql,/limit lim for update skip locked/);
 assert.doesNotMatch(sql,/cron\.schedule|buklod_points_ledger|record_buklod_ad_operational_events_v1/);
});
