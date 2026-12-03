import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('cluster snapshot and scoped workspace preserve explicit scope and palette',()=>{
 const h=read('src/components/BuklodClusterHomeCommandCenterImpl.tsx');
 const s=read('src/app/scope/index.tsx');
 assert.match(h,/buklod_cluster_attendance_snapshot_v1'.*p_scope_id:scope.scope_id/);
 assert.match(h,/attendance\?\.members/);
 assert.match(s,/useBuklodTheme\(\)/);
 assert.match(s,/backgroundColor:activeTheme.cardSurface/);
 assert.match(s,/color:activeTheme.textPrimary/);
});
