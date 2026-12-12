import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
const s=readFileSync('src/components/points/BuklodPointsRewardsScreen.tsx','utf8');
const native=readFileSync('src/lib/buklodPointsRewardedAd.native.ts','utf8');
test('Genesis shared-backend staging Points preview is fail-closed and read-only',()=>{
 // The signed production build opts into Genesis presentation as well.
 // The shared-backend staging profiles must remain read-only, but the
 // Genesis appearance flag is not a financial environment selector.
 const guard=s.match(/^const POINTS_STAGING_READ_ONLY = (.+);$/m)?.[1];
 assert.ok(guard);
 const profiles=JSON.parse(readFileSync('eas.json','utf8')).build;
 for(const profile of ['season2-genesis-preview','season2-genesis-production-aab']){
   const env=profiles[profile].env;
   const actual=vm.runInNewContext(guard,{process:{env},isGenesisPreviewBuild:()=>true});
   assert.equal(actual,profile==='season2-genesis-preview',profile);
 }
 for(const environment of [undefined,'development','staging','preview']){
   assert.equal(vm.runInNewContext(guard,{process:{env:{EXPO_PUBLIC_APP_ENV:environment}},isGenesisPreviewBuild:()=>false}),true);
 }
 assert.match(s,/\{POINTS_STAGING_READ_ONLY \? \([\s\S]*?STAGING PREVIEW[\s\S]*?\) : claimGroups\.length > 0 \?/);
 assert.match(s,/\{!POINTS_STAGING_READ_ONLY \? <View style=\{\{ width: '100%'/);
 assert.match(s,/rows=\{rows\}/);
 assert.match(s,/onToggle=\{\(\) => toggleGroup\(group\.group_key\)\}/);
 assert.match(s,/loadBuklodClaimCards\(0, accountId\)/);
 assert.match(s,/LOAD MORE INDIVIDUAL REWARDS/);
 assert.match(s,/BuklodSeason2ApprovedExclusivePreview/);
 assert.match(s,/\/points\/season2-guide/);
 assert.doesNotMatch(s,/CLAIM ALL|__buklod_claim_all_eligible__/);
 assert.match(s,/if \(!POINTS_STAGING_READ_ONLY\) warmBuklodAdOpportunity/);
});
test('direct invocation of both mutation handlers returns before any side effects in staging',async()=>{
 for(const [name,marker] of [['claimOne','const watchBonus ='],['watchBonus','const filtered =']]){
   const start=s.indexOf('const '+name+' = useCallback(');
   const end=s.indexOf(marker,start);
   assert.ok(start>=0&&end>start);
   const fragment=s.slice(start,end);
   // Strip the dependency array, which is not part of the handler body.
   const closing=fragment.lastIndexOf('}, [');
   assert.ok(closing>0);
   const code=stripTypeScriptTypes(fragment.slice(0,closing+1)+');',{mode:'strip'});
   const callback=vm.runInNewContext(code+'\n'+name,{POINTS_STAGING_READ_ONLY:true,useCallback:fn=>fn});
   await callback({event_id:'test',ledger_id:'test'});
 }
});
test('native reward path also refuses staging and disabled bonus',()=>{
 assert.match(native,/if \(process\.env\.EXPO_PUBLIC_APP_ENV !== 'production' \|\|\s*process\.env\.EXPO_PUBLIC_POINTS_REWARDED_BONUS_ENABLED !== 'true' \|\|/);
 assert.ok(native.indexOf("process.env.EXPO_PUBLIC_APP_ENV !== 'production'")<native.indexOf('await initializeBuklodAds()'));
 assert.match(s,/bonusEnabled=\{!POINTS_STAGING_READ_ONLY && bonusStatus\?\.enabled === true/);
});


function nativeAdHarness(allowed=()=>true){
 const exportStart=native.indexOf('export async function showBuklodPointsVerifiedAd');
 const code=stripTypeScriptTypes(
   'let rewardInFlight = false;\n'+native.slice(exportStart).replace('export async','async'),
   {mode:'strip'},
 );
 const initialization=[];
 const requested=[];
 const show=vm.runInNewContext(code+'\nshowBuklodPointsVerifiedAd',{
   process:{env:{EXPO_PUBLIC_APP_ENV:'production',EXPO_PUBLIC_POINTS_REWARDED_BONUS_ENABLED:'true'}},
   Platform:{OS:'android'},
   isBuklodRewardedAdAllowed:allowed,
   initializeBuklodAds:()=>new Promise(resolve=>initialization.push(resolve)),
   buklodAdsTestMode:true,TestIds:{REWARDED:'test-rewarded'},
   RewardedAd:{createForAdRequest:(...args)=>{requested.push(args);throw new Error('SDK offline');}},
   recordRewarded:()=>{},
 });
 return {show,initialization,requested};
}

test('native reward opens at most one request during SDK startup and releases after failure',async()=>{
 const {show,initialization,requested}=nativeAdHarness();
 const first=show('synthetic','first');
 const second=show('synthetic','second');
 assert.equal(initialization.length,1);
 assert.equal((await second).shown,false);
 initialization[0](true);
 await assert.rejects(first,/SDK offline/);
 assert.equal(requested.length,1);
 assert.equal(requested[0][1].serverSideVerificationOptions.customData,'first');
 const retry=show('synthetic','retry');
 assert.equal(initialization.length,2);
 initialization[1](false);
 assert.equal((await retry).shown,false);
});

test('native reward rechecks ad eligibility after SDK startup',async()=>{
 let allowed=true;
 const {show,initialization,requested}=nativeAdHarness(()=>allowed);
 const pending=show('synthetic','first');
 allowed=false;
 initialization[0](true);
 assert.equal((await pending).shown,false);
 assert.equal(requested.length,0);
});
