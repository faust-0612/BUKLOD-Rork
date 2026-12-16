// Run from repo root on a private archive runner with Node 22+.
// Supply BUKLOD_ARCHIVE_KEY (independently backed-up random 32 bytes in hex),
// BUKLOD_ARCHIVE_DIR (new absolute directory outside checkout), and
// SUPABASE_SERVICE_ROLE_KEY through the secret environment. Never log them.
// node scripts/lean-music-archive.mjs export
// node scripts/lean-music-archive.mjs verify  (offline on an independent copy)
// No remote writes, deletion, public URLs, or plaintext files.
import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto';
import {mkdir,readFile,realpath,writeFile} from 'node:fs/promises';
import {basename,dirname,isAbsolute,join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const bucket='buklod-music-library';
const project='https://yhanxndaqbmuzbdqlblu.supabase.co';
const target={tracks:253,links:25,total:685392467};
const digest=(data,algorithm='sha256')=>createHash(algorithm).update(data).digest('hex');
const check=(ok)=>assert.ok(ok,'Archive integrity check failed');
export function validate(snapshot,expected=target) {
  const {catalog,links,objects}=snapshot;
  check(catalog.length===expected.tracks && objects.length===expected.tracks && links.length===expected.links);
  const paths=new Set(catalog.map(t=>t.audio_path));
  const ids=new Set(catalog.map(t=>t.id));
  check(paths.size===expected.tracks && ids.size===expected.tracks && catalog.every(t=>t.id && t.is_active===false));
  check(links.every(l=>l.post_id && ids.has(l.music_track_id)) && new Set(links.map(l=>l.post_id)).size===links.length);
  let total=0;
  for(const o of objects){
    check(paths.delete(o.name) && o.name.split('/').every(part=>part && part!=='.' && part!=='..' && !part.includes('\\')));
    check(Number.isSafeInteger(o.bytes) && o.bytes>0 && /^[a-f0-9]{32}$/.test(o.etag));
    total+=o.bytes;
  }
  check(total===expected.total);
}

function seal(key,label,data){
  const nonce=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',key,nonce);
  cipher.setAAD(Buffer.from(label));
  const body=Buffer.concat([cipher.update(data),cipher.final()]);
  return Buffer.concat([nonce,cipher.getAuthTag(),body]);
}
function open(key,label,data){
  const cipher=createDecipheriv('aes-256-gcm',key,data.subarray(0,12));
  cipher.setAAD(Buffer.from(label));
  cipher.setAuthTag(data.subarray(12,28));
  return Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]);
}
function store(dir,key,label,data){
  return writeFile(join(dir,label),seal(key,label,data),{flag:'wx',mode:0o600});
}
function filename(i){return 'track-'+i+'.bin';}
export async function archive(dir,key,snapshot,download,confirm,expected=target){
  validate(snapshot,expected);
  await mkdir(dir,{mode:0o700});
  const objects=[];
  for(const [i,o] of snapshot.objects.entries()){
    const data=await download(o.name);
    check(data.length===o.bytes && digest(data,'md5')===o.etag);
    await store(dir,key,filename(i),data);
    objects.push({...o,sha256:digest(data)});
  }
  check(JSON.stringify(snapshot)===JSON.stringify(await confirm()));
  await store(dir,key,'manifest.bin',Buffer.from(JSON.stringify({...snapshot,objects})));
  return verify(dir,key,expected);
}
export async function verify(dir,key,expected=target){
  const restore=async label=>open(key,label,await readFile(join(dir,label)));
  const raw=await restore('manifest.bin');
  const manifest=JSON.parse(raw);
  validate(manifest,expected);
  for(const [i,o] of manifest.objects.entries()){
    const data=await restore(filename(i));
    check(data.length===o.bytes && digest(data)===o.sha256 && digest(data,'md5')===o.etag);
  }
  return {...expected,manifestSHA256:digest(raw)};
}

async function main(){
  const {BUKLOD_ARCHIVE_KEY:hex,BUKLOD_ARCHIVE_DIR:dir,SUPABASE_SERVICE_ROLE_KEY:secret}=process.env;
  check(/^[a-f0-9]{64}$/i.test(hex||'') && dir && isAbsolute(dir));
  const key=Buffer.from(hex,'hex');
  if(process.argv[2]==='verify')return verify(dir,key);
  check(process.argv[2]==='export' && secret);
  const root=await realpath(join(dirname(fileURLToPath(import.meta.url)),'..'));
  const out=join(await realpath(dirname(dir)),basename(dir));
  check(out!==root && !out.startsWith(root+sep));
  async function request(path,body){
    const headers={apikey:secret,'Content-Type':'application/json'};
    if(!secret.startsWith('sb_secret_'))headers.Authorization='Bearer '+secret;
    const response=await fetch(project+path,{method:body?'POST':'GET',headers,redirect:'error',
      signal:AbortSignal.timeout(60000),body:body?JSON.stringify(body):undefined});
    if(!response.ok)throw Error('Private API HTTP '+response.status);
    return response;
  }
  async function snapshot(){
    const catalog=await (await request('/rest/v1/buklod_music_library?select=*&order=id.asc')).json();
    const links=await (await request('/rest/v1/buklod_post_creatives?select=*&music_track_id=not.is.null&order=post_id.asc')).json();
    const objects=[];
    const prefixes=[''];
    while(prefixes.length){
      const prefix=prefixes.pop();
      const rows=await (await request('/storage/v1/object/list/'+bucket,{prefix,limit:1000,offset:0,sortBy:{column:'name',order:'asc'}})).json();
      check(rows.length<1000);
      for(const row of rows){
        const name=prefix+row.name;
        if(!row.id){check(name.length<512);prefixes.push(name+'/');continue;}
        objects.push({name,bytes:Number(row.metadata.size),etag:String(row.metadata.eTag).replaceAll('"',''),id:row.id,updated_at:row.updated_at});
      }
    }
    return {catalog,links,objects};
  }
  return archive(out,key,await snapshot(),async name=>{
    const res=await request('/storage/v1/object/authenticated/'+bucket+'/'+name.split('/').map(encodeURIComponent).join('/'));
    return Buffer.from(await res.arrayBuffer());
  },snapshot);
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  main().then(result=>console.log(JSON.stringify(result))).catch(()=>{
    console.error('Archive incomplete. Check private runner configuration, source stability and integrity. Preserve all originals.');
    process.exitCode=1;
  });
}
