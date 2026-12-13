import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
const read = p => readFileSync(new URL('../'+p, import.meta.url),'utf8');
const url = s => 'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const constants = url('export const COMMUNITY_AD_INTERVAL=5, COMMUNITY_AD_INTERVAL_MAX=5, COMMUNITY_AD_INTERVAL_MIN=5, COMMUNITY_AD_MIN_LEADING=5, REELS_AD_INTERVAL=5, REELS_AD_INTERVAL_MAX=5, REELS_AD_INTERVAL_MIN=5, REELS_AD_MIN_LEADING=5;');
const source = read('src/lib/buklodAdPlacements.ts').replace("'@/lib/buklodAdMonetizationPolicy'",JSON.stringify(constants));
const {buildCommunityFeedWithInlineAds,isCommunityFeedInlineAdRow} = await import(url(stripTypeScriptTypes(source,{mode:'transform'})));
test('expanding a scoped feed preserves first-page post order and stable inline slot identities',()=>{
 const posts = Array.from({length:40},(_,i)=>({id:'post-'+i}));
 const first=buildCommunityFeedWithInlineAds(posts.slice(0,20),{interval:5,minLeading:5});
 const next=buildCommunityFeedWithInlineAds(posts,{interval:5,minLeading:5});
 assert.ok(first.some(isCommunityFeedInlineAdRow));
 assert.deepEqual(next.slice(0,first.length),first);
 assert.deepEqual(next.filter(row=>!isCommunityFeedInlineAdRow(row)),posts);
});
test('scope wall still mounts the existing viewability-aware ad renderer',()=>{
 const s=read('src/components/BuklodExclusiveScopeCommunity.tsx');
 assert.match(s,/buildCommunityFeedWithInlineAds\(\s*wallPosts/);
 assert.match(s,/useBuklodCommunityAdViewability\(\s*mode === 'reels' \? visiblePosts : wallFeedRows/);
 assert.match(s,/viewabilityConfigCallbackPairs=\{\s*communityViewabilityPairs/);
 assert.match(s,/<BuklodCommunityInlineAd\s+slotId=\{item.id\}\s+prefetch=\{preloadAdId===item.id\}/);
 assert.match(s,/scope.scope_type === 'CLUSTER'\s*\? 'cluster'\s*: scope.scope_type === 'ORGANIZATION'\s*\? 'org'/);
});
