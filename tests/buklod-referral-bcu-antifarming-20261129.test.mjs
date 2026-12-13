import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const s=readFileSync('supabase/migrations/20261129140000_buklod_referral_graph_and_bcu_settlement_guards.sql','utf8');
const live=readFileSync('supabase/migrations/20261129132837_buklod_internal_finance_referral_acl_lockdown.sql','utf8');
test('live internal finance referral RPC restricted and service preserved',()=>{
 assert.match(live,/revoke execute on function private\.buklod_pf_attach_referral_v2\(uuid,text\) from public,anon,authenticated/);
 assert.match(live,/grant execute on function private\.buklod_pf_attach_referral_v2\(uuid,text\) to service_role/);
});
test('both attribution graphs serialize and traverse every ancestor, no depth bypass',()=>{
 assert.match(s,/pg_advisory_xact_lock\(hashtextextended\('buklod:referral-graph:'/);
 assert.equal((s.match(/with recursive ancestors\(id\)/g)||[]).length,2);
 assert.equal((s.match(/select v_parent union select/g)||[]).length,2);
 assert.match(s,/Referral attribution is immutable/);
 assert.match(s,/Circular referral relationship is not allowed/);
 assert.match(s,/before insert or update of referred_id,referrer_id on public\.buklod_referrals/);
 assert.match(s,/before insert or update of referred_person_id,referrer_person_id on private\.buklod_pf_referrals/);
});
test('referral code generation is bounded and reuses existing code on conflicts',()=>{
 assert.match(s,/for i in 1\.\.16 loop/);
 assert.match(s,/on conflict do nothing returning referral_code/);
 assert.equal((s.match(/where user_id=p_user_id;/g)||[]).length,2);
});
test('R38 dates distinct sources and excludes future activity; BCU locks delta settlement',()=>{
 assert.match(s,/group by e\.source_table,e\.source_id/);
 assert.match(s,/e\.occurred_at<=now\(\)/);
 assert.match(s,/buklod:engager-settle:/);
 assert.match(s,/BCU settlement source drift/);
 assert.doesNotMatch(s,/\b(update|delete from|truncate)\s+public\.buklod_points_ledger/i);
});
