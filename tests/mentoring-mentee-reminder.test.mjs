import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const sql=read('scripts/db-reconcile/mentoring_mentee_reminder_candidate.sql'),progress=read('scripts/db-reconcile/mentoring_mentee_progress_candidate.sql'),route=read('src/lib/buklodScopeRoute.ts');
test('reminder dispatcher is disabled by default, bounded, service only, and opt-in',()=>{
 for(const x of ["values(true,false)","pg_try_advisory_xact_lock","pref.show_faith_content is true","ra.role_key in ('ADMIN','CLUSTER_ADMIN')","public.buklod_user_is_active_scope_member","least(coalesce(p_limit,25),50)","to service_role","from public,anon,authenticated","r.last_sent<=today-7","severity>coalesce(r.last_severity,0)"]) assert.ok(sql.includes(x),x);
 assert.match(sql,/buklod_queue_notification_once_v1\(r.mentor_id/);
 assert.match(sql,/jsonb_build_object\('scope_id',r.scope_id\)/);
 assert.doesNotMatch(sql,/^\s*select cron.schedule/m);
});
test('private helper is inaccessible; public dashboard binds current user; exact scope notification returns home',()=>{
 assert.match(progress,/buklod_cluster_mentee_progress_for_actor_v1\(p_scope_id,auth.uid\(\)\)/);
 assert.match(progress,/revoke all on function private\.buklod_cluster_mentee_progress_for_actor_v1\(uuid,uuid\) from public,anon,authenticated,service_role/);
 assert.match(route,/kind === 'formation_mentee_follow_up'[\s\S]*?buildScopedWorkspacePath\('home', scopeId\)/);
});

test('scheduler registration is explicit and cannot turn on the cutover flag',()=>{
 const schedule=read('scripts/db-reconcile/mentoring_mentee_reminder_schedule_candidate.sql');
 assert.match(schedule,/perform cron.schedule\('buklod-mentee-reminders-v1','\*\/15 0-11 \* \* \*'/);
 assert.match(schedule,/where singleton and not enabled/);
 assert.doesNotMatch(schedule,/^\s*update private\./im);
 assert.match(progress,/pref.show_faith_content is true/);
});
