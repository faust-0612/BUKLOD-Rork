import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const moduleOf=async source=>import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(source)));
test('quick-note requests batch within one viewer and preserve deduplication',async()=>{
 const source=read('src/components/ProfileAvatar.tsx');let calls=0,viewer='viewer-a';
 globalThis.__noteMock={auth:{getSession:async()=>({data:{session:{user:{id:viewer}}}})},from:()=>({select:()=>({in:async(_col,ids)=>{calls++;return {data:ids.map(user_id=>({user_id,quick_note:user_id})),error:null};}})})};
 try{
  const body=source.slice(source.indexOf('const STATUS_NOTE_TTL_MS'),source.indexOf('type ProfileAvatarProps'));
  const {readQuickNote}=await moduleOf('const supabase=globalThis.__noteMock; const repairMojibakeText=(s)=>s;\n'+body+'\nexport {readQuickNote};');
  assert.deepEqual(await Promise.all([readQuickNote('viewer-a','one'),readQuickNote('viewer-a','two'),readQuickNote('viewer-a','one')]),['one','two','one']);
  assert.equal(calls,1);
  const stale=readQuickNote('viewer-a','new');viewer='viewer-b';
  assert.equal(await stale,'');assert.equal(calls,1);
 }finally{delete globalThis.__noteMock;}
});
test('profile uploads preserve the existing owner-scoped paths and immediate avatar refresh',()=>{
 const profile=read('src/app/(tabs)/me.tsx');
 assert.match(profile,/prepareLeanStillImage\(result.assets\[0\], LEAN_IMAGE_POLICY.avatar, true\)/);
 assert.match(profile,/prepareLeanStillImage\(asset, LEAN_IMAGE_POLICY.cover, true\)/);
 assert.match(profile,/\$\{profile.id\}\/avatar\.jpg/);
 assert.match(profile,/\$\{profile.id\}\/cover\.jpg/);
 assert.match(profile,/publishBuklodLiveAvatar\(\{ userId: profile.id, url: avatarUrl \}\)/);
 assert.match(profile,/\$\{publicData.publicUrl\}\?v=\$\{Date.now\(\)\}/);
 const avatar=read('src/components/ProfileAvatar.tsx');
 assert.match(avatar,/current !== viewerId/);
 assert.match(avatar,/stillCurrent/);
 assert.match(avatar,/select\('user_id, quick_note, quick_note_expires_at'\)/);
 assert.match(avatar,/cached.expiresAt > Date.now\(\)/);
});
