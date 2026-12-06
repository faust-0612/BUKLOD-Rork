import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const hook=read('src/hooks/useBuklodCommunityAdViewability.ts');
const player=read('src/components/CommunityVideo.tsx');
const wall=read('src/app/(tabs)/buklod.tsx');
const scope=read('src/components/BuklodExclusiveScopeCommunity.tsx');
test('scroll still pauses all audio/video but retains the last measured row only',()=>{
 assert.match(hook,/if\(scrolling\)\{\+\+measureEpoch.current;setVisibleVideoPostId\(null\);\}/);
 assert.match(hook,/setRetainedVideoPostId\(current=>current && ids.includes\(current\)\?current:null\)/);
 assert.match(wall,/retainPaused=\{visibleVideoPostId===null && retainedVideoPostId===postId && videoPriority.wallVideoEligible\}/);
 assert.match(scope,/retainPaused=\{visibleVideoPostId===null && retainedVideoPostId===String\(item.id\)\}/);
 assert.match(wall,/retainPaused=\{index===videoViewerIndex && videoViewerScrollPaused\}/);
});
test('retained decoder must already belong to the exact same URI; IMA and fullscreen detach stay protected',()=>{
 assert.match(player,/const retainPaused = !active && !imaEligible && props.retainPaused===true/);
 assert.match(player,/lastActiveUriRef.current===props.uri && !props.suspendedForFullscreen/);
 assert.match(player,/keepWarm: !imaEligible && recentlyActive &&[\s\S]{0,100}\|\| retainPaused/);
 assert.match(player,/if \(!mountPlayer \|\| props.suspendedForFullscreen\)/);
 assert.match(player,/if \(imaEligible && active\)/);
 assert.match(player,/!imaEligible && !retainPaused/);
 assert.match(player,/if\(!retainPaused\)userPausedRef.current = false/);
 assert.match(player,/player.pause\(\)/);
});
test('startup policy reduces normal buffer only; weak-network guard and audio mix remain',()=>{
 assert.match(player,/minBufferForPlayback: 0\.75,\s*preferredForwardBufferDuration: 12/);
 assert.match(player,/minBufferForPlayback: 2\.5,\s*preferredForwardBufferDuration: 20/);
 assert.match(player,/timeUpdateEventInterval = fullscreen \? 0\.25 : 1/);
 assert.match(player,/if\(!activeRef.current\)return;\s*const next/);
 assert.match(player,/audioMixingMode = 'mixWithOthers'/);
 assert.match(player,/useCaching: true/);
});
test('next-video preparation follows direction without changing ad impression thresholds',()=>{
 assert.match(hook,/directionRef.current=delta>0\?1:-1/);
 assert.match(hook,/edge\+direction\*distance/);
 assert.match(hook,/distance<=4/);
 assert.match(hook,/itemVisiblePercentThreshold: 60,\s*minimumViewTime: 400/);
});
test('one idle timer per scroll burst',()=>{
 const signal=read('src/lib/buklodVideoScrollSignal.ts');
 assert.match(signal,/if \(idleTimer === null\) idleTimer = setTimeout/);
 assert.match(signal,/Date.now\(\) - lastScrollAt/);
 assert.doesNotMatch(signal,/clearTimeout\(idleTimer\)/);
});

test('rapid fling queues only the final preload and Today’s Best adapts to weak networks',()=>{
 assert.match(hook,/pendingPreloadVideoRef.current=nextPreloadId/);
 assert.match(hook,/if\(!scrollingRef.current\)setPreloadVideoPostId/);
 assert.match(hook,/setPreloadVideoPostId\(current=>current===pendingPreloadVideoRef.current\?current:pendingPreloadVideoRef.current\)/);
 const stories=read('src/components/BuklodMaritesBoard.tsx');
 assert.match(stories,/subscribeNetworkQuality/);
 assert.match(stories,/minBufferForPlayback:0.75,preferredForwardBufferDuration:12/);
 assert.match(stories,/minBufferForPlayback:2.5,preferredForwardBufferDuration:20/);
 assert.match(player,/const pausedAt=Number\(player.currentTime\|\|0\)/);
});
