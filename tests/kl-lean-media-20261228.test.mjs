import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const {signKlMedia}=await import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(read('src/lib/kabihasnang-ligaw/signKlMedia.ts'))));
test('chapter signing is one request for unique paths; denial stays denied',async()=>{
 const items=[{kind:'cover',placement:0,path:'a'},{kind:'illustration',placement:1,path:'b'},{kind:'illustration',placement:2,path:'a'}];
 let many=0,one=0;
 const result=await signKlMedia(items,{
  createSignedUrls:async(paths,seconds)=>{many++;assert.deepEqual(paths,['a','b']);assert.equal(seconds,3600);return {data:[{path:'a',signedUrl:'signed-a'},{path:'b',error:'denied'}],error:null};},
  createSignedUrl:async()=>{one++;throw Error('Unexpected fallback');},
 });
 assert.equal(many,1);assert.equal(one,0);
 assert.equal(result[0].url,'signed-a');assert.equal(result[1].error,'denied');assert.equal(result[2].url,'signed-a');
});
test('batch endpoint failure retains private single-path fallback',async()=>{
 let fallback=0;
 const result=await signKlMedia([{kind:'music',placement:0,path:'track'}],{
  createSignedUrls:async()=>({data:null,error:{message:'temporary'}}),
  createSignedUrl:async(path,seconds)=>{fallback++;assert.equal(path,'track');assert.equal(seconds,3600);return {data:{signedUrl:'private-url'},error:null};},
 });
 assert.equal(fallback,1);assert.equal(result[0].url,'private-url');
});

test('all chapter readers and admin preview use authorized batch signing; originals and approvals remain intact',()=>{
 for(const name of ['KlReaderScreen','KlDynamicLibrary','KlAdminPreview']){
  const s=read('src/components/kabihasnang-ligaw/'+name+'.tsx');
  assert.match(s,/await signKlMedia\([^,]+, supabase.storage.from\('kl-publishing'\)\)/);
 }
 const upload=read('src/components/kabihasnang-ligaw/KlAdminMediaUpload.tsx');
 assert.match(upload,/prepareLeanStillImage\(asset, LEAN_IMAGE_POLICY.kl\)/);
 assert.match(upload,/p_approved: false/);
 assert.match(upload,/type: 'audio\/\*'/);
 assert.match(upload,/await new File\(asset.uri\).bytes\(\)/);
 assert.match(upload,/kl_admin_media_save_v1/);
});
