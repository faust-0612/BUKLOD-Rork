// Restore only the previously shipped public pack. Never compile a new Godot
// pack, access a database, change channels, or send credentials to the CDN.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,mkdirSync,mkdtempSync,openSync,closeSync,writeFileSync,renameSync,rmSync,statSync} from 'node:fs';
import {dirname,join} from 'node:path';
const target='assets/season2/genesis/ota/empire-arena.zip';
const runtime='2.0.6-genesis-godot-ota';
const channel='season2-genesis-library-206-preview';
const project='23dad7d0-389a-406e-8dec-08965dab85d8';
const approved='77059dc8169a078c857356f7b706aa22a3b488a6693ffbce64855b080ef42065';
const bytes=44115662;
const source=readFileSync('src/features/season2/genesis/godotPackManifest.generated.ts','utf8');
assert.equal(source.match(/sha256:\s*'([a-f0-9]{64})'/)?.[1],approved,'Approved pack manifest changed');
assert.equal(Number(source.match(/bytes:\s*(\d+)/)?.[1]),bytes,'Approved pack size changed');
const digest=Buffer.from(approved,'hex').toString('base64url');
function verify(p){
  assert.equal(statSync(p).size,bytes,'Godot pack size mismatch');
  assert.equal(createHash('sha256').update(readFileSync(p)).digest('hex'),approved,'Godot pack SHA-256 mismatch');
}
async function get(url,options,limitMs){
  let last;
  for(let i=0;i<2;i++){
    try{
      const res=await fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(limitMs)});
      if(res.ok)return res;
      await res.body?.cancel();
      last=new Error('HTTP '+res.status);
      if(res.status<500&&res.status!==429)break;
    }catch(e){last=e;}
  }
  throw new Error('Approved Expo asset retrieval failed: '+(last?.message??'unknown error'));
}
async function textBounded(res,limit){
  const parts=[];let n=0;
  for await(const chunk of res.body){n+=chunk.byteLength;assert.ok(n<=limit,'Manifest exceeds limit');parts.push(Buffer.from(chunk));}
  return Buffer.concat(parts).toString('utf8');
}
function parseManifest(text,type){
  if(type.includes('multipart/mixed')){
    const match=type.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
    assert.ok(match,'Missing manifest MIME boundary');
    const part=text.split('--'+(match[1]??match[2])).find(p=>/name="manifest"/i.test(p.split(/\r?\n\r?\n/,1)[0]));
    assert.ok(part,'Missing manifest MIME part');
    const sep=part.match(/\r?\n\r?\n/);
    assert.ok(sep,'Malformed manifest MIME part');
    return JSON.parse(part.slice(sep.index+sep[0].length).trim());
  }
  return JSON.parse(text);
}
async function restore(){
  if(existsSync(target)){verify(target);console.log('GENESIS_APPROVED_PACK_PRESENT bytes='+bytes);return;}
  const url=new URL('https://u.expo.dev/'+project);
  url.searchParams.set('runtime-version',runtime);
  url.searchParams.set('channel-name',channel);
  url.searchParams.set('platform','android');
  const res=await get(url,{headers:{accept:'application/expo+json, application/json, multipart/mixed','expo-protocol-version':'1','expo-platform':'android','expo-runtime-version':runtime,'expo-channel-name':channel}},45000);
  const manifest=parseManifest(await textBounded(res,16*1024*1024),res.headers.get('content-type')??'');
  assert.equal(manifest.runtimeVersion,runtime,'Unexpected runtime in staging manifest');
  assert.ok(Array.isArray(manifest.assets),'Staging manifest missing asset inventory');
  const matches=manifest.assets.filter(a=>a.hash===digest||a.hash===approved);
  assert.ok(matches.length>0,'Approved Godot pack hash absent from existing staging update');
  const asset=new URL(matches[0].url);
  assert.equal(asset.protocol,'https:');
  assert.equal(asset.hostname,'assets.eascdn.net','Unexpected asset CDN');
  assert.ok(!asset.username&&!asset.password&&!asset.port,'Unexpected asset URL credentials or port');
  mkdirSync(dirname(target),{recursive:true});
  const temp=mkdtempSync(join(dirname(target),'.restore-'));
  const file=join(temp,'approved.zip');
  try{
    const data=await get(asset,{},120000);
    const fd=openSync(file,'wx',0o600);
    let n=0;
    try{
      for await(const chunk of data.body){
        n+=chunk.byteLength;
        assert.ok(n<=bytes,'Approved asset exceeds expected size');
        writeFileSync(fd,chunk);
      }
    }finally{closeSync(fd);}
    verify(file);
    assert.ok(!existsSync(target),'Unexpected concurrent pack creation');
    renameSync(file,target);
    console.log('GENESIS_APPROVED_PACK_RESTORED bytes='+bytes+' sha256='+approved);
  }finally{rmSync(temp,{recursive:true,force:true});}
}
restore().catch(e=>{console.error('GENESIS_APPROVED_PACK_RECOVERY_BLOCKED: '+e.message);process.exitCode=1;});
