/** Native private staging foundation; no network or automatic legacy replay. */
export const WALL_OUTBOX_MAX_VIDEO_BYTES=1073741824;
export const WALL_OUTBOX_MAX_TOTAL_BYTES=1610612736;
export const WALL_OUTBOX_STALE_MS=7*24*60*60*1000;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXT:Record<string,string>={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/heic':'heic','image/heif':'heif','image/avif':'avif','image/bmp':'bmp','video/mp4':'mp4','video/quicktime':'mov'};
type Input={uri:string;mimeType:string};
type Asset={mimeType:string;sizeBytes:number};
type Draft={body:string;category:string;mentionIds:string[];videoDurationSeconds?:number};
type Phase='preparing'|'ready'|'uncertain'|'confirmed';
type Job={version:1;operationId:string;createdAt:number;phase:Phase;draft:Draft;assets:Asset[]};
type Storage={read(key:string):Promise<string|null>;write(key:string,value:string):Promise<void>;remove(key:string):Promise<void>};
type Files={stat(uri:string):Promise<number|null>;mkdir(uri:string):Promise<void>;copy(from:string,to:string):Promise<void>;removeTree(uri:string):Promise<void>};
const validId=(value:unknown):value is string=>typeof value==='string'&&UUID.test(value);
const validMime=(value:unknown):value is string=>typeof value==='string'&&Object.prototype.hasOwnProperty.call(EXT,value);
const validSize=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0;
const phases=new Set<Phase>(['preparing','ready','uncertain','confirmed']);
function checkedDraft(value:unknown):Draft{
 const d=value as Partial<Draft>|null;
 if(!d||typeof d.body!=='string'||d.body.length>8000||typeof d.category!=='string'||!/^[a-z0-9_-]{1,64}$/i.test(d.category)||!Array.isArray(d.mentionIds)||d.mentionIds.length>100||!d.mentionIds.every(validId))throw Error('Invalid saved Wall draft.');
 if(d.videoDurationSeconds!==undefined&&(!Number.isSafeInteger(d.videoDurationSeconds)||d.videoDurationSeconds<=0||d.videoDurationSeconds>1800))throw Error('Invalid saved video duration.');
 return {body:d.body,category:d.category,mentionIds:[...d.mentionIds],...(d.videoDurationSeconds===undefined?{}:{videoDurationSeconds:d.videoDurationSeconds})};
}
function checkedAssets(value:unknown):Asset[]{
 if(!Array.isArray(value)||value.length>11)throw Error('Invalid saved media list.');
 const assets=value.map(a=>{
  if(!a||!validMime(a.mimeType)||!validSize(a.sizeBytes))throw Error('Invalid saved media.');
  return {mimeType:a.mimeType,sizeBytes:a.sizeBytes};
 });
 const videos=assets.filter(a=>a.mimeType.startsWith('video/'));
 if(videos.length>1||assets.length-videos.length>10||videos.some(a=>a.sizeBytes>WALL_OUTBOX_MAX_VIDEO_BYTES)||assets.reduce((sum,a)=>sum+a.sizeBytes,0)>WALL_OUTBOX_MAX_TOTAL_BYTES)throw Error('Saved media exceeds the staging limit.');
 return assets;
}
export function createWallOutboxStage(storage:Storage,files:Files,root:string,now:()=>number=Date.now){
 if(!/^file:\/\//i.test(root)||!root.endsWith('/'))throw Error('Private staging directory required.');
 const tails=new Map<string,Promise<unknown>>();
 const active=new Map<string,string>();
 function ownerKey(owner:string){
  if(!validId(owner))throw Error('Valid posting account required.');
  return 'buklod.wall.outbox.v1.'+owner.toLowerCase();
 }
 function directory(owner:string,operationId:string){
  if(!validId(owner)||!validId(operationId))throw Error('Invalid staging identity.');
  return root+owner.toLowerCase()+'/'+operationId.toLowerCase()+'/';
 }
 const assetUri=(owner:string,operationId:string,asset:Asset,index:number)=>directory(owner,operationId)+index+'.'+EXT[asset.mimeType];
 function serial<T>(key:string,work:()=>Promise<T>):Promise<T>{
  const next=(tails.get(key)??Promise.resolve()).catch(()=>undefined).then(work);
  const settled=next.catch(()=>undefined);tails.set(key,settled);
  void settled.finally(()=>{if(tails.get(key)===settled)tails.delete(key);});
  return next;
 }
 async function read(key:string):Promise<Job|null>{
  const raw=await storage.read(key);if(raw===null)return null;
  let j:Job;try{j=JSON.parse(raw);}catch{throw Error('Saved upload is unreadable.');}
  if(!j||j.version!==1||!validId(j.operationId)||!validSize(j.createdAt)||!phases.has(j.phase))throw Error('Saved upload is unreadable.');
  return {version:1,operationId:j.operationId,createdAt:j.createdAt,phase:j.phase,draft:checkedDraft(j.draft),assets:checkedAssets(j.assets)};
 }
 async function save(key:string,j:Job){const value=JSON.stringify(j);if(value.length>16000)throw Error('Saved upload metadata exceeds the secure storage limit.');await storage.write(key,value);}
 async function verify(owner:string,j:Job){
  for(let i=0;i<j.assets.length;i++)if(await files.stat(assetUri(owner,j.operationId,j.assets[i],i))!==j.assets[i].sizeBytes)throw Error('Staged media is missing or incomplete.');
 }
 function exact(j:Job|null,operationId:string){if(!j||j.operationId!==operationId)throw Error('Saved upload operation changed.');return j;}
 return {
  stage(owner:string,operationId:string,draft:Draft,inputs:Input[]){
   const key=ownerKey(owner);
   return serial(key,async()=>{
    if(!validId(operationId))throw Error('Invalid staging identity.');
    if(await read(key))throw Error('An earlier saved upload requires attention.');
    if(!Array.isArray(inputs)||inputs.length>11)throw Error('Too many media files.');
    const safeDraft=checkedDraft(draft);
    const assets:Asset[]=[];
    for(const input of inputs){
     if(!input||!validMime(input.mimeType)||typeof input.uri!=='string'||! /^(file|content):\/\//i.test(input.uri))throw Error('Unsupported local media.');
     const sizeBytes=await files.stat(input.uri);
     if(!validSize(sizeBytes))throw Error('Cannot determine local media size.');
     assets.push({mimeType:input.mimeType,sizeBytes});
    }
    checkedAssets(assets);
    if(assets.some(a=>a.mimeType.startsWith('video/'))!==(safeDraft.videoDurationSeconds!==undefined))throw Error('Saved video metadata is incomplete.');
    if(!assets.length&&!safeDraft.body.trim())throw Error('Nothing to save.');
    const job:Job={version:1,operationId,createdAt:now(),phase:'preparing',draft:safeDraft,assets};
    // A journal exists before any private copy. No source URI or signed URL is persisted.
    await save(key,job);
    try{
     if(assets.length)await files.mkdir(directory(owner,operationId));
     for(let i=0;i<assets.length;i++)await files.copy(inputs[i].uri,assetUri(owner,operationId,assets[i],i));
     await verify(owner,job);
     await save(key,{...job,phase:'ready'});
    }catch{
     // If cleanup fails keep preparing journal; never claim the draft was saved.
     try{await files.removeTree(directory(owner,operationId));await storage.remove(key);}catch{}
     throw Error('Could not stage local upload. Keep the original draft.');
    }
    return operationId;
   });
  },
  acquire(owner:string,operationId:string){
   const key=ownerKey(owner);return serial(key,async()=>{
    const j=exact(await read(key),operationId);
    if(j.phase!=='ready'||active.has(key))throw Error('Saved upload is already active or not ready.');
    active.set(key,operationId);
   });
  },
  release(owner:string,operationId:string){
   const key=ownerKey(owner);if(active.get(key)===operationId)active.delete(key);
  },
  discardIdle(owner:string,operationId:string){
   const key=ownerKey(owner);return serial(key,async()=>{
    if(active.has(key))throw Error('Saved upload is active.');
    const j=exact(await read(key),operationId);
    if(j.phase==='uncertain')throw Error('Resolve server status before discarding.');
    await files.removeTree(directory(owner,j.operationId));await storage.remove(key);
   });
  },
  acknowledgeUncertain(owner:string,operationId:string){
   const key=ownerKey(owner);return serial(key,async()=>{
    if(active.has(key))throw Error('Saved upload is active.');
    const j=exact(await read(key),operationId);
    if(j.phase!=='uncertain')throw Error('Saved upload state changed.');
    await files.removeTree(directory(owner,j.operationId));await storage.remove(key);
   });
  },
  inspect(owner:string){
   const key=ownerKey(owner);return serial(key,async()=>{
    const j=await read(key);if(!j)return null;
    return {...j,stale:now()-j.createdAt>WALL_OUTBOX_STALE_MS};
   });
  },
  restore(owner:string,operationId:string){
   const key=ownerKey(owner);return serial(key,async()=>{
    const j=exact(await read(key),operationId);
    if(j.phase!=='ready')throw Error('Only a pre-submit saved draft can be restored.');
    if(j.assets.some(a=>a.mimeType.startsWith('video/'))!==(j.draft.videoDurationSeconds!==undefined))throw Error('Saved video metadata is incomplete.');
    await verify(owner,j);
    return {draft:j.draft,assets:j.assets.map((asset,index)=>({...asset,uri:assetUri(owner,j.operationId,asset,index)}))};
   });
  },
  markUncertain(owner:string,operationId:string){
   const key=ownerKey(owner);return serial(key,async()=>{
    const j=exact(await read(key),operationId);
    if(j.phase!=='ready')throw Error('Saved upload is not ready.');
    await verify(owner,j);
    await save(key,{...j,phase:'uncertain'});
   });
  },
  markConfirmed(owner:string,operationId:string){
   const key=ownerKey(owner);return serial(key,async()=>{
    const j=exact(await read(key),operationId);
    if(j.phase!=='uncertain')throw Error('No submitted operation to confirm.');
    await save(key,{...j,phase:'confirmed'});
   });
  },
  discard(owner:string,operationId:string){
   const key=ownerKey(owner);return serial(key,async()=>{
    const j=exact(await read(key),operationId);
    if(j.phase==='uncertain')throw Error('Resolve server status before discarding.');
    await files.removeTree(directory(owner,j.operationId));
    await storage.remove(key);
   });
  },
 };
}
