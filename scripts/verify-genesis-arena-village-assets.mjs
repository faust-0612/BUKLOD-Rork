// Verify exact existing Arena bytes, metadata and static import bindings. No asset writes.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const read=p=>readFileSync(path.join(root,p));
const manifest=JSON.parse(read('assets/season2/arena/generated-manifest.json'));
const meta=JSON.parse(read('godot/empire-arena/art/art_manifest.json'));
const src=read('src/features/season2/genesis/genesisArenaVillageAssets.generated.ts').toString();
const canonical=new Set('ace angel christian ellusur jawo lhen mitch niel phan quin trudice van vhen'.split(' '));
const selected=[...src.matchAll(/\{id:'([a-z]+)',idle:require\('\.\.\/\.\.\/\.\.\/\.\.\/(assets\/[^']+)'\),walk:require\('\.\.\/\.\.\/\.\.\/\.\.\/(assets\/[^']+)'\)\},/g)];
assert.ok(selected.length>0,'No existing Arena idle/walk pairs');
assert.equal((src.match(/require\(/g)||[]).length,selected.length*2,'Unexpected imported assets');
assert.equal(new Set(selected.map(x=>x[1])).size,selected.length,'Duplicate hero');
let bytes=0;
for(const [,id,idle,walk] of selected){
 assert.ok(canonical.has(id),'Unknown canonical hero '+id);
 for(const [action,file] of [['idle',idle],['walk',walk]]){
  const key=id+'_'+action,rows=manifest.assets.filter(a=>a.key==='fullbody:'+key);
  assert.equal(rows.length,1,'Missing or duplicate source manifest entry '+key);
  const a=rows[0],m=meta.assets['fullbody/'+key];
  assert.equal(a.status,'dev-baseline');assert.equal(a.kind,'fullbody');
  assert.equal(a.file,file);assert.equal(m.source,file);
  assert.match(file,new RegExp('^assets/season2/arena/generated/fullbody/'+key+'-[a-f0-9]{12}\\.webp$'));
  assert.deepEqual([m.columns,m.rows,m.frames,m.frame_width,m.frame_height,m.frame_ms],[4,2,8,256,384,125]);
  const b=read(file);assert.equal(b.length,a.bytes);assert.equal(createHash('sha256').update(b).digest('hex'),a.sha256);
  assert.equal(b.toString('ascii',0,4),'RIFF');assert.equal(b.toString('ascii',8,12),'WEBP');
  // Extended WebP header stores canvas dimensions and whether it is animated.
  if(b.toString('ascii',12,16)==='VP8X'){
   assert.equal(b.readUIntLE(24,3)+1,1024);assert.equal(b.readUIntLE(27,3)+1,768);
   assert.equal(b[20]&2,0,'Expected static sheet, not animated WebP');
  }else if(b.toString('ascii',12,16)==='VP8L'){
   assert.equal(b[20],0x2f);const bits=b.readUInt32LE(21);
   assert.equal((bits&0x3fff)+1,1024);assert.equal(((bits>>>14)&0x3fff)+1,768);
  }else if(b.toString('ascii',12,16)==='VP8 '){
   assert.equal(b.subarray(23,26).toString('hex'),'9d012a');
   assert.equal(b.readUInt16LE(26)&0x3fff,1024);assert.equal(b.readUInt16LE(28)&0x3fff,768);
  }else throw new Error('Unknown WebP canvas '+file);
  bytes+=b.length;
 }
}
assert.ok(bytes<=8*1024*1024,'Existing animation bundle exceeds budget');
console.log('GENESIS_ARENA_VILLAGE_ASSET_PASS heroes='+selected.length+' clips='+selected.length*2+' bytes='+bytes+' (existing 2D, not new directional 3D)');
