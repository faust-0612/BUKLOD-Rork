import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const sql=readFileSync(new URL('../scripts/db-reconcile/genesis_wall_publish_receipt_candidate.sql',import.meta.url),'utf8');
test('standby owner-bound receipt with no direct client privilege',()=>{
 assert.match(sql,/primary key\(owner_id,operation_id\)/i);
 assert.match(sql,/enable row level security/i);
 assert.match(sql,/actor is distinct from p_owner_id/i);
 assert.match(sql,/pg_advisory_xact_lock/);
 assert.match(sql,/payload_sha256 is distinct from fingerprint/);
 assert.match(sql,/security definer set search_path = ''/i);
 assert.match(sql,/revoke all on function .* from public, anon, authenticated, service_role/i);
 assert.doesNotMatch(sql,/grant execute/i);
});
test('atomic canonical create, attach, and receipt without rewriting existing rewards',()=>{
 const create=sql.indexOf('new_id := public.create_buklod_community_post_v3');
 const attach=sql.indexOf('attached:=public.set_buklod_post_media_v7');
 const receipt=sql.indexOf('insert into private.buklod_wall_publish_receipt_v1');
 assert.ok(create>0&&attach>create&&receipt>attach);
 assert.match(sql,/attached is distinct from item_count/);
 assert.match(sql,/storage\.objects/);
 assert.doesNotMatch(sql,/insert into public\.community_posts|alter trigger|disable trigger/i);
});

test('standby receipt honors canonical retired Wall GIF policy and preserves text fallback',()=>{
 const limits=readFileSync(new URL('../src/lib/buklodCommunityMediaLimits.ts',import.meta.url),'utf8');
 const wall=readFileSync(new URL('../src/app/(tabs)/buklod.tsx',import.meta.url),'utf8');
 assert.match(limits,/COMMUNITY_WALL_GIF_ENABLED = false/);
 assert.match(wall,/GIF posting is not available in Community/);
 assert.match(sql,/elsif mime='image\/gif' then raise exception 'New Wall GIF posting is disabled'/);
 assert.match(sql,/when item_count=0 then 'Shared an update\.'/);
});
