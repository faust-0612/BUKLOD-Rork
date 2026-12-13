import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const cloud=read('src/lib/smartDrawer/localStore.ts');
const sql=read('supabase/migrations/20261201144000_smart_drawer_private_cloud.sql');
test('owner-scoped cloud metadata and private assets',()=>{
 assert.match(sql,/primary key \(user_id,id\)/i);assert.match(sql,/enable row level security/i);
 assert.match(sql,/with check \(\(select auth.uid\(\)\)=user_id\)/i);
 assert.match(sql,/'buklod-personal-drawer','buklod-personal-drawer',false/);
 assert.match(cloud,/data.session\?\.user.id!==uid/);
});
test('migration preserves local records and honors cloud tombstones and revisions',()=>{
 assert.match(cloud,/if\(!existing.item\)continue/);
 assert.match(cloud,/pending.recoveryPending\|\|pending.cloudPath/);
 assert.match(cloud,/recoveryPending:true/);
 assert.match(cloud,/rows.some\(r=>r.item\?\.assets.some\(a=>a.recoveryPending\|\|!a.cloudPath\)\)/);
 assert.match(cloud,/\.eq\('revision',row.revision\)/);assert.match(cloud,/upsert:false/);
 assert.match(cloud,/item:null,revision:row.revision\+1/);
 assert.doesNotMatch(cloud,/legacy\.saveSmartDrawerItem\(/);
});
test('desktop import and visible migration warning',()=>{
 assert.match(read('src/app/drawer/import.tsx'),/Platform.OS === 'web' \|\|/);
 assert.match(read('src/app/drawer/index.tsx'),/getSmartDrawerMigrationWarning/);
 assert.match(read('src/app/drawer/item/[id].tsx'),/Linking.openURL\(fresh.uri\)/);
});

test('encrypted cloud backup reads owner-scoped attachments, not stale local URIs, and supports web',()=>{
 const backup=read('src/lib/smartDrawer/portableBackup.ts');
 const settings=read('src/app/drawer/settings.tsx');
 assert.match(cloud,/getSmartDrawerBackupSnapshot/);
 assert.match(cloud,/getSmartDrawerMigrationWarning\(uid\)\)throw/);
 assert.match(cloud,/a\.cloudPath!==path/);
 assert.match(cloud,/createSignedUrl\(path,120\)/);
 assert.match(cloud,/FileSystem\.deleteAsync\(temp/);
 assert.match(backup,/readSmartDrawerBackupAsset\(userId,item.id,asset\)/);
 assert.match(backup,/hasSmartDrawerRecord\(userId, row.note.id\)/);
 assert.match(backup,/id: row.note.id, revision: 0/);
 assert.match(backup,/await assertSmartDrawerBackupAccount\(userId\)/);
 assert.match(backup,/URL\.createObjectURL/);
 assert.match(backup,/await file\.text\(\)/);
 assert.match(settings,/window\.confirm/);
 assert.doesNotMatch(backup,/requireMobile\(/);
});

test('database enforces immutable identities, monotonic revisions and permanent tombstones',()=>{
 assert.match(sql,/NEW.revision<>OLD.revision\+1/);
 assert.match(sql,/OLD.item is null/);
 assert.match(sql,/NEW.id is distinct from OLD.id/);
 assert.match(sql,/NEW.item is null and OLD.item->>'status'<>'RECENTLY_REMOVED'/);
 assert.match(sql,/security invoker set search_path = ''/);
});

test('migration has a single transaction, paired trigger delimiter and exactly three bounded storage policies',()=>{
 assert.equal((sql.match(/^commit;$/gm)||[]).length,1);
 assert.equal((sql.match(/^begin;$/gm)||[]).length,1);
 assert.equal((sql.match(/\$drawer_revision\$/g)||[]).length,2);
 assert.equal((sql.match(/^create policy smart_drawer_asset_/gm)||[]).length,3);
 assert.equal((sql.match(/name ~ '\^\[a-zA-Z0-9_-\]/g)||[]).length,3);
 assert.doesNotMatch(sql.slice(sql.indexOf('create policy smart_drawer_asset_read')), /^\);$/m);
});

test('browser capture uses account-bound ephemeral handoff and stable note IDs',()=>{
 const capture=read('src/app/drawer/capture.tsx'),review=read('src/app/drawer/review.tsx'),quick=read('src/app/drawer/quick-note.tsx'),handoff=read('src/lib/smartDrawer/captureHandoff.ts');
 assert.match(capture,/putDrawerCapture\(user.id,uri/);
 assert.match(capture,/onCameraReady/);
 assert.match(capture,/Import File Instead/);
 assert.match(review,/getDrawerCapture\(user\?\.id/);
 assert.match(review,/Platform.OS==='web'\?'':String/);
 assert.match(handoff,/current\?\.owner===owner&&current.key===key/);
 assert.match(handoff,/expires:Date.now\(\)\+15\*60\*1000/);
 assert.match(quick,/id:draftId/);
 assert.match(review,/id:draftId/);
});

test('encrypted recovery repairs exact missing attachment IDs without overwriting existing cloud notes',()=>{
 const backup=read('src/lib/smartDrawer/portableBackup.ts');
 assert.match(cloud,/recoverSmartDrawerBackupAsset/);
 assert.match(cloud,/if\(!row\?\.item\)return false/);
 assert.match(cloud,/a\.cloudPath!==path\|\|a\.kind!==kind/);
 assert.match(backup,/id:asset.id,kind:asset.kind/);
 assert.match(backup,/asset.id&&await recoverSmartDrawerBackupAsset/);
 assert.match(backup,/recoveredAttachments/);
 assert.match(backup,/historicalExists/);
});

test('cloud import uses stable identities and account-safe list and detail boundaries',()=>{
 const imp=read('src/app/drawer/import.tsx'),list=read('src/app/drawer/index.tsx'),detail=read('src/app/drawer/item/[id].tsx');
 assert.match(imp,/id: picked.id,\s*revision: 0/);
 assert.match(imp,/ownerRef.current!==user.id/);
 assert.match(list,/activeAccount.current!==owner\|\|requestSeq.current!==request/);
 assert.match(list,/groupItems\(itemsAccount===user\?\.id\?items:\[\]\)/);
 assert.match(detail,/item.userId !== user\?\.id/);
 assert.match(detail,/Original needs recovery/);
});
