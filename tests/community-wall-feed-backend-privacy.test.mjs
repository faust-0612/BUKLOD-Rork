import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(path,'utf8');
const sql=read('scripts/db-reconcile/community_wall_feed_v8_candidate.sql');
const workflow=read('.github/workflows/community-wall-feed-v8-qa.yml');
const runner=read('scripts/db-reconcile/run-community-wall-feed-v8-isolated-qa.mjs');
test('v8 is additive, guarded and restricted to authorized callers',()=>{
  assert.match(sql,/create or replace function public\.get_buklod_public_community_feed_v8_page\(/i);
  assert.doesNotMatch(sql,/create or replace function public\.get_buklod_public_community_feed_v7/i);
  assert.match(sql,/actor is null then raise exception 'Authentication required'/);
  assert.match(sql,/v\.is_active=true/);
  assert.match(sql,/set search_path to ''/);
  assert.match(sql,/revoke all on function[^;]+from public, anon, authenticated, service_role/);
  assert.match(sql,/grant execute on function[^;]+to authenticated, service_role/);
});
test('chronological page selection precedes aggregation and applies visibility and deterministic cursor',()=>{
  assert.match(sql,/cp\.audience='public' and cp\.scope_id is null and cp\.deleted_at is null/);
  assert.match(sql,/coalesce\(m\.moderation_state,'approved'\)<>'blocked'/);
  assert.match(sql,/coalesce\(cp\.author_only,false\)=false or cp\.user_id=actor/);
  assert.match(sql,/Location filter is not available for this account/);
  assert.match(sql,/\(cp\.created_at,cp\.id\)<\(p_before_created_at,p_before_id\)/);
  assert.match(sql,/order by cp\.created_at desc,cp\.id desc/);
  assert.ok(sql.indexOf('limit (case when ranked then 500 else safe_limit end)')<sql.indexOf('reaction_grouped as'));
  assert.match(sql,/when s\.anonymous then null::uuid/);
  assert.match(sql,/and not s\.anonymous/);
});
test('separate DB CI is mandatory in its workflow and fails closed without the isolated engine',()=>{
  assert.match(workflow,/@electric-sql\/pglite@0\.3\.15/);
  assert.match(workflow,/node --test tests\/community-wall-feed-backend-privacy\.test\.mjs scripts\/db-reconcile\/run-community-wall-feed-v8-isolated-qa\.mjs/);
  assert.doesNotMatch(workflow,/continue-on-error:\s*true/);
  assert.match(runner,/if\(!root\) throw Error/);
  assert.match(runner,/new PGlite\(\)/);
  assert.match(runner,/assert\.equal\(all\.length,255\)/);
  assert.match(runner,/assert\.equal\(all\.length,127\)/);
  assert.match(runner,/await assert\.rejects\(\(\)=>page\('latest',8\),\/permission denied\//);
});
