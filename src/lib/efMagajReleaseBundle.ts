// Uncompressed ZIP for already-compressed audio. One bounded export, no third-party ZIP dependency.
export const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
export const MAX_BATCH_BYTES = 32 * 1024 * 1024;
export const MAX_BATCH_TRACKS = 10;
const CRC_TABLE=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);return c>>>0;});
function crc32(bytes:Uint8Array){let c=0xffffffff;for(const b of bytes)c=(c>>>8)^CRC_TABLE[(c^b)&255];return (c^0xffffffff)>>>0;}
const utf8=(s:string)=>new Uint8Array(Array.from(encodeURIComponent(s).replace(/%([0-9A-F]{2})/gi,(_,h)=>String.fromCharCode(parseInt(h,16))),c=>c.charCodeAt(0)));
export function createMusicReleaseZip(entries:readonly {name:string;bytes:Uint8Array}[]):Uint8Array {
  if(!entries.length||entries.length>MAX_BATCH_TRACKS+1)throw Error('Invalid release batch.');
  const names=new Set<string>();let size=22;
  const files=entries.map(e=>{
    if(!/^[a-z0-9][a-z0-9.-]{0,95}$/.test(e.name)||names.has(e.name)||e.bytes.length===0)throw Error('Invalid release entry.');
    names.add(e.name);const name=utf8(e.name);size+=76+name.length*2+e.bytes.length;return {...e,filename:name,crc:crc32(e.bytes)};
  });
  if(size>MAX_BATCH_BYTES+1024*1024)throw Error('Release batch exceeds 32 MiB. Export fewer songs.');
  const result=new Uint8Array(size);const dv=new DataView(result.buffer);let p=0;
  const u16=(n:number)=>{dv.setUint16(p,n,true);p+=2;};const u32=(n:number)=>{dv.setUint32(p,n,true);p+=4;};
  const put=(x:Uint8Array)=>{result.set(x,p);p+=x.length;};
  const offsets:number[]=[];
  for(const f of files){offsets.push(p);u32(0x04034b50);u16(20);u16(0x800);u16(0);u16(0);u16(33);u32(f.crc);u32(f.bytes.length);u32(f.bytes.length);u16(f.filename.length);u16(0);put(f.filename);put(f.bytes);}
  const start=p;
  files.forEach((f,i)=>{u32(0x02014b50);u16(20);u16(20);u16(0x800);u16(0);u16(0);u16(33);u32(f.crc);u32(f.bytes.length);u32(f.bytes.length);u16(f.filename.length);u16(0);u16(0);u16(0);u16(0);u32(0);u32(offsets[i]);put(f.filename);});
  const centralSize=p-start;u32(0x06054b50);u16(0);u16(0);u16(files.length);u16(files.length);u32(centralSize);u32(start);u16(0);
  if(p!==size)throw Error('Release package length mismatch.');
  return result;
}
export function musicReleaseManifestBytes(value:unknown){return utf8(JSON.stringify(value,null,2));}
export function releaseAudioExtension(name:string){const ext=name.toLowerCase().split('.').pop()||'';if(!['mp3','m4a','aac','wav','ogg'].includes(ext))throw Error('Choose MP3, M4A, AAC, WAV or OGG audio.');return ext;}
