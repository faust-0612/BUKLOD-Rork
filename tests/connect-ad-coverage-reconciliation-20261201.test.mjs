import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = p => readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('Connect compact ad slots preserve global and legacy placement kill switches',()=>{
 const s=read('src/lib/buklodGlobalAdController.ts');
 for(const x of ['ads_placement_connect_inbox_banner','ads_placement_connect_personal_inline_4','ads_placement_connect_community_inline_4','ads_placement_connect_personal_first_view','ads_placement_connect_community_first_view']) assert.ok(s.includes(x));
 assert.match(s,/!hasInteractionLock\(\)/);
});
test('Connect coverage uses one fixed aggregate, never raw slot identifiers',()=>{
 const s=read('src/lib/buklodAdCoverageTelemetry.ts'), sql=read('scripts/sql/buklod-ad-coverage-v2-candidate.sql');
 assert.ok(s.includes("? 'connect_inbox_banner' : slotId"));
 assert.equal((sql.match(/'connect_inbox_banner'/g)||[]).length,2);
 assert.ok(sql.includes('STANDBY candidate only'));
});
