import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  WALL_VISIBLE_AGE_MS, WALL_DISCOVERY_LIMIT, createBoundedWallMemory, isWallRowLocallyVisible,
  visibleWallRows, rankLocalTrendingWallRows, chooseWallSurprise, rememberWallSeen, WALL_PLAYFUL_STARTERS, wallStarterNeedsConfirmation,
} from '../src/lib/communityWallEntertainment.ts';
const now = Date.parse('2026-12-30T14:00:00.000Z');
const make = (id, extra={}) => ({id, body:'A text post', user_id:'member-a',
  created_at:new Date(now-60_000).toISOString(),...extra});
test('Wall cache and discovery hide expired, revoked, hidden, deleted, or unauthorized author-only rows',()=>{
  const active = make('active');
  const privateRow = make('private',{author_only:true});
  const expired = make('expired',{created_at:new Date(now-WALL_VISIBLE_AGE_MS).toISOString()});
  const fresh = make('fresh',{created_at:new Date(now-WALL_VISIBLE_AGE_MS+1).toISOString()});
  const invalid=make('invalid',{created_at:'n/a'});
  const revoked = make('revoked');
  const hidden = make('hidden',{is_hidden:true});
  const deleted = make('deleted',{deleted_at:new Date(now).toISOString()});
  const rows=[active,privateRow,expired,fresh,invalid,revoked,hidden,deleted];
  assert.deepEqual(visibleWallRows(rows,'member-b',new Set(['revoked']),now).map(p=>p.id),['active','fresh']);
  assert.ok(isWallRowLocallyVisible(privateRow,'member-a',new Set(),now));
  assert.ok(!isWallRowLocallyVisible(expired,'member-a',new Set(),now));
  assert.equal(visibleWallRows(rows,'',new Set(),now).length,0);
  assert.deepEqual(visibleWallRows([make('blocked',{moderation_state:'blocked'}),
    make('ended',{expires_at:new Date(now).toISOString()}),revoked],'member-a',new Set(['revoked']),now),[]);
  const memory=createBoundedWallMemory();
  memory.set('for_you',[active,revoked]);memory.set('following',[revoked,fresh]);
  memory.reconcile('for_you',[active],row=>row.id);
  assert.deepEqual(memory.get('following'),[fresh]);
});
test('bounded warm cache does not cross account, location, or mode keys and evicts least-recently used pages',()=>{
  const cache=createBoundedWallMemory(2,2);
  cache.set('a:all:for_you',[make('a'),make('b'),make('extra')]);
  cache.set('a:loc:following',[make('c')]);
  assert.equal(cache.get('a:all:for_you').length,2);
  assert.equal(cache.get('b:all:for_you'),undefined);
  cache.set('b:all:for_you',[make('d')]);
  assert.equal(cache.get('a:loc:following'),undefined);
  assert.deepEqual(cache.get('a:all:for_you').map(p=>p.id),['a','b']);
  assert.equal(cache.size,2);
});
test('Trending ranks the bounded authorized loaded pool without mutating the canonical feed',()=>{
  const posts=[make('quiet'),make('commented',{comment_count:15}),
    make('liked',{reaction_counts:{like:4,love:3}}),
    make('older',{total_reactions:1,created_at:new Date(now-5*86400000).toISOString()})];
  assert.deepEqual(rankLocalTrendingWallRows(posts,now).map(p=>p.id),['commented','liked','quiet','older']);
  assert.deepEqual(posts.map(p=>p.id),['quiet','commented','liked','older']);
  const many=Array.from({length:80},(_,i)=>make(String(i),{total_reactions:'invalid'}));
  assert.equal(rankLocalTrendingWallRows(many,now).length,WALL_DISCOVERY_LIMIT);
});
test('Surprise uses existing text rows, never repeats seen rows in its bounded session, and handles an empty pool',()=>{
  const rows=[make('seen'),make('new-one'),make('empty',{body:' '}), make('new-two')];
  const seen=new Set(['seen']);
  const first=chooseWallSurprise(rows,seen,()=>0);
  assert.equal(first.id,'new-one');
  rememberWallSeen(seen,[first.id]);
  const second=chooseWallSurprise(rows,seen,()=>1);
  assert.equal(second.id,'new-two');
  rememberWallSeen(seen,[second.id]);
  assert.equal(chooseWallSurprise(rows,seen,()=>0.5),null);
  rememberWallSeen(seen,Array.from({length:150},(_,i)=>String(i)));
  assert.equal(seen.size,100);
  assert.ok(seen.has('149'));
  assert.ok(!seen.has('seen'));
  assert.ok(WALL_PLAYFUL_STARTERS.every(starter=>starter.text.length>0));
});
test('only an empty draft or an untouched chip can switch without confirmation',()=>{
  assert.equal(wallStarterNeedsConfirmation('',false,0),false);
  assert.equal(wallStarterNeedsConfirmation('',true,0),true);
  assert.equal(wallStarterNeedsConfirmation('',false,1),true);
  for(const starter of WALL_PLAYFUL_STARTERS){
    assert.equal(wallStarterNeedsConfirmation(starter,false,0),false);
    assert.equal(wallStarterNeedsConfirmation(starter,true,0),true);
    assert.equal(wallStarterNeedsConfirmation(starter,false,1),true);
    for(const typed of [starter.text,starter.text+' ',starter.text+'my answer']){
      assert.equal(wallStarterNeedsConfirmation(typed,false,0),true);
    }
  }
});
test('native/web canonical Wall keeps account navigation, existing ad/reaction paths, and local discovery without new RPC',()=>{
  const screen=readFileSync('src/app/(tabs)/buklod.tsx','utf8');
  assert.match(screen,/wallPageSessionRef\.current\.identity === wallFeedIdentity \? posts : \[\]/);
  assert.match(screen,/JSON\.stringify\(\[user\?\.id \?\? '', publicLocationScopeId \?\? '', communityFeedMode\]\)/);
  assert.match(screen,/if\(!wallTrendingActive\)void loadMoreCommunity186L\(\)/);
  assert.match(screen,/rankLocalTrendingWallRows\(visibleOrganicPosts\)/);
  assert.match(screen,/chooseWallSurprise\(presentedOrganicPosts,wallSeenRef\.current\.ids\)/);
  const surprise=screen.slice(screen.indexOf('const pickWallSurprise='),screen.indexOf('const communityFeedRows ='));
  assert.doesNotMatch(surprise,/supabase|rpc\(|load\(|router\.push|prefetch/);
  assert.match(screen,/buildCommunityFeedWithInlineAds/);
  assert.match(screen,/<BuklodCommunityInlineAd/);
  assert.match(screen,/set_buklod_post_reaction_v3/);
  assert.match(screen,/onReport=\{\(\) =>\s*openReport\('post', item\.id\)/);
  assert.match(screen,/checkWallPhotoCapacity\(photoCapacity, nextPhotos\)/);
  const starter=screen.slice(screen.indexOf('{WALL_PLAYFUL_STARTERS.map'),screen.indexOf('accessibilityLabel="Surprise Me'));
  assert.match(starter,/onPress=\{\(\)=>chooseStarter\(starter\)\}/);
  const handlers=screen.slice(screen.indexOf('const applyStarter='),screen.indexOf('if(!featureEnabled(\'community_feed\'))return'));
  assert.match(handlers,/wallStarterNeedsConfirmation\(wallText,hasDraftMedia,mentions.length\)/);
  assert.match(handlers,/wallDraftRevisionRef.current===pendingStarter.revision/);
  assert.match(handlers,/commentAccountIdRef.current===wallOwner/);
  assert.doesNotMatch(starter+handlers,/supabase|rpc\(|publish\(|enqueue|award|setAudience|setPhotos/);
});
