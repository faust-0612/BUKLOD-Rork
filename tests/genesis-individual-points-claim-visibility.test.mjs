import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../src/components/points/BuklodPointsRewardsScreen.tsx',import.meta.url),'utf8');
test('first group with loaded eligible cards expands by default only in production',()=>{
 assert.match(source,/const defaultClaimGroupKey = useMemo\(\(\) => \{\s*if \(POINTS_STAGING_READ_ONLY\) return null/);
 assert.match(source,/claimGroups\.find\(group => loadedGroups\.has\(group\.group_key\)\)/);
 assert.match(source,/expanded=\{expandedGroups\[group\.group_key\] \?\? \(group\.group_key === defaultClaimGroupKey\)\}/);
 assert.match(source,/!\(current\[groupKey\] \?\? \(groupKey === defaultClaimGroupKey\)\)/);
});
test('individual claims remain gated, no mass claim or required ad',()=>{
 assert.match(source,/const POINTS_STAGING_READ_ONLY = process\.env\.EXPO_PUBLIC_APP_ENV !== 'production'/);
 assert.match(source,/!POINTS_STAGING_READ_ONLY \? <View[^\n]*\n\s*<Pressable/);
 assert.match(source,/onPress=\{\(\) => onClaim\(item\)\}/);
 assert.match(source,/const claimOne = useCallback\(async \(card: BuklodClaimCard\) => \{\s*if \(POINTS_STAGING_READ_ONLY\) return/);
 assert.match(source,/await claimBuklodRewardEvent\(card\.event_id\)/);
 assert.match(source,/Watching an ad is optional and never required to claim/);
 assert.doesNotMatch(source,/onPress=\{[^\n]*claimAll|CLAIM ALL/i);
});

import {confirmedClaimView,markClaimed,receiptAmount} from '../src/lib/buklodPointsClaimView.ts';
const card={event_id:'claim1',ledger_id:'one',points:5};
const other={event_id:'claim2',ledger_id:'two',points:3};
const cards=[card,other];
const groups=[{group_key:'posting',event_count:2,total_points:8}];
const summary={available_points:11,lifetime_points:95,weekly_rank:5};
const credit={claimed_points:5,available_points:43,lifetime_points:100};
test('receipt balances replace the summary and only the confirmed activity changes',()=>{
 const next=confirmedClaimView(card,'posting',cards,groups,summary,credit);
 assert.equal(next.dashboard.available_points,43);
 assert.equal(next.dashboard.lifetime_points,100);
 assert.equal(next.dashboard.total_points,100);
 assert.equal(next.dashboard.pending_claimable_points,3);
 assert.equal(next.dashboard.weekly_rank,null);
 assert.deepEqual(next.groups,[{group_key:'posting',event_count:1,total_points:3}]);
 assert.deepEqual(next.cards,[other]);
 assert.equal(confirmedClaimView(card,'posting',next.cards,next.groups,next.dashboard,credit),null);
 assert.equal(summary.available_points,11);
 assert.equal(groups[0].event_count,2);
 const history=[{id:'one',description:'recorded credit',claim_state:'pending'},{id:'two',claim_state:'pending'}];
 const result=markClaimed(history,'one');
 assert.deepEqual(result,[{...history[0],claim_state:'claimed'},history[1]]);
 assert.equal(history[0].claim_state,'pending');
 assert.deepEqual(markClaimed(history,'outside-page'),history);
});
test('missing or inconsistent amounts and mismatched ledger IDs cannot grant a local reward',()=>{
 assert.equal(receiptAmount('0'),0);
 assert.equal(receiptAmount('144'),144);
 for(const value of [null,undefined,true,false,'',' ','1.5',-1,Infinity,Number.MAX_SAFE_INTEGER+1]){
   assert.ok(Number.isNaN(receiptAmount(value)));
   assert.equal(confirmedClaimView(card,'posting',cards,groups,summary,{...credit,available_points:receiptAmount(value)}),null);
 }
 for(const claimed_points of [0,-1,NaN,7])
   assert.equal(confirmedClaimView(card,'posting',cards,groups,summary,{...credit,claimed_points}),null);
 assert.equal(confirmedClaimView({...card,event_id:'wrong'},'posting',cards,groups,summary,credit),null);
 assert.equal(confirmedClaimView(card,'posting',[card,card],groups,summary,credit),null);
 assert.equal(confirmedClaimView(card,'posting',cards,[],summary,credit),null);
});
test('normal claim only reconciles rank and keeps the full snapshot behind the inconsistency check',()=>{
 const body=source.slice(source.indexOf('const claimOne ='),source.indexOf('const watchBonus ='));
 assert.equal(body.match(/claimBuklodRewardEvent\(/g).length,1);
 assert.equal(body.match(/load\(true\)/g).length,1);
 assert.match(body,/if \(!updated\) \{[^}]+await load\(true\);\s*return;/);
 assert.match(body,/eq\('user_id',accountId\).*eq\('direction','credit'\)[\s\S]*eq\('id',card.ledger_id\).maybeSingle\(\)/);
 assert.doesNotMatch(body,/loadBuklodClaimCards|buklod_points_evaluations|\.limit\(|setInterval|\.insert\(|\.update\(/);
});
