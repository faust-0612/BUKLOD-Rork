import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
const read=p=>readFileSync(p,'utf8');
const screen=read('src/components/points/BuklodPointsRewardsScreen.tsx');
test('only the selected activity has pending text, while the claim lock stays global',()=>{
 const label=screen.match(/\{(pendingEventId === item.event_id \? 'Claiming…' : [^`]*`[^`]+`)\}/)[1];
 const render=Function('pendingEventId','item','return '+label);
 assert.deepEqual(['a','b','c'].map(event_id=>render('b',{event_id,points:2})),['CLAIM +2','Claiming…','CLAIM +2']);
 assert.match(screen,/pendingEventId=\{claimingGroup\}/);
 assert.match(screen,/setClaimingGroup\(card.event_id\)/);
 assert.match(screen,/disabled=\{claimBusy \|\| adBusyLedger !== null\}/);
});
test('claim ads preload before RPC and only show after a positive result',()=>{
 const code=screen.slice(screen.indexOf('const claimOne ='),screen.indexOf('}, [accountId, claimingGroup'));
 assert.match(code,/claimActionRef.current = true[\s\S]*warmBuklodAdOpportunity[\s\S]*claimBuklodRewardEvent\(card.event_id\)[\s\S]*claimed_points <= 0[\s\S]*return;[\s\S]*claimScreenFocused.current[\s\S]*showBuklodAdOpportunity\('points_claim_success'\)/);
});
test('background music survives blur but yields to PTT and competing playback',()=>{
 const music=read('src/app/personal-home/music.tsx');
 assert.match(music,/shouldPlayInBackground: true/);
 assert.match(music,/setActiveForLockScreen\(true/);
 assert.doesNotMatch(music.slice(music.indexOf('focused.current = false'),music.indexOf('}, [player]')),/player.pause/);
 assert.match(music,/if \(active\) interrupt\(\)/);
 assert.match(music,/if \(owner !== OWNER\) interrupt\(\)/);
});
test('reader migration preserves published data and denies non-admin draft access',()=>{
 const sql=read('supabase/migrations/20261126080000_kl_series_and_dictionary_v1.sql');
 assert.match(sql,/create table if not exists public.kl_series_v1/);
 assert.match(sql,/on conflict \(season_number\) do nothing/);
 for(const source of [sql,read('scripts/db-reconcile/kl_series_reader.sql')]){
  assert.match(source,/if p_admin and not private.kl_is_active_admin_v1/);
  assert.match(source,/where published or p_admin/);
  assert.match(source,/revoke all on public.kl_series_v1 from public,anon,authenticated/);
 }
});
