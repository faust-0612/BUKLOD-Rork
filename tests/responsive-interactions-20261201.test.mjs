import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(p,'utf8');
test('Wall locks isolate individual targets and release on settlement',()=>{
 const s=read('src/app/(tabs)/buklod.tsx');
 for(const kind of ['post','comment','photo']){
  assert.ok(s.includes(kind+'ReactBusyRef=useRef(new Set<string>())'));
  assert.ok(s.includes(kind+'ReactBusyRef.current.has(lockKey)'));
  assert.ok(s.includes(kind+'ReactBusyRef.current.delete(lockKey)'));
 }
 assert.ok(s.indexOf('applyPhotoReaction(nextReaction,previous)')<s.indexOf("await communityRpc('set_buklod_photo_reaction_v1'"));
 assert.ok(s.includes('applyPhotoReaction(previous,nextReaction)'));
 assert.ok(s.includes('activeCommentPostIdRef.current===targetPostId'));
});
test('Connect preserves pending targets and rejects stale reaction reads',()=>{
 const s=read('src/components/BuklodConnectThread.tsx');
 for(const marker of ['messageReactionBusyRef.current.has(lockKey)','messageReactionBusyRef.current.delete(lockKey)','requestId!==reactionReadSeqRef.current','pendingAtStart.has(key)','currentLoadSessionRef.current!==requestSession'])assert.ok(s.includes(marker),marker);
});
test('Navigation commits after release, with scope safety and cancellable ad preloads',()=>{
 const s=read('src/components/BuklodPersistentBottomNav.tsx');
 assert.ok(!s.includes('setPendingRoute(item.route)'));
 assert.ok(s.includes('void openGlobalDestination(item.route)'));
 assert.ok(s.includes('await selectScope(publicScope.scope_id)'));
 const ad=read('src/components/BuklodDashboardAdWarmup.android.tsx');
 assert.ok(ad.includes('return () => clearTimeout(timer)'));
 assert.ok(ad.includes('isBuklodAdRouteSensitive(pathname)'));
 assert.ok(!read('src/components/BuklodReactionAction.tsx').match(/onPressIn=.*apply\(option.key/));
});

test('Scoped reactions and guarded reaction buttons use target-level settlement',()=>{
 const scoped=read('src/components/BuklodExclusiveScopeCommunity.tsx');
 for(const kind of ['post','comment']){
  assert.ok(scoped.includes(kind+'ReactBusyRef.current.has(lockKey)'));
  assert.ok(scoped.includes(kind+'ReactBusyRef.current.delete(lockKey)'));
 }
 assert.ok(scoped.includes('reactionContextRef.current!==reactionContext'));
 const action=read('src/components/BuklodReactionAction.tsx');
 assert.ok(action.includes('selection = onSelect(key)'));
 assert.ok(action.includes('selection.then(release, release)'));
 assert.ok(read('src/app/(tabs)/buklod.tsx').includes('onReact={key=>react(item.id, key as Reaction)}'));
});
