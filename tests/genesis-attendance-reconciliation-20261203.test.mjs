import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8');
test('reconciliation is read-only, scoped, deduplicated and includes only approved home check-ins',()=>{
 const sql=read('supabase/migrations/20261203081700_genesis_attendance_reconcile.sql');
 assert.match(sql,/c\.status='approved'/);
 assert.match(sql,/partition by logical_key order by priority/);
 assert.match(sql,/can_manage_buklod_attendance_event\(p_event_id/);
 assert.match(sql,/buklod_cluster_home_can_access\(p_scope_id\)/);
 assert.match(sql,/membership_status='ACTIVE' and m\.left_at is null/);
 assert.doesNotMatch(sql,/\b(insert into|update public\.|delete from)\b/i);
});
test('all three report overloads use the same canonical event source',()=>{
 const sql=read('supabase/migrations/20261203081800_genesis_attendance_analytics_reconcile.sql');
 assert.equal((sql.match(/cross join lateral private\.buklod_reconciled_attendance_rows_v1\(e\.id\)/g)||[]).length,3);
 assert.match(sql,/home_checkin/);
 assert.match(sql,/Asia\/Manila/);
});
test('cluster and event reports use verified snapshots and active palette',()=>{
 const cluster=read('src/components/BuklodClusterHomeCommandCenterImpl.tsx');
 const attendance=read('src/app/scope/attendance/index.tsx');
 const scope=read('src/app/scope/index.tsx');
 assert.match(cluster,/buklod_cluster_attendance_snapshot_v1/);
 assert.match(cluster,/attendance\?\.checked_in/);
 assert.match(attendance,/reportSequence\.current/);
 assert.match(attendance,/methodCount\('home_checkin'\)/);
 assert.match(scope,/color:activeTheme\.textPrimary\}\}>Utos sa BUKLOD/);
});
