// Compatibility API. Cloud is authoritative; legacy device records are
// retained only for additive migration. No silent local-only save.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';
import { decode, encode } from 'base64-arraybuffer';
import { Platform } from 'react-native';
import { supabase } from '@/lib/supabase';
import * as legacy from './legacyStore';
import type { SmartDrawerAsset, SmartDrawerDraft, SmartDrawerItem, SmartDrawerItemStatus, SmartDrawerQuery, SmartDrawerSummary } from './types';

const TABLE='buklod_smart_drawer_items', BUCKET='buklod-personal-drawer', MAX_FILE=15*1024*1024;
type Row={user_id:string;id:string;revision:number;updated_at:string;item:SmartDrawerItem|null};
const migrationJobs=new Map<string,Promise<void>>();
const migrationWarnings=new Map<string,string>();
const lastAttempt=new Map<string,number>();
const pendingReads=new Map<string,Promise<SmartDrawerItem[]>>();
const reminderKey=(uid:string,id:string)=>'@buklod/drawer-device-reminders/'+uid+'/'+id;
const storage=()=>supabase.storage.from(BUCKET);
function segment(s:string){if(!/^[a-zA-Z0-9_-]{1,128}$/.test(s))throw new Error('Invalid Drawer identifier.');return s;}
async function assertAccount(uid:string){
 const {data,error}=await supabase.auth.getSession();
 if(error||!uid||data.session?.user.id!==uid)throw new Error('Sign in to your Drawer account again.');
}
function fail(error:unknown):never{
 const code=(error as {code?:string})?.code;
 throw new Error(code==='42P01'||code==='PGRST205'?'Online Drawer is not available yet. Existing local files have not been removed.':'Could not connect to your online Drawer. Check your connection and retry.');
}
async function readRow(uid:string,id:string):Promise<Row|null>{
 const {data,error}=await supabase.from(TABLE).select('user_id,id,revision,updated_at,item').eq('user_id',uid).eq('id',id).maybeSingle();
 if(error)fail(error);return data as Row|null;
}
async function readAll(uid:string):Promise<Row[]>{
 const out:Row[]=[];let after='';
 for(;;){
  let q=supabase.from(TABLE).select('user_id,id,revision,updated_at,item').eq('user_id',uid).not('item','is',null).order('id').limit(100);
  if(after)q=q.gt('id',after);
  const {data,error}=await q;if(error)fail(error);
  const rows=(data??[]) as Row[];out.push(...rows);if(rows.length<100)return out;after=rows[rows.length-1].id;
 }
}
function fromRow(row:Row):SmartDrawerItem|null{
 return row.item?{...row.item,id:row.id,userId:row.user_id,revision:row.revision,updatedAt:row.updated_at,syncState:'SYNCED',reminderIds:[]}:null;
}
async function bytesFor(a:SmartDrawerAsset):Promise<ArrayBuffer>{
 if(Platform.OS!=='web'&&a.uri.startsWith('file://')){
  const info=await FileSystem.getInfoAsync(a.uri);
  if(!info.exists||('size' in info&&info.size>MAX_FILE))throw new Error('Missing or oversized original attachment.');
  return decode(await FileSystem.readAsStringAsync(a.uri,{encoding:FileSystem.EncodingType.Base64}));
 }
 if(!/^(blob:|data:|file:|content:)/i.test(a.uri))throw new Error('Original attachment is unavailable on this device.');
 const response=await fetch(a.uri);if(!response.ok)throw new Error('Original attachment is unavailable.');
 return response.arrayBuffer();
}
async function upload(uid:string,id:string,a:SmartDrawerAsset):Promise<SmartDrawerAsset>{
 await assertAccount(uid);
 const path=segment(uid)+'/'+segment(id)+'/'+segment(a.id);
 if(a.cloudPath){if(a.cloudPath!==path)throw new Error('Invalid cloud attachment reference.');return {...a,uri:'',cloudPath:path,recoveryPending:false};}
 if(a.recoveryPending&&!a.uri)return {...a,uri:'',cloudPath:null};
 const bytes=await bytesFor(a);if(!bytes.byteLength||bytes.byteLength>MAX_FILE)throw new Error('Drawer attachment must be between 1 byte and 15 MB.');
 const {error}=await storage().upload(path,bytes,{contentType:a.mimeType||'application/octet-stream',upsert:false});
 if(error){
  const status=String((error as any).statusCode??(error as any).status??'');
  if(status!=='409'&&!/already exists|duplicate/i.test(error.message))fail(error);
  const check=await storage().createSignedUrl(path,60);if(check.error||!check.data?.signedUrl)fail(error);
 }
 return {...a,uri:'',cloudPath:path,recoveryPending:false};
}
async function payload(uid:string,item:SmartDrawerItem):Promise<SmartDrawerItem>{
 const assets:SmartDrawerAsset[]=[];for(const a of item.assets)assets.push(await upload(uid,item.id,a));
 return {...item,userId:uid,assets,reminderIds:[],syncState:'SYNCED'};
}
async function hydrate(item:SmartDrawerItem):Promise<SmartDrawerItem>{
 let reminderIds:string[]=[];
 try{const raw=await AsyncStorage.getItem(reminderKey(item.userId,item.id));const parsed=JSON.parse(raw??'[]');if(Array.isArray(parsed))reminderIds=parsed.filter(x=>typeof x==='string');}catch{}
 const assets:SmartDrawerAsset[]=[];
 for(const a of item.assets){
  if(a.recoveryPending&&!a.cloudPath){assets.push({...a,uri:''});continue;}
  if(!a.cloudPath||a.cloudPath!==item.userId+'/'+item.id+'/'+a.id){assets.push({...a,uri:''});continue;}
  const {data,error}=await storage().createSignedUrl(a.cloudPath,900);
  assets.push({...a,uri:error?'':data?.signedUrl??''});
 }
 return {...item,assets,reminderIds};
}
async function migrate(uid:string){
 await assertAccount(uid);
 const existing=migrationJobs.get(uid);if(existing)return existing;
 if(Date.now()-(lastAttempt.get(uid)??0)<60000)return;
 lastAttempt.set(uid,Date.now());
 const job=(async()=>{
  let failed=0;
  try{
   await legacy.initializeSmartDrawerStore();
   for(const view of ['for-you','archive','recently-removed']){
    for(let offset=0;;offset+=100){
     const page=await legacy.querySmartDrawerItems(uid,{view,limit:100,offset});
     for(const item of page){
      try{
       await assertAccount(uid);
       const existing=await readRow(uid,item.id);
       if(existing){
        // Tombstones and intentionally removed attachments are never resurrected.
        if(!existing.item)continue;
        const assets=[...existing.item.assets];let changed=false;
        for(let j=0;j<assets.length;j++){
         const pending=assets[j];if(!pending.recoveryPending||pending.cloudPath)continue;
         const original=item.assets.find(a=>a.id===pending.id);
         if(!original){failed++;continue;}
         try{assets[j]=await upload(uid,item.id,original);changed=true;}catch{failed++;}
        }
        if(changed){
         const revision=existing.revision+1,updated_at=new Date().toISOString();
         const next={...existing.item,assets,revision,updatedAt:updated_at,reminderIds:[]};
         const {data,error}=await supabase.from(TABLE).update({item:next,revision,updated_at}).eq('user_id',uid).eq('id',item.id).eq('revision',existing.revision).select('id').maybeSingle();
         if(error||!data)failed++;
        }
        continue;
       }
       // Even if a browser has lost its old blob, preserve the note metadata.
       // Never upload a stale local URI or pretend the missing file was saved.
       const assets:SmartDrawerAsset[]=[];
       for(const asset of item.assets){
        try{assets.push(await upload(uid,item.id,asset));}
        catch{failed++;assets.push({...asset,uri:'',cloudPath:null,recoveryPending:true});}
       }
       const data={...item,assets,reminderIds:[],syncState:'SYNCED'};
       await assertAccount(uid);
       const {error}=await supabase.from(TABLE).insert({user_id:uid,id:item.id,revision:1,item:data});
       if(error&&error.code!=='23505')throw error;
       if(item.reminderIds.length)await AsyncStorage.setItem(reminderKey(uid,item.id),JSON.stringify(item.reminderIds));
      }catch{failed++;}
     }
     if(page.length<100)break;
    }
   }
  }catch{failed++;}
  if(failed)migrationWarnings.set(uid,'Some older notes or attachments still need recovery. Keep your original browser/device data; open Drawer there again or restore an encrypted backup.');
  else migrationWarnings.delete(uid);
 })();
 migrationJobs.set(uid,job);await job;
 if(migrationWarnings.has(uid))migrationJobs.delete(uid);
}
export const getSmartDrawerMigrationWarning=(uid:string)=>migrationWarnings.get(uid)??'';
export async function initializeSmartDrawerStore(){/* Checked per authenticated account. */}
export async function getSmartDrawerItem(uid:string,id:string):Promise<SmartDrawerItem|null>{
 if(!uid||!id)return null;
 await migrate(uid);
 const row=await readRow(uid,id);
 await assertAccount(uid);
 const item=row&&fromRow(row);
 if(!item)return null;
 const ready=await hydrate(item);
 // The active account may have changed while private URLs were resolved.
 await assertAccount(uid);
 return ready;
}
export async function saveSmartDrawerItem(uid:string,draft:SmartDrawerDraft):Promise<SmartDrawerItem>{
 await migrate(uid);const id=segment(draft.id??Crypto.randomUUID());const row=await readRow(uid,id);
 if(row&&!row.item)throw new Error('This item was permanently removed.');
 if(row&&draft.revision!==undefined&&draft.revision!==row.revision)throw new Error('This note changed on another device. Reopen it before saving.');
 const previous=row&&fromRow(row),now=new Date().toISOString(),revision=(row?.revision??0)+1;
 const item:SmartDrawerItem={id,userId:uid,type:'QUICK_NOTE',title:'Untitled',body:'',extractedText:'',location:'',dueAt:null,eventAt:null,status:'ACTIVE',keepOnTop:false,reminderMuted:false,reminderIds:[],listItems:[],assets:[],createdAt:now,deletedAt:null,...previous,...draft,updatedAt:now,revision,syncState:'SYNCED'};
 item.id=id;item.userId=uid;item.createdAt=previous?.createdAt??draft.createdAt??now;
 const data=await payload(uid,item);
 await assertAccount(uid);
 const values={user_id:uid,id,revision,updated_at:now,item:data};
 const result=row?await supabase.from(TABLE).update(values).eq('user_id',uid).eq('id',id).eq('revision',row.revision).select('user_id,id,revision,updated_at,item').maybeSingle():await supabase.from(TABLE).insert(values).select('user_id,id,revision,updated_at,item').single();
 if(result.error)fail(result.error);if(!result.data)throw new Error('This note changed on another device. Reopen before saving.');
 pendingReads.delete(uid);
 if(draft.reminderIds!==undefined)await AsyncStorage.setItem(reminderKey(uid,id),JSON.stringify(draft.reminderIds)).catch(()=>undefined);
 const committed=fromRow(result.data as Row)!;
 return hydrate(committed).catch(()=>({...committed,assets:committed.assets.map(a=>({...a,uri:item.assets.find(x=>x.id===a.id)?.uri??''}))}));
}
async function allItems(uid:string):Promise<SmartDrawerItem[]>{
 await migrate(uid);
 const existing=pendingReads.get(uid);
 const job=existing??readAll(uid).then(rows=>rows.map(fromRow).filter((x):x is SmartDrawerItem=>x!==null));
 if(!existing)pendingReads.set(uid,job);
 try{
  const items=await job;
  // Check at delivery, including when a list and summary joined the same read.
  await assertAccount(uid);
  return items;
 }finally{
  if(!existing&&pendingReads.get(uid)===job)pendingReads.delete(uid);
 }
}
/** Backup must include every cloud record, not repeated offset slices of a moving list.
 * Stop rather than advertise a complete archive when legacy recovery has failed. */
export async function getSmartDrawerBackupSnapshot(uid:string):Promise<SmartDrawerItem[]>{
 await assertAccount(uid);
 await migrate(uid);
 if(getSmartDrawerMigrationWarning(uid))throw new Error('Older local files are not fully recovered. Keep this device and retry before exporting a complete backup.');
 const rows=await readAll(uid);
 await assertAccount(uid);
 if(rows.some(r=>r.item?.assets.some(a=>a.recoveryPending||!a.cloudPath)))throw new Error('Some cloud attachments still require recovery. A complete backup cannot be created yet.');
 return rows.map(fromRow).filter((x):x is SmartDrawerItem=>x!==null);
}
export const assertSmartDrawerBackupAccount = assertAccount;
/** Includes deletion tombstones, so an old archive cannot resurrect removed records. */
export async function hasSmartDrawerRecord(uid:string,id:string):Promise<boolean>{
 await migrate(uid);
 return !!(await readRow(uid,segment(id)));
}
/** Repair only the exact missing object named in existing cloud metadata.
 * Never update the note, guess from a filename, overwrite a live file or resurrect a tombstone. */
export async function recoverSmartDrawerBackupAsset(uid:string,id:string,assetId:string,kind:SmartDrawerAsset['kind'],name:string|null,mimeType:string|null,contentBase64:string):Promise<boolean>{
 await assertAccount(uid);
 await migrate(uid);
 const row=await readRow(uid,segment(id));
 if(!row?.item)return false;
 const a=row.item.assets.find(x=>x.id===assetId);
 const path=segment(uid)+'/'+segment(id)+'/'+segment(assetId);
 if(!a||a.cloudPath!==path||a.kind!==kind||(a.originalName??null)!==name||(a.mimeType??null)!==mimeType)return false;
 if(contentBase64.length>Math.ceil(MAX_FILE/3)*4)throw new Error('Backup attachment exceeds the Drawer limit.');
 const bytes=decode(contentBase64);
 if(!bytes.byteLength||bytes.byteLength>MAX_FILE)throw new Error('Invalid backup attachment size.');
 await assertAccount(uid);
 // Avoid uploading already-present originals. Insert-only is still the atomic
 // race guard if a second device restores the same object concurrently.
 const listing=await storage().list(segment(uid)+'/'+segment(id),{limit:100,search:assetId});
 if(listing.error)fail(listing.error);
 if(listing.data?.some(x=>x.name===assetId))return false;
 await assertAccount(uid);
 const {error}=await storage().upload(path,bytes,{contentType:a.mimeType||'application/octet-stream',upsert:false});
 if(error){
  const status=String((error as any).statusCode??(error as any).status??'');
  if(status==='409'||/already exists|duplicate/i.test(error.message))return false;
  fail(error);
 }
 await assertAccount(uid);
 const latest=await readRow(uid,id);
 // A concurrent note edit or tombstone wins; an unreferenced object is left
 // for the existing guarded garbage-collection process, not attached to another note.
 return !!latest?.item?.assets.some(x=>x.id===assetId&&x.cloudPath===path);
}
/** Download from the authenticated private bucket; never trust a persisted arbitrary URL. */
export async function readSmartDrawerBackupAsset(uid:string,id:string,a:SmartDrawerAsset):Promise<string>{
 await assertAccount(uid);
 const path=segment(uid)+'/'+segment(id)+'/'+segment(a.id);
 if(a.cloudPath!==path)throw new Error('Invalid or missing cloud attachment reference.');
 const {data,error}=await storage().createSignedUrl(path,120);
 if(error||!data?.signedUrl)fail(error);
 if(Platform.OS==='web'){
  const response=await fetch(data.signedUrl,{cache:'no-store'});
  if(!response.ok)throw new Error('Could not download original Drawer attachment.');
  const bytes=await response.arrayBuffer();
  if(!bytes.byteLength||bytes.byteLength>MAX_FILE)throw new Error('Missing or oversized Drawer attachment.');
  await assertAccount(uid);
  return encode(bytes);
 }
 if(!FileSystem.cacheDirectory)throw new Error('Temporary attachment storage is unavailable.');
 const temp=FileSystem.cacheDirectory+'drawer-backup-'+Crypto.randomUUID();
 try{
  const result=await FileSystem.downloadAsync(data.signedUrl,temp);
  if(result.status!==200)throw new Error('Could not download original Drawer attachment.');
  const info=await FileSystem.getInfoAsync(temp);
  if(!info.exists||!('size' in info)||!info.size||info.size>MAX_FILE)throw new Error('Missing or oversized Drawer attachment.');
  const encoded=await FileSystem.readAsStringAsync(temp,{encoding:FileSystem.EncodingType.Base64});
  await assertAccount(uid);
  return encoded;
 }finally{await FileSystem.deleteAsync(temp,{idempotent:true}).catch(()=>undefined);}
}
function filtered(items:SmartDrawerItem[],q:SmartDrawerQuery){
 const view=q.view||'for-you';
 return items.filter(i=>legacy.itemMatchesView(i,view)).filter(i=>!q.search||legacy.itemMatchesSearch(i,q.search)).sort((a,b)=>view==='for-you'?legacy.relevanceScore(b)-legacy.relevanceScore(a):Number(b.keepOnTop)-Number(a.keepOnTop)||Date.parse(b.updatedAt)-Date.parse(a.updatedAt));
}
export async function querySmartDrawerItems(uid:string,q:SmartDrawerQuery={}):Promise<SmartDrawerItem[]>{
 if(!uid)return [];const offset=Math.max(0,q.offset??0),limit=Math.max(1,Math.min(100,q.limit??50));return filtered(await allItems(uid),q).slice(offset,offset+limit);
}
export async function getSmartDrawerSummary(uid:string):Promise<SmartDrawerSummary>{
 if(!uid)return {forYou:[],dueSoon:0,overdue:0,activeLists:0,totalActive:0};
 const items=await allItems(uid),count=(view:string)=>items.filter(i=>legacy.itemMatchesView(i,view)).length;
 return {forYou:filtered(items,{view:'for-you'}).slice(0,4),dueSoon:count('due-soon'),overdue:count('overdue'),activeLists:count('lists'),totalActive:count('for-you')};
}
async function change(uid:string,id:string,patch:(i:SmartDrawerItem)=>SmartDrawerDraft){
 const item=await getSmartDrawerItem(uid,id);if(!item)throw new Error('Drawer item not found.');
 return saveSmartDrawerItem(uid,{...patch(item),id,revision:item.revision});
}
export const setSmartDrawerStatus=(uid:string,id:string,status:SmartDrawerItemStatus)=>change(uid,id,i=>({status,deletedAt:status==='RECENTLY_REMOVED'?new Date().toISOString():status==='ACTIVE'?null:i.deletedAt}));
export const setSmartDrawerKeepOnTop=(uid:string,id:string,keepOnTop:boolean)=>change(uid,id,()=>({keepOnTop}));
export const setSmartDrawerReminderMuted=(uid:string,id:string,reminderMuted:boolean)=>change(uid,id,()=>({reminderMuted}));
export const toggleSmartDrawerListEntry=(uid:string,id:string,listId:string)=>change(uid,id,i=>({listItems:i.listItems.map(e=>e.id===listId?{...e,done:!e.done}:e)}));
export async function setSmartDrawerReminderIds(uid:string,id:string,reminderIds:string[]){await assertAccount(uid);await AsyncStorage.setItem(reminderKey(uid,id),JSON.stringify(reminderIds));return getSmartDrawerItem(uid,id);}
export const listSmartDrawerPendingSync=(uid:string,limit=100)=>legacy.listSmartDrawerPendingSync(uid,limit);
export async function markSmartDrawerSynced(uid:string,id:string,_cloudUpdatedAt?:string|null){return getSmartDrawerItem(uid,id);}
export async function markSmartDrawerSyncError(uid:string,id:string){return getSmartDrawerItem(uid,id);}
export async function permanentlyDeleteSmartDrawerItem(uid:string,id:string){
 await migrate(uid);const row=await readRow(uid,id);if(!row?.item||row.item.status!=='RECENTLY_REMOVED')return false;
 const {data,error}=await supabase.from(TABLE).update({item:null,revision:row.revision+1,updated_at:new Date().toISOString()}).eq('user_id',uid).eq('id',id).eq('revision',row.revision).select('id').maybeSingle();
 if(error)fail(error);if(!data)return false;pendingReads.delete(uid);
 const keys=row.item.assets.map(a=>a.cloudPath).filter((p):p is string=>!!p&&p.startsWith(uid+'/'+id+'/'));
 if(keys.length)await storage().remove(keys).catch(()=>undefined);
 return true;
}
