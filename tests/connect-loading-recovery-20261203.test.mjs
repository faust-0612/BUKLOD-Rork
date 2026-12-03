import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const thread=read('src/components/BuklodConnectThread.tsx');
const section=thread.slice(thread.indexOf('if (openAnchorDeadlineRef.current === null) {'),thread.indexOf('openAnchorFrameRef.current = requestAnimationFrame',thread.indexOf('if (openAnchorDeadlineRef.current === null) {')));
function run({stale=false,empty=false}={}){
 let timer,revealed=false,away=false,scroll=0,emptyFinish=0;
 const ref=v=>({current:v});
 const c={openAnchorDeadlineRef:ref(null),setTimeout:fn=>{timer=fn;return 1},currentLoadSessionRef:ref(stale?'other':'same'),session:'same',pinLatestOnOpenRef:ref(true),visibleMessageCountRef:ref(empty?0:4),finishInitialAnchor:v=>{assert.equal(v,false);emptyFinish++},listRef:ref({scrollToEnd:()=>scroll++}),pendingLatestScrollRef:ref(true),nearBottomRef:ref(true),listAnchoredRef:ref(false),setListAnchored:v=>{revealed=v},setAwayFromLatest:v=>{away=v}};
 runInNewContext(section,c);timer();
 return {revealed,away,scroll,emptyFinish,near:c.nearBottomRef.current,anchored:c.listAnchoredRef.current};
}
test('missing native viewability event reveals usable chat without confirming read',()=>assert.deepEqual(run(),{revealed:true,away:true,scroll:1,emptyFinish:0,near:false,anchored:true}));
test('old room deadline cannot reveal a newly opened room',()=>assert.deepEqual(run({stale:true}),{revealed:false,away:false,scroll:0,emptyFinish:0,near:true,anchored:false}));
test('empty history deadline reveals without advancing read',()=>assert.equal(run({empty:true}).emptyFinish,1));
test('history requests and optional names are bounded',()=>{
 assert.match(thread,/8000, 'Connect direct history'/);
 assert.match(thread,/8000, 'Connect scope history'/);
 assert.match(read('src/lib/buklodConnectMessageHistory.ts'),/1200, 'Connect sender display names'/);
 assert.match(thread,/clearTimeout\(openAnchorDeadlineRef.current\)/);
});
test('unsupported location calls do not show retry banner',()=>{
 assert.match(thread,/!organizationScope && officeEnabled \? \(/);
 assert.match(read('src/components/BuklodScopeCallLauncher.tsx'),/if \(unsupportedScope\) return null/);
});
