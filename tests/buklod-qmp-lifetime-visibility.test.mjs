import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCommunityQmpHistory } from '../src/lib/buklodQmpHistory.ts';

const read = path => readFileSync(path,'utf8');

test('Lifetime QMP is sum across periods; no reset on calendar or payout',()=>{
 const result=parseCommunityQmpHistory({
  lifetime_qmp:105,periods:[
   {period_key:'2026-11',qualified_qmp:0,held_qmp:0,status:'OPEN'},
   {period_key:'2026-10',qualified_qmp:100,held_qmp:2,status:'OPEN'},
   {period_key:'2026-09',qualified_qmp:5,held_qmp:0,status:'OPEN'}
  ]});
 assert.equal(result?.lifetime_qmp,105);
 assert.deepEqual(result?.periods.map(p=>p.qualified_qmp),[0,100,5]);
});

test('Incomplete, invalid or inconsistent QMP history never silently becomes zero',()=>{
 for(const bad of [null,{}, {lifetime_qmp:0}, {lifetime_qmp:50,periods:[]},
  {lifetime_qmp:1,periods:[{period_key:'2026-11',qualified_qmp:-1,held_qmp:0,status:'OPEN'}]},
  {lifetime_qmp:2,periods:[{period_key:'2026-10',qualified_qmp:1,held_qmp:0,status:'OPEN'},
    {period_key:'2026-10',qualified_qmp:1,held_qmp:0,status:'OPEN'}]}]){
  assert.equal(parseCommunityQmpHistory(bad),null);
 }
 assert.deepEqual(parseCommunityQmpHistory({lifetime_qmp:0,periods:[]}),
  {lifetime_qmp:0,periods:[]});
});

test('Private history RPC does not touch monthly settlement and payout logic',()=>{
 const sql=read('supabase/migrations/20261101052000_buklod_qmp_lifetime_read_v1.sql');
 assert.match(sql,/WHERE a.user_id = v_actor/);
 assert.match(sql,/auth.uid\(\)/);
 assert.match(sql,/REVOKE ALL ON FUNCTION/);
 assert.match(sql,/TO authenticated/);
 assert.doesNotMatch(sql,/\b(?:UPDATE|DELETE|TRUNCATE|DROP|INSERT)\s+(?:INTO\s+|FROM\s+)?private\./i);
 assert.doesNotMatch(sql,/\bbuklod_community_user_share_allocations\b/);
 assert.doesNotMatch(sql,/\bbuklod_r38_referral_withdrawals\b/);
});

test('Member contribution and economy views hide internal weights while retaining earnings and account isolation',()=>{
 const card=read('src/components/BuklodCommunityContributionCard.tsx');
 const detail=read('src/app/community-contribution.tsx');
 const dash=read('src/components/points/BuklodEconomyDashboard.tsx');
 const client=read('src/lib/buklodCommunityContributionEconomy.ts');
 for(const view of [card,detail,dash]){
   assert.doesNotMatch(view,/\{[^\n]*(?:this_month_qmp|lifetime_qmp|qualified_qmp|share_weight|poolPct|\bqmp\b|engagement_breakdown)[^\n]*\}/i);
   assert.doesNotMatch(view,/label="[^"]*QMP|loadMyCommunityQmpHistory\(/i);
 }
 assert.match(client,/get_my_buklod_community_qmp_history_v1/);
 assert.match(card,/key=\{userId\}/);
 assert.match(card,/if \(!alive\) return/);
 assert.match(detail,/report\?\.owner === userId/);
 assert.match(detail,/monthlyReport\?\.owner === userId/);
 assert.match(detail,/request===requestId.current/);
 assert.match(card,/composeCurrentMonthProjectedBalance\(monthly, data\)/);
 assert.match(detail,/composeCurrentMonthProjectedBalance\(monthly,data\)/);
 assert.match(card,/TOTAL AVAILABLE REVENUE/);
 assert.match(detail,/Available finalized cash/);
 assert.match(dash,/Estimated Bayanihan/);
 assert.match(dash,/Finalized Bayanihan/);
 assert.match(detail,/VIEW MY BP AND ACTIVITY/);
 assert.match(card,/View my BP/);
 assert.doesNotMatch(card,/setData\(\{[^}]*this_month_qmp:\s*0/);
});

test('private historical parser never includes held points in the qualified total or passes through unknown finance fields',()=>{
 const row={period_key:'2026-12',qualified_qmp:3,held_qmp:9,status:'OPEN',estimated_share_minor:123};
 const input={lifetime_qmp:3,periods:[row],private_weight:12};
 assert.deepEqual(parseCommunityQmpHistory(input),{lifetime_qmp:3,periods:[{period_key:'2026-12',qualified_qmp:3,held_qmp:9,status:'OPEN'}]});
 assert.equal(parseCommunityQmpHistory({...input,lifetime_qmp:12}),null);
 assert.equal(parseCommunityQmpHistory({...input,periods:[{...row,held_qmp:'9'}]}),null);
});
