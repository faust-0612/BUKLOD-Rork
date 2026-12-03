import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('location candidate covers discovery, authorization and unread counts without dropping active membership',()=>{
 const sql=read('scripts/db-reconcile/connect_all_location_rooms_20261203_candidate.sql');
 for(const name of ['buklod_connect_can_use_scope_room','buklod_connect_community_rooms','buklod_connect_unread_count'])assert.ok(sql.includes('FUNCTION public.'+name+'('));
 assert.equal((sql.match(/OR s.scope_type='LOCAL'/g)||[]).length,3);
 assert.equal((sql.match(/membership_status='ACTIVE'/g)||[]).length,3);
 assert.doesNotMatch(sql,/='BARANGAY'/);
 assert.match(sql,/m.user_id=\(SELECT auth.uid\(\)\)/);
 assert.match(sql,/m.user_id=a.user_id/);
 assert.match(sql,/sm.user_id=a.user_id/);
});
test('location subtitle follows exact geographic level rather than assuming barangay',()=>{
 assert.match(read('src/app/connect/community/[scopeId].tsx'),/geoLevel === 'MUNICIPALITY_CITY'/);
 assert.match(read('src/components/BuklodConnectThread.tsx'),/d\?\.geo_level === 'MUNICIPALITY_CITY'/);
 assert.match(read('src/app/(tabs)/messages.tsx'),/geoLevel: item\?\.geo_level/);
});
