import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const migration=read('supabase/migrations/20261228120111_buklod_wall_seven_day_expiry_long_text_20261228.sql');
test('Wall long-text limits agree on composer, editing and existing RPCs',()=>{
 assert.match(read('src/lib/communityWallLean.ts'),/WALL_TEXT_MAX_CHARS = 24_000/);
 for(const path of ['src/app/(tabs)/buklod.tsx','src/app/post/[id].tsx','src/app/community/create.tsx','src/lib/buklodCommunityPostOwnerActions.ts'])assert.match(read(path),/WALL_TEXT_MAX_CHARS/);
 assert.equal((migration.match(/char_length\(v_body\)>24000/g)||[]).length,2);
 assert.match(migration,/buklod_community_hard_block_v1/);
});
test('expire from original creation date regardless of text or sharing; preserve data and protected records',()=>{
 const sql=migration.split('-- Expand existing')[0];
 assert.match(sql,/p\.created_at<now\(\)-interval '7 days'/);
 assert.doesNotMatch(sql,/p\.updated_at<now|p\.body = ''|not exists\(select 1 from public\.community_post_internal_shares/);
 assert.match(sql,/set is_hidden=true\s+from picked/);
 for(const key of ['buklod_is_platform_official_v1','buklod_education_classroom_comments','buklod_community_qmp_review_requests','buklod_community_reward_pot_awards','buklod_community_resources','buklod_wall_expired_source_v1'])assert.ok(sql.includes(key),key);
 assert.doesNotMatch(sql,/delete\s+from|update\s+storage\./i);
 assert.match(sql,/revoke all on function private\.buklod_wall_expire_visible_v1/);
});
test('owner-retired gameplay remains inaccessible while badges remain reachable',()=>{
 const gate=read('src/app/games/_layout.tsx');
 assert.match(gate,/path\.startsWith\('\/games\/'\)/);
 assert.match(gate,/path !== '\/games\/legacy'/);
 assert.match(gate,/path !== '\/games\/genesis-collection'/);
 assert.match(read('src/components/BuklodNavigationSideMenu.tsx'),/Badges & Character/);
 assert.doesNotMatch(read('src/app/(tabs)/hub.tsx'),/onKingdom=/);
 assert.match(read('scripts/game-kingdom-release-contract.mjs'),/historic route and collectible asset checks/);
});

test('compiled release contract checks retained gallery and production SPA rather than retired game shells',()=>{
 const lock=read('scripts/game-kingdom-release-contract.mjs').split('if (distDir)')[1];
 for(const token of ['Badges & Character','Hall of Legacy','Special Character Collection','The Collection Vault','buklod-circle-ranks-atlas','index.html'])assert.ok(lock.includes(token),token);
 assert.doesNotMatch(lock,/Special Character Journey|for \(const gameId of GAME_IDS\)/);
 assert.match(lock,/BUKLOD_WEB_OUTPUT === 'static'/);
});
