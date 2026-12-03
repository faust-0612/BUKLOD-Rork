// Original Arena WebP files are animated 256x384 images, not Godot's converted PNG sheets.
import assert from 'node:assert/strict';
export function verifyArenaAnimatedWebp(b,label='Arena animation'){
 assert.ok(b.length>=30,label+': truncated WebP');
 assert.equal(b.toString('ascii',0,4),'RIFF',label);
 assert.equal(b.toString('ascii',8,12),'WEBP',label);
 assert.equal(b.readUInt32LE(4)+8,b.length,label+': RIFF size');
 let canvas=false,animation=false,frames=0,totalMs=0;
 for(let p=12;p<b.length;){
  assert.ok(p+8<=b.length,label+': truncated chunk');
  const kind=b.toString('ascii',p,p+4),n=b.readUInt32LE(p+4),start=p+8,end=start+n;
  assert.ok(end+(n%2)<=b.length,label+': invalid chunk size');
  if(kind==='VP8X'){
   assert.ok(!canvas&&n===10,label+': invalid canvas');
   assert.equal(b[start]&2,2,label+': animation flag');
   assert.equal(b.readUIntLE(start+4,3)+1,256,label+': canvas width');
   assert.equal(b.readUIntLE(start+7,3)+1,384,label+': canvas height');
   canvas=true;
  }else if(kind==='ANIM'){
   assert.ok(canvas&&!animation&&n===6,label+': invalid animation control');
   assert.equal(b.readUInt16LE(start+4),0,label+': must loop');
   animation=true;
  }else if(kind==='ANMF'){
   assert.ok(canvas&&animation&&n>16,label+': invalid frame');
   const x=b.readUIntLE(start,3)*2,y=b.readUIntLE(start+3,3)*2;
   const w=b.readUIntLE(start+6,3)+1,h=b.readUIntLE(start+9,3)+1;
   const duration=b.readUIntLE(start+12,3);
   assert.ok(x+w<=256&&y+h<=384,label+': frame outside canvas');
   assert.ok(duration>0&&duration<=1000,label+': invalid frame timing');
   frames++;totalMs+=duration;
  }
  p=end+(n%2);
 }
 assert.ok(canvas&&animation,label+': animated WebP required');
 assert.equal(frames,8,label+': frame count');
 return {frames,totalMs};
}
