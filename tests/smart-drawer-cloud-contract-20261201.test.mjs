import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const cloud=read('src/lib/smartDrawer/localStore.ts');
const sql=read('supabase/migrations/20261201144000_smart_drawer_private_cloud.sql');
test('owner-scoped metadata and private storage',()=>{
 assert.match(sql,/primary key \(user_id,id\)/i);
 assert.match(sql,/enable row level security/i);
 assert.match(sql,/revoke all on public.buklod_smart_drawer_items from public,anon,authenticated/i);
 assert.match(sql,/with check \(\(select auth.uid\(\)\)=user_id\)/i);
 assert.match(sql,/'buklod-personal-drawer','buklod-personal-drawer',false/);
 assert.match(sql,/storage.foldername\(name\)\)\[1\]=\(select auth.uid\(\)\)::text/);
 assert.match(cloud,/data.session\?\.user.id!==uid/);
});
test('legacy data is retained, partial recovery explicit, tombstones protected',()=>{
 assert.match(cloud,/if\(!existing.item\)continue/);
 assert.match(cloud,/cloudPath:null,recoveryPending:true/);
 assert.match(cloud,/pending.recoveryPending/);
 assert.match(cloud,/\.eq\('revision',existing.revision\)/);
 assert.doesNotMatch(cloud,/legacy\.(saveSmartDrawerItem|permanentlyDeleteSmartDrawerItem)\(/);
});
test('cloud revision checks, idempotent creates and immutable files',()=>{
 assert.match(cloud,/\.eq\('revision',row.revision\)/);
 assert.match(cloud,/row&&draft.revision===undefined/);
 assert.match(cloud,/upsert:false/);
 assert.match(cloud,/item:null,revision:row.revision\+1/);
 assert.match(cloud,/reminderIds:\[\],syncState:'SYNCED'/);
 assert.match(cloud,/smart-drawer-upload/);
});
test('desktop import, account-scoped list/detail and signed PDF open',()=>{
 assert.match(read('src/app/drawer/import.tsx'),/Platform.OS === 'web' \|\|/);
 assert.match(read('src/app/drawer/index.tsx'),/itemsAccount===user\?\.id/);
 assert.match(read('src/app/drawer/item/[id].tsx'),/item.userId !== user\?\.id/);
 assert.match(read('src/app/drawer/item/[id].tsx'),/Linking.openURL\(fresh.uri\)/);
});
test('encrypted cloud backup and browser camera handoff',()=>{
 const backup=read('src/lib/smartDrawer/portableBackup.ts');
 assert.match(backup,/getSmartDrawerItem\(userId,summary.id\)/);
 assert.match(backup,/asset.recoveryPending/);
 assert.match(backup,/URL.createObjectURL/);
 assert.match(backup,/sourceAccountId !== userId/);
 assert.match(backup,/matches.length!==1\|\|siblings.length!==1/);
 const capture=read('src/app/drawer/capture.tsx');
 assert.match(capture,/putDrawerCapture\(user.id,uri/);
 assert.match(capture,/captureKey,/);
 assert.doesNotMatch(capture,/uri: photo.uri/);
});
