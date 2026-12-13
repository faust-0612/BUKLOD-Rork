import { supabase } from '@/lib/supabase';
import { withBuklodTimeout } from '@/lib/buklodAsyncTimeout';
import { invalidateBuklodConnectUnreadCaches } from '@/lib/buklodR4RequestShield';
import { notifyConnectRead } from '@/lib/connectReadSync';
import { enqueueOfflineAction, OfflineQueueDeferredError, OfflineQueuePermanentError, type OfflineQueueItem } from '@/lib/offlineSyncQueue';
import { validConnectReadReceipt,connectReadReceiptDedupeKey,type ConnectReadReceipt } from '@/lib/connectReadReceiptIdentity.mjs';

export const CONNECT_READ_RECEIPT_KIND='connect_seen_message_v2';
type ReceiptStatus='confirmed'|'obsolete'|'ambiguous';
type ReceiptResult={data:{status:ReceiptStatus}|null;error:{message:string;code?:string}|null};
export async function requestConnectReadReceipt(receipt:ConnectReadReceipt):Promise<ReceiptResult>{
 if(!validConnectReadReceipt(receipt))return {data:null,error:{message:'Invalid read receipt',code:'22023'}};
 try{
  const result=await withBuklodTimeout<ReceiptResult>((supabase as any).rpc('buklod_connect_mark_seen_message_v2',{
   _expected_user:receipt.userId,_mode:receipt.mode,_container_id:receipt.containerId,_message_id:receipt.messageId
  }),8000,'Connect read receipt');
  if(result.error)return result;
  if(result.data?.status==='confirmed'){
   invalidateBuklodConnectUnreadCaches(receipt.mode);
   return result;
  }
  if(result.data?.status==='obsolete'||result.data?.status==='ambiguous')return result;
  return {data:null,error:{message:'Read receipt not confirmed'}};
 }catch{return {data:null,error:{message:'Read receipt deferred'}};}
}
export async function queueConnectReadReceipt(receipt:ConnectReadReceipt){
 if(!validConnectReadReceipt(receipt))return;
 // Deduplicate the exact immutable message, not a whole room. An older
 // in-flight replay cannot delete a newer offline read stored during it.
 await enqueueOfflineAction({kind:CONNECT_READ_RECEIPT_KIND,payload:receipt,userId:receipt.userId,
  dedupeKey:connectReadReceiptDedupeKey(receipt),maxAttempts:8});
}
export async function replayConnectReadReceipt(item:OfflineQueueItem,activeUserId:string){
 if(item.userId!==activeUserId)throw new OfflineQueueDeferredError();
 const receipt=item.payload;
 if(!validConnectReadReceipt(receipt)||receipt.userId!==item.userId)throw new OfflineQueuePermanentError('Invalid Connect read receipt.');
 const auth=await withBuklodTimeout(supabase.auth.getSession(),8000,'Connect read identity');
 if(auth.error||auth.data.session?.user.id!==activeUserId)throw new OfflineQueueDeferredError();
 const result=await requestConnectReadReceipt(receipt);
 if(result.error){
  if(['PGRST202','42883','42501'].includes(result.error.code??''))throw new OfflineQueueDeferredError('Waiting for authorized read receipt service.');
  throw Error(result.error.message);
 }
 // A deleted or timestamp-ambiguous target cannot safely advance a cursor.
 // It is not an acknowledgement and never emits a read signal.
 if(result.data?.status==='confirmed')notifyConnectRead(activeUserId);
}
