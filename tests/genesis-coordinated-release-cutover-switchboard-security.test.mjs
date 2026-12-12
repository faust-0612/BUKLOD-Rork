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

test('actual dispatcher prerequisites and operator flag are included in exact receipt, not silently skipped',async()=>{
 const s=await read('genesis_coordinated_cutover_switchboard_candidate.sql');
 const dispatch=await read('mentoring_reward_dispatch_candidate.sql');
 const flags=[...dispatch.matchAll(/private\.(buklod_[a-z_]+_cutover_v1) where singleton and enabled/g)].map(m=>m[1]);
 assert.ok(flags.includes('buklod_mentoring_share_cutover_v1'));assert.ok(flags.includes('buklod_mentoring_extended_reward_cutover_v1'));
 for(const f of flags)assert.ok(s.includes("'"+f+"'"),f);
 assert.match(s,/'buklod_mentoring_finance_operator_cutover_v1'/);
 assert.match(s,/'MentoringFinance','MentoringExtendedReversal','AdMob','InstantNavigation','CommunityCoordinator','Rollback'/);
});

test('publisher and database require identical evidence identities',async()=>{
 const {backendChecks}=await import('../scripts/promote-protected-genesis-android.cjs');
 const sql=await read('genesis_coordinated_cutover_switchboard_candidate.sql');
 const match=sql.match(/foreach feature in array array\[([^\]]+)\] loop/);
 assert.ok(match);
 assert.deepEqual([...match[1].matchAll(/'([^']+)'/g)].map(m=>m[1]),backendChecks);
});

test('prepare installs the manifest identity guard before the receipt is recorded',async()=>{
 const sql=await composeGenesisCutover('prepare');
 const guard=sql.indexOf("lower(p_observed->>'genesisManifestId')=lower(prior_legacy)");
 assert.ok(guard>=0);
 assert.ok(guard<sql.lastIndexOf("SELECT private.buklod_genesis_switchboard_v1('prepare'"));
});
