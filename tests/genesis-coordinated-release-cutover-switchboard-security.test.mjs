import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {composeGenesisCutover,unwrapReviewedTransaction} from '../scripts/db-reconcile/compose-genesis-coordinated-cutover.mjs';
const read=name=>readFile(new URL('../scripts/db-reconcile/'+name,import.meta.url),'utf8');
test('approved runtime states stay in one transaction, using psql literal variables',async()=>{
 const fixtures={
  'genesis_coordinated_cutover_switchboard_candidate.sql':'-- switchboard definition',
  'genesis_mission_journal_member_grant_candidate.sql':'-- journal definition',
  'genesis_wall_v8_promotion_candidate.sql':'begin;\n-- wall standby\ncommit;',
  'saliksik_r4_canonical_cutover_candidate.sql':'-- canonical\nbegin;\n-- saliksik transition\ncommit;'
 };
 for(const mode of ['prepare','enable','rollback']){
  const body=await composeGenesisCutover(mode,async path=>fixtures[path]);
  assert.equal((body.match(/^begin;$/gim)||[]).length,1);
  assert.equal((body.match(/^commit;$/gim)||[]).length,1);
  assert.match(body,/:\'genesis_receipt\'::jsonb/);
  assert.equal(body.includes(":'genesis_observed'"),mode!=='prepare');
  assert.equal(body.includes('-- wall standby'),mode==='prepare');
  assert.equal(body.includes('-- saliksik transition'),mode!=='enable');
 }
 await assert.rejects(composeGenesisCutover('publish'),/Unknown/);
 assert.throws(()=>unwrapReviewedTransaction('begin;\ncommit;\nbegin;\ncommit;'),/wrapper/);
});
test('private switchboard keeps ABAKA pg_net off, requires actual evidence and does not mutate reward ledger',async()=>{
 const s=await read('genesis_coordinated_cutover_switchboard_candidate.sql');
 assert.match(s,/buklod-abaka-draft-worker-v1[^\n]+,false\)/);
 assert.match(s,/security invoker set search_path=pg_catalog/);
 assert.match(s,/clientBaselineRestored/);
 assert.match(s,/genesisManifestId/);
 assert.match(s,/revoke all on function private\.buklod_genesis_switchboard_v1\(text,jsonb,jsonb\) from public, anon, authenticated, service_role/);
 assert.doesNotMatch(s,/\bnet\.http_post\(|\b(?:update|insert into|delete from)\s+public\.[a-z_]*(?:ledger|balance|payout)/i);
});
