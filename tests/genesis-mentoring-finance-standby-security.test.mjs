import test from 'node:test';import assert from 'node:assert/strict';import {composeMentoringFinanceStandby,baseline,candidates,preflight,postflight} from '../scripts/db-reconcile/compose-genesis-mentoring-finance-standby.mjs';
test('exact catalog guard and reviewed dependency order before any installation',async()=>{
 const s=await composeMentoringFinanceStandby();
 assert.equal(baseline.length,5);assert.equal(candidates.length,3);
 assert.equal(s.match(/^BEGIN;$/gmi).length,1);assert.equal(s.match(/^COMMIT;$/gmi).length,1);
 assert.ok(s.indexOf('Mentoring finance catalog drift')<s.indexOf('create function private.buklod_mentoring_faithful_case_link_v1'));
 assert.ok(s.indexOf('create function private.buklod_mentoring_faithful_case_link_v1')<s.indexOf('create table private.buklod_mentoring_share_reversal_receipts_v1'));
 assert.ok(s.indexOf('create table private.buklod_mentoring_share_reversal_receipts_v1')<s.indexOf('create table private.buklod_mentoring_share_scan_state_v1'));
 assert.ok(s.indexOf('Finance function ACL mismatch')>s.indexOf('create table private.buklod_mentoring_share_scan_state_v1'));
 for(const [sig,hash] of baseline){assert.ok(preflight().includes(sig));assert.match(hash,/^[0-9a-f]{32}$/);}
 assert.match(preflight(),/md5\(pg_get_functiondef/);assert.match(preflight(),/for update/);assert.match(postflight(),/relrowsecurity/);
 assert.match(postflight(),/enabled=false/);assert.match(postflight(),/active=false/);
 assert.doesNotMatch(s,/^\s*update private\.buklod_mentoring_.*_cutover_v1\s+set enabled\s*=/mi);
});
test('malformed reviewed candidate fails closed',async()=>{await assert.rejects(composeMentoringFinanceStandby(async()=> 'select 1;'),/wrapper changed/);});

test('full standby rehearsal is linked to existing isolated finance fixtures',async()=>{
 const {readFile}=await import('node:fs/promises');
 const s=await readFile(new URL('../scripts/db-reconcile/run-genesis-mentoring-finance-standby-fixture.mjs',import.meta.url),'utf8');
 for(const marker of ['assert.deepEqual(entry.actual,entry.expected','Mentoring finance catalog drift','Finance function ACL mismatch','await db.exec(pack)','assert.deepEqual(await snapshot(),before)','GENESIS_FINANCE_PACKAGED_BEHAVIOR_PASS'])assert.ok(s.includes(marker));
});
