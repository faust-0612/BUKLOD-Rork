// Run only in the authorized DEV checkout. Input is a locally extracted admin ZIP.
// Validate all files before modifying repository assets. Original release files remain untouched.
import { readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, renameSync, statSync } from 'node:fs';
import { resolve, join, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const root=resolve(process.cwd()), source=resolve(process.argv[2]??'');
if(!process.argv[2]||!existsSync(join(source,'music-release.json')))throw Error('Usage: node scripts/import-ef-magaj-release.mjs <extracted-admin-ZIP-folder>');
const manifestFile=join(root,'assets/music/ef-magaj/manifest.json'),catalogFile=join(root,'src/data/efMagajMusic.ts');
const manifest=JSON.parse(readFileSync(manifestFile,'utf8'));
const input=JSON.parse(readFileSync(join(source,'music-release.json'),'utf8'));
if(input.version!==1||!Array.isArray(input.tracks)||input.tracks.length<1||input.tracks.length>10)throw Error('Invalid release manifest');
const ids=new Set(manifest.tracks.map(t=>t.id));const entries=[];let total=0;
for(const t of input.tracks){
 if(typeof t.id!=='string'||!/^ef-[a-f0-9-]{36}$/.test(t.id)||ids.has(t.id)||!new RegExp('^'+t.id+'\\.(mp3|m4a|aac|wav|ogg)$').test(t.file)||basename(t.file)!==t.file)throw Error('Duplicate or invalid song identity');
 if(typeof t.title!=='string'||!t.title.trim()||t.title.length>160||typeof t.artist!=='string'||t.artist.length>160||typeof t.description!=='string'||t.description.length>500||typeof t.cover!=='string')throw Error('Invalid display metadata');
 if(t.cover){if(!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(t.cover))throw Error('Invalid cover');const b=Buffer.from(t.cover.slice(23),'base64');if(b.length>32768||b[0]!==255||b[1]!==216||b[2]!==255||b[b.length-2]!==255||b[b.length-1]!==217)throw Error('Invalid cover bytes');}
 const file=join(source,t.file),info=statSync(file);if(!info.isFile()||info.size!==t.bytes||info.size<1||info.size>25*1024*1024||(total+=info.size)>32*1024*1024)throw Error('Invalid source audio size');
 const dest=join(root,'assets/music/ef-magaj',t.id+'.m4a');if(existsSync(dest))throw Error('Destination already exists');ids.add(t.id);entries.push({...t,file,dest});
}
const temp=mkdtempSync(join(tmpdir(),'ef-magaj-release-'));const staged=[];
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
try{
 for(const t of entries){
  const out=join(temp,t.id+'.m4a');
  execFileSync('ffmpeg',['-nostdin','-v','error','-y','-i',t.file,'-map','0:a:0','-vn','-map_metadata','-1','-c:a','aac','-b:a','96k','-ac','2','-ar','44100','-movflags','+faststart',out]);
  execFileSync('ffmpeg',['-nostdin','-v','error','-xerror','-i',out,'-f','null','-']);
  const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','a:0','-show_entries','stream=codec_name,channels:format=duration','-of','json',out],{encoding:'utf8'}));
  const duration=Number(probe.format?.duration);if(probe.streams?.[0]?.codec_name!=='aac'||probe.streams[0].channels!==2||!Number.isFinite(duration)||duration<=0)throw Error('Audio validation failed');
  staged.push({out,dest:t.dest,record:{id:t.id,title:t.title.trim(),artist:t.artist.trim(),description:t.description.trim(),cover:t.cover,original_name:basename(t.file),original_bytes:t.bytes,original_sha256:hash(t.file),path:'assets/music/ef-magaj/'+t.id+'.m4a',bytes:statSync(out).size,sha256:hash(out),duration_seconds:duration,codec:'aac',channels:2}});
 }
 const next={...manifest,tracks:[...manifest.tracks,...staged.map(s=>s.record)]};
 // Generate literal static requires so Metro packages every song into the installed update.
 const lines=next.tracks.map(t=>`  { id: ${JSON.stringify(t.id)}, title: ${JSON.stringify(t.title)},${t.artist!==undefined?' artist: '+JSON.stringify(t.artist)+',':''}${t.description!==undefined?' description: '+JSON.stringify(t.description)+',':''}${t.cover?' cover: '+JSON.stringify(t.cover)+',':''} source: require('../../${t.path}') },`);
 const code=`// Offline EF MAGAJ MUSIC: release-packaged audio, no backend audio catalog.\nexport type EFMagajTrack = { id: string; title: string; source: number; artist?:string; description?:string; cover?:string };\nexport const EF_MAGAJ_TRACKS: readonly EFMagajTrack[] = [\n${lines.join('\n')}\n];\n`;
 // Copy files only after the entire batch passes decode checks.
 const created=[];const oldManifest=readFileSync(manifestFile);const oldCatalog=readFileSync(catalogFile);
 try{for(const s of staged){writeFileSync(s.dest,readFileSync(s.out),{flag:'wx'});created.push(s.dest);}writeFileSync(manifestFile,JSON.stringify(next,null,2)+'\n');writeFileSync(catalogFile,code);}
 catch(e){for(const p of created)rmSync(p,{force:true});writeFileSync(manifestFile,oldManifest);writeFileSync(catalogFile,oldCatalog);throw e;}
 console.log(`Prepared ${staged.length} verified AAC song(s) for DEV release; not published.`);
}finally{rmSync(temp,{recursive:true,force:true});}
