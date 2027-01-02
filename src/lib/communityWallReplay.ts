import { randomUUID } from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { decode, encode } from 'base64-arraybuffer';
import { supabase } from '@/lib/supabase';
import {
  OfflineQueueDeferredError, OfflineQueuePermanentError, registerOfflineQueueHandler,
  enqueueOfflineAction, type OfflineQueueItem,
} from '@/lib/offlineSyncQueue';
import { WALL_BYTES, WALL_TEXT_MAX_CHARS } from '@/lib/communityWallLean';
import { recordConfirmedCommunityComment } from '@/lib/buklodCommunityCommentAdCadence';
import { invalidateWallPages } from '@/lib/communityWallWarmup';

export const WALL_OUTBOX_KIND = 'community_wall_intent_v1';
export type WallPoll = { post_id: string; options: string[]; counts: number[]; my_vote: number | null };
export type WallAction = { scopeId?: string | null } & (
  | {kind:'post'; body:string; audience:'public'|'scope'|'group'|'local'; groupId?:string|null;
      churchId?:string|null; category:string; mentions:string[]; photoBytes?:number}
  | {kind:'comment'; postId:string; parentId:string|null; body:string; mentions:string[]}
  | {kind:'reaction'; postId:string; commentId?:string; before:string|null; desired:string|null}
  | {kind:'vote'; postId:string; before:number|null; desired:number; options:string[]}
);
export type WallJob = { owner: string; operation: string; action: WallAction };
export type WallAck = WallJob & { id:string; poll?:WallPoll; duplicate?:boolean };
const receipts = new Set<(ack:WallAck) => void>();
export function subscribeWallReceipts(onReceipt:(ack:WallAck)=>void) {
  receipts.add(onReceipt);
  return () => { receipts.delete(onReceipt); };
}
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
function photoKey(job: WallJob) { return '@buklod/wall-local-photo/v1/'+job.owner+'/'+job.operation; }
function photoPath(job: WallJob) {
  return (job.action.scopeId ? 'scope/'+job.action.scopeId+'/' : '') + job.owner+'/post-'+job.operation+'.jpg';
}
export function wallJob(item:OfflineQueueItem, owner:string, scopeId?:string|null):WallJob|null {
  const job = item.payload as WallJob | undefined;
  return item.kind === WALL_OUTBOX_KIND && item.userId === owner && !!owner && job?.owner === owner &&
    uuid.test(job.operation) && !!job.action && ['post','comment','reaction','vote'].includes(job.action.kind) &&
    (job.action.scopeId ?? null) === (scopeId ?? null) ? job : null;
}

export function readPoll(value:any, postId:string):WallPoll|null {
  if (!value || value.post_id!==postId || !Array.isArray(value.options) || !Array.isArray(value.counts) ||
      value.options.length < 2 || value.options.length > 8 || value.counts.length !== value.options.length ||
      value.options.some((v:unknown)=>typeof v!=='string'||!v.trim()||v.length>200) ||
      value.counts.some((n:unknown)=>typeof n!=='number'||!Number.isSafeInteger(n)||n<0) ||
      (value.my_vote !== null && (!Number.isInteger(value.my_vote)||value.my_vote<0||value.my_vote>=value.options.length))) return null;
  return value;
}

export async function queueWallAction(owner:string, action:WallAction, photo?:{uri:string;mimeType?:string}) {
  if (!uuid.test(owner) || (action.scopeId && !uuid.test(action.scopeId))) throw Error('Sign in again before saving.');
  if (action.kind==='post' && ((!photo && !action.body.trim()) || action.body.length>WALL_TEXT_MAX_CHARS)) {
    throw Error('Review your post length before saving.');
  }
  if (action.kind==='comment' && (!action.body.trim() || action.body.length>2000)) {
    throw Error('Comments need 1 to 2,000 characters.');
  }
  const job:WallJob = {owner, operation:randomUUID(),action};
  if (photo) {
    if (action.kind!=='post') throw Error('Only posts support offline photos.');
    const {prepareWallPhoto}=await import('@/lib/uploadCommunityVideoFile');
    const prepared=await prepareWallPhoto(photo.uri,photo.mimeType);
    const bytes=prepared.webBlob ? encode(await prepared.webBlob.arrayBuffer()) :
      await (await import('expo-file-system/legacy')).readAsStringAsync(prepared.uri,{encoding:'base64'});
    if (prepared.sizeBytes>WALL_BYTES || decode(bytes).byteLength!==prepared.sizeBytes) throw Error('Photo not saved.');
    // Store exactly one compressed copy outside the generic queue and cache
    // pruner. A retry can only use the original account and deterministic path.
    await AsyncStorage.setItem(photoKey(job),bytes);
    job.action={...action,photoBytes:prepared.sizeBytes};
  }
  const target = action.kind==='post' ? job.operation :
    action.kind==='reaction' ? action.commentId ?? action.postId : action.postId;
  try {
    return await enqueueOfflineAction({
      kind:WALL_OUTBOX_KIND, userId:owner, payload:job,
      dedupeKey:job.operation, orderingKey:'wall:'+action.kind+':'+target, maxAttempts:6,
    });
  } catch(error) {
    if (photo) await AsyncStorage.removeItem(photoKey(job)).catch(()=>undefined);
    throw error;
  }
}

async function verify(owner:string, active:()=>boolean) {
  if (!active() || (await supabase.auth.getSession()).data.session?.user.id!==owner || !active()) {
    throw new OfflineQueueDeferredError();
  }
}

export function registerCommunityWallReplay(ownerId?:string|null) {
  let mounted=true;
  const active=()=>mounted;
  const unregister=registerOfflineQueueHandler(WALL_OUTBOX_KIND, async item=>{
    if (!ownerId || item.userId!==ownerId) throw new OfflineQueueDeferredError();
    const job=wallJob(item,ownerId,(item.payload as WallJob)?.action?.scopeId);
    if (!job) throw new OfflineQueuePermanentError('Invalid saved Wall action.');
    const {owner,operation,action}=job;
    const submit=async()=>{
      await verify(owner,active);
      const abort = new AbortController();
      const timer = setTimeout(()=>abort.abort(),12000);
      try {
        const {data,error}=await (supabase as any).rpc('buklod_wall_apply_1384',{
          p_owner:owner,p_operation:operation,p_action:action,
        }).abortSignal(abort.signal);
        await verify(owner,active);
        if (error) {
          if (['42501','22023','22P02','23514','P0001'].includes(error.code)) {
            if(error.code==='42501')await invalidateWallPages(owner).catch(()=>undefined);
            throw new OfflineQueuePermanentError('Wall access or content changed. Review the saved action.');
          }
          throw Error('Waiting for the Wall server.');
        }
        if (data?.operation!==operation || data?.owner!==owner) throw Error('Unconfirmed Wall action.');
        return data;
      } finally { clearTimeout(timer); }
    };
    let ack=await submit();
    if (action.kind==='post' && action.photoBytes && ack.ack===false && ack.upload===photoPath(job)) {
      const saved=await AsyncStorage.getItem(photoKey(job));
      const bytes=saved ? decode(saved) : null;
      if (!bytes || bytes.byteLength!==action.photoBytes || bytes.byteLength>WALL_BYTES) {
        throw new OfflineQueuePermanentError('The saved Wall photo needs review.');
      }
      await verify(owner,active);
      const {error}=await supabase.storage.from('community-media').upload(photoPath(job),bytes,{
        upsert:false,contentType:'image/jpeg',
      });
      // Lost PUT response is safe. The next call verifies ownership, metadata
      // and size and asks for upload only if the object is still absent.
      if (error) throw Error('Wall photo upload not yet confirmed.');
      ack=await submit();
    }
    if (ack.ack!==true || ack.kind!==action.kind || !uuid.test(ack.id) ||
        (action.kind==='vote' && (ack.id!==action.postId || readPoll(ack.poll,action.postId)?.my_vote!==action.desired)) ||
        (action.kind==='reaction' && (ack.id!==(action.commentId??action.postId) || ack.reaction!==action.desired))) {
      throw Error('Waiting for a complete Wall receipt.');
    }
    if (action.kind==='post' && action.photoBytes) await AsyncStorage.removeItem(photoKey(job)).catch(()=>undefined);
    if (action.kind==='comment' && ack.duplicate===false) recordConfirmedCommunityComment(owner);
    if (mounted) for(const emit of receipts) {
      try {emit({...job,id:ack.id,poll:ack.poll,duplicate:ack.duplicate});} catch { /* no rollback after ACK */ }
    }
    return {serverAcknowledged:true as const};
  });
  return ()=>{ mounted=false; unregister(); };
}

export async function loadWallChoices(owner:string, postIds:string[]) {
  const ids=Array.from(new Set(postIds)).slice(0,50);
  if(!owner || !ids.length) return {data:[],error:null};
  const {data,error}=await (supabase as any).rpc('buklod_wall_choices_1384',{p_owner:owner,p_ids:ids});
  // Older backends keep the original RLS read for reactions. Never downgrade
  // on an access denial. Polls wait for the compatible server.
  if (error && ['PGRST202','42883'].includes(error.code)) {
    return supabase.from('reactions').select('post_id,reaction').eq('user_id',owner).in('post_id',ids);
  }
  return {data,error};
}
