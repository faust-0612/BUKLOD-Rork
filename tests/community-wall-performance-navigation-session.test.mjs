import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const wall = readFileSync('src/app/(tabs)/buklod.tsx', 'utf8');
test('Wall session prevents previous account or location feed from rendering', () => {
  assert.match(wall, /JSON.stringify\(\[user\?\.id \?\? '', publicLocationScopeId \?\? '', communityFeedMode\]\)/);
  assert.match(wall, /wallPageSessionRef\.current\.identity === wallFeedIdentity \? posts : \[\]/);
  assert.match(wall, /wallFeedIdentityRef\.current !== wallFeedIdentity/);
  assert.match(wall, /focusedPostOwnerRef\.current === String\(user\?\.id \?\? ''\)/);
});
test('notification focus and measured AdMob list visibility remain wired', () => {
  assert.match(wall, /loadBuklodNotificationPost\(focusPostId,user.id/);
  assert.match(wall, /communityFeedRefBackR2\.current\?\.scrollToIndex/);
  assert.match(wall, /maintainVisibleContentPosition=\{\{ disabled: true \}\}/);
  assert.match(wall, /viewabilityConfigCallbackPairs=\{communityViewabilityPairs\}/);
  assert.match(wall, /buildCommunityFeedWithInlineAds/);
  assert.match(wall, /<BuklodCommunityInlineAd/);
});

test('fair feed session is account scoped and only explicit user refresh rotates it',()=>{
 const session=readFileSync('src/lib/communityWallPageSession.ts','utf8');
 assert.match(session,/fairSession: undefined, fairUnavailable: false/);
 assert.match(session,/Object\.assign\(session, createWallPageSession\(\), \{ identity \}\)/);
 assert.match(wall,/p_rotate:!appendPage186L && Boolean\(options\?\.rotate\)/);
 assert.match(wall,/page.session_id === session.fairSession/);
 assert.match(wall,/session.active !== pageToken/);
});
