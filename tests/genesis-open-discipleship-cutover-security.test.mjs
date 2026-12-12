import test from 'node:test';
import assert from 'node:assert/strict';
import {composeOpenDiscipleshipCutover} from '../scripts/db-reconcile/compose-genesis-open-discipleship-cutover.mjs';
import {readFileSync} from 'node:fs';
test('coordinated Open Discipleship ACL follows protected switchboard in one transaction',async()=>{
 for(const phase of ['prepare','enable','rollback']){
  const sql=await composeOpenDiscipleshipCutover(phase);
  assert.equal((sql.match(/^BEGIN;$/gim)||[]).length,1);
  assert.equal((sql.match(/^COMMIT;$/gim)||[]).length,1);
  assert.ok(sql.indexOf("SELECT private.buklod_genesis_switchboard_v1('"+phase+"'")<sql.indexOf('DO $cutover$'));
  assert.match(sql,/stored_evidence IS DISTINCT FROM receipt/);
  assert.match(sql,/phase='enable'/);
  assert.match(sql,/phase='rollback'/);
 }
 await assert.rejects(composeOpenDiscipleshipCutover('publish'),/Unknown/);
});
test('ACL candidate changes no identities, catalog rows, finance, or RLS',()=>{
 const sql=readFileSync(new URL('../scripts/db-reconcile/genesis_open_discipleship_cutover_candidate.sql',import.meta.url),'utf8');
 assert.doesNotMatch(sql,/\b(?:insert into|update|delete from|truncate table|drop table|disable row level security)\s+public\./i);
 assert.match(sql,/has_table_privilege\('anon'/);
 assert.match(sql,/has_function_privilege\('service_role'/);
 assert.match(sql,/GRANT SELECT,INSERT ON public\.buklod_open_discipleship_resources TO authenticated/);
});
