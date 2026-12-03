import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const sql=readFileSync('supabase/migrations/20261129133000_buklod_qmp_concurrency_farming_monitor.sql','utf8');
const ui=readFileSync('src/app/admin/points-r2-monitor.tsx','utf8');
test('QMP recipient lock precedes cap lookup and stable pair lock prevents reversed order',()=>{
 assert.match(sql,/select distinct x from unnest\(array\[p_first,p_second\]\).*order by x/);
 assert.match(sql,/pg_advisory_xact_lock/);
 assert.match(sql,/perform private\.buklod_qmp_lock_recipients_v1\(p_user_id\);/);
 assert.match(sql,/perform private\.buklod_qmp_lock_recipients_v1\(new\.user_id,v_creator\);/);
 assert.match(sql,/on conflict\(source_event_key\) do nothing returning id into v_id/);
 assert.match(sql,/where source_event_key=left\(p_source_event_key,220\) and user_id=p_user_id/);
 assert.equal((sql.match(/source drift/g)||[]).length,5);
});
test('admin monitor is read-only, bounded, private aggregate only',()=>{
 assert.match(sql,/auth\.uid\(\).*is null or not public\.is_system_admin\(\)/);
 assert.match(sql,/revoke all on function public\.admin_get_buklod_point_farming_monitor_v1\(\) from public,anon,authenticated,service_role/);
 assert.match(sql,/grant execute on function public\.admin_get_buklod_point_farming_monitor_v1\(\) to authenticated/);
 assert.match(sql,/interval '7 days'/);
 assert.match(sql,/Asia\/Manila/);
 assert.match(sql,/qualification_reason='self_interaction'/);
 assert.doesNotMatch(sql,/jsonb_build_object\('user_id'/);
 assert.doesNotMatch(sql,/\b(update|delete from|truncate)\s+public\.buklod_points_ledger/i);
});
test('admin UI does not treat missing telemetry as zero risk and preserves existing monitor',()=>{
 assert.match(ui,/admin_get_buklod_point_farming_monitor_v1/);
 assert.match(ui,/Do not interpret this as zero risk/);
 assert.match(ui,/farmingRequest\.current/);
 assert.match(ui,/admin_get_buklod_r2_rewards_monitor_v1/);
 assert.match(ui,/admin_get_buklod_r2_mentor_evidence_v1/);
 assert.match(ui,/not proof of fraud/);
});
test('replayed event cannot advance QMP missions or active-day progress',()=>{
 assert.match(sql,/if v_existing is not null then return null; end if/);
 assert.match(sql,/if v_id is null then return null; end if/);
 assert.match(sql,/where e.source_event_key='comment:'\|\|new.id::text\) then return new/);
 assert.match(sql,/where e.source_event_key='post:'\|\|new.id::text\) then return new/);
});
