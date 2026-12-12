import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const wall = readFileSync('src/app/(tabs)/buklod.tsx', 'utf8');
const load = wall.slice(wall.indexOf('const load=useCallback(async(options?'), wall.indexOf('/* PATCH_166H_INITIAL_LOAD */'));
test('group and follow-back do not block feed critical path', () => {
  assert.match(load, /if \(!appendPage186L\) void withBuklodTimeout/);
  assert.match(load, /const rpcRead = \(name:string,args:Record<string,unknown>\) =>/);
  assert.match(load, /withBuklodTimeout<\{data:any,error:any\}>\(\(supabase as any\).rpc\(name,args\)/);
  assert.match(load, /const followBackPromise =/);
  assert.doesNotMatch(load, /followsViewerResult/);
  assert.ok(load.indexOf('const rankAndClusterPromise') < load.indexOf('const [\n    hydratedFeedRows'));
  assert.match(load, /communityLoadSeq !== communityLoadSeqRef.current \|\| result\?\.error/);
});
test('offline and failed append preserve existing feed and retryability', () => {
  assert.match(load, /if\(appendPage186L\) return -1/);
  assert.match(load, /!cachedPosts\?\.length \|\| authoritativeFeedReceived/);
  assert.match(load, /setPosts\(previous => previous.length \? previous : onlyVisiblePosts/);
  assert.match(load, /const received = Array.isArray\(data\) \? data.length/);
  assert.match(load, /commitWallPage\(session, pageToken, received, limit186L, fairPage, chronological \?\? undefined\)/);
  assert.match(load, /chronological \? result : \{data:null,error:\{message:'Invalid chronological Community feed page'\}\}/);
});
test('weak connection page limit used for both refresh and append', () => {
  assert.equal((wall.match(/const pageLimit = communityFirstPageLimit\(classifyNetworkQuality\(\)\);/g) || []).length, 2);
  assert.match(wall, /await load\(\{ append: true, limit: pageLimit \}\)/);
  assert.match(wall, /await load\(\{ append: false, limit: pageLimit, rotate: true \}\)/);
});
test('reaction state remains on the authoritative path and ads remain intact', () => {
  assert.match(load, /myReactionResult/);
  assert.match(wall, /set_buklod_post_reaction_v3/);
  assert.match(wall, /buildCommunityFeedWithInlineAds/);
  assert.match(wall, /<BuklodCommunityInlineAd/);
});

