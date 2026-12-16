import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {archive,validate,verify} from '../scripts/lean-music-archive.mjs';

const data=Buffer.from('synthetic audio');
const expected={tracks:1,links:1,total:data.length};
const fixture={catalog:[{id:'track',is_active:false,audio_path:'library/admin/sample.mp3'}],
  links:[{post_id:'post',music_track_id:'track'}],
  objects:[{name:'library/admin/sample.mp3',bytes:data.length,etag:createHash('md5').update(data).digest('hex')}]};
async function directory(t){
  const root=await mkdtemp(join(tmpdir(),'archive-fixture-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  return join(root,'encrypted');
}
test('encrypted archive restores exact bytes and rejects a wrong key or tamper',async t=>{
  const dir=await directory(t),key=randomBytes(32);
  const receipt=await archive(dir,key,fixture,async()=>data,async()=>fixture,expected);
  assert.deepEqual(await verify(dir,key,expected),receipt);
  await assert.rejects(verify(dir,randomBytes(32),expected));
  const file=join(dir,'track-0.bin');
  const bytes=await readFile(file);
  assert.equal(bytes.includes(data),false);
  bytes[bytes.length-1]^=1;
  await writeFile(file,bytes);
  await assert.rejects(verify(dir,key,expected));
});
test('missing references, changed sources, wrong content and unexpected counts fail closed',async t=>{
  assert.throws(()=>validate(fixture));
  assert.throws(()=>validate({...fixture,links:[{post_id:'post',music_track_id:'missing'}]},expected));
  const key=randomBytes(32);
  await assert.rejects(archive(await directory(t),key,fixture,async()=>data,async()=>({...fixture,links:[]}),expected));
  await assert.rejects(archive(await directory(t),key,fixture,async()=>Buffer.alloc(data.length),async()=>fixture,expected));
});
