import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('Academy QR budget migration is private, status-only and bounded',()=>{
 const sql=read('supabase/migrations/20261206011800_academy_public_qr_lookup_budget.sql');
 assert.match(sql,/enable row level security/);
 assert.match(sql,/revoke all on private\.buklod_academy_qr_budget_v1 from public, anon, authenticated, service_role/);
 assert.match(sql,/revoke all on function public\.buklod_academy_qr_status_lookup_v1\(uuid\) from public, anon, authenticated/);
 assert.match(sql,/grant execute on function public\.buklod_academy_qr_status_lookup_v1\(uuid\) to service_role/);
 assert.doesNotMatch(sql,/grant execute[^;]+to .*\b(?:anon|authenticated|public)\b/i);
 assert.match(sql,/budget\.checks < 120/);
 assert.match(sql,/jsonb_build_object\('status', a\.status, 'paper_status', a\.paper_status\)/);
});
test('separate isolated database QA executes grants and cumulative budget assertions',()=>{
 const sql=read('supabase/tests/academy_qr_lookup_budget_access.sql');
 const fixture=read('scripts/db-reconcile/run-academy-qr-database-budget-fixture.mjs');
 const workflow=read('.github/workflows/genesis-android-production-promotion.yml');
 assert.match(sql,/has_function_privilege\('authenticated'/);
 assert.match(sql,/has_table_privilege\('service_role'/);
 assert.match(fixture,/await db\.exec\(await readFile\(new URL\('\.\.\/\.\.\/supabase\/tests\/academy_qr_lookup_budget_access\.sql'/);
 assert.match(workflow,/node scripts\/db-reconcile\/run-academy-qr-database-budget-fixture\.mjs/);
});
