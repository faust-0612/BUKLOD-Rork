import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const js = ts.transpileModule(read('src/lib/connectLocationRooms.ts'), {compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {sortConnectLocationRooms,isLocationWallShare} = await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
test('location rooms remain smallest to largest despite activity or pinned order',()=>{
 const rows=['COUNTRY','PROVINCE','BARANGAY','MUNICIPALITY_CITY','REGION','BARANGAY'].map((geo_level,i)=>({scope_type:'LOCAL',geo_level,i}));
 assert.deepEqual(sortConnectLocationRooms(rows).map(x=>x.i),[2,5,3,1,4,0]);
 assert.equal(rows[0].geo_level,'COUNTRY');
 assert.equal(sortConnectLocationRooms([...rows,{scope_type:'CHURCH',geo_level:null,i:6}]).at(-1).i,6);
});
test('only the recognized shared-post envelope is classified, not regular chat',()=>{
 assert.ok(isLocationWallShare('[[BUKLOD_SHARED_POST:12345678-1234-1234-1234-123456789abc]] Report'));
 assert.ok(!isLocationWallShare('Good morning'));
 assert.ok(!isLocationWallShare('Please read this report'));
 assert.ok(!isLocationWallShare(null));
});
test('location hierarchy applies after pin/archive ordering; other inboxes unchanged',()=>{
 const source=read('src/app/(tabs)/messages.tsx');
 assert.match(source,/communityFilter === 'location' \? sortConnectLocationRooms\(organized\) : organized/);
 assert.match(source,/item.scope_type === 'LOCAL' && isLocationWallShare\(item.last_message\)/);
});

test('location cached history is filtered and secondary lookup is bounded',()=>{
 const thread=read('src/components/BuklodConnectThread.tsx');
 assert.match(thread,/isLocationRoom && isLocationWallShare\(item.body\)/);
 assert.match(thread,/8000, 'Connect scope history'/);
 assert.match(read('src/lib/buklodConnectMessageHistory.ts'),/1200, 'Connect sender display names'/);
 assert.match(read('src/app/connect/community/[scopeId].tsx'),/initialScopeType=\{scopeType \|\| undefined\}/);
});
test('backend candidate covers share targets, history RPCs, unread, and direct table access',()=>{
 const sql=read('scripts/db-reconcile/connect_location_message_only_20261203_candidate.sql');
 for(const f of ['buklod_internal_share_post_v2','buklod_internal_share_targets_v2','buklod_connect_scope_messages_page_v2','buklod_connect_scope_messages_v1','buklod_connect_community_rooms','buklod_connect_unread_count']) assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.'+f+'('));
 assert.match(sql,/ALTER POLICY buklod_connect_scope_messages_read/);
 assert.match(sql,/ALTER POLICY buklod_connect_scope_messages_insert/);
 assert.doesNotMatch(sql,/DELETE FROM public\.buklod_connect_scope_messages/i);
});
