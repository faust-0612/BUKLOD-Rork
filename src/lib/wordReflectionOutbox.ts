// Private Word answers never enter the plain-text AsyncStorage queue.
import * as SecureStore from 'expo-secure-store';
import { enqueueOfflineAction, getOfflineQueueSnapshot, type OfflineQueueItem } from '@/lib/offlineSyncQueue';
export const WORD_OUTBOX_KIND='word_reflection_new_v1';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type WordOutboxAnswers={reflection:string;application:string;privacy:'private'|'leader'|'group'|'church'};
function key(owner:string,id:string){
 if(!UUID.test(owner)||!UUID.test(id))throw new Error('Original account and Word required.');
 return 'buklod.word.outbox.v1.'+owner+'.'+id;
}
export async function getWordOutbox(owner:string,id:string):Promise<OfflineQueueItem|undefined>{
 return (await getOfflineQueueSnapshot()).items.find(x=>x.userId===owner&&x.kind===WORD_OUTBOX_KIND&&x.dedupeKey===id);
}
export async function readWordOutboxAnswers(owner:string,id:string):Promise<WordOutboxAnswers|null>{
 if(!await SecureStore.isAvailableAsync())return null;
 const raw=await SecureStore.getItemAsync(key(owner,id));
 if(!raw)return null;
 const a=JSON.parse(raw);
 if(typeof a?.reflection!=='string'||typeof a?.application!=='string'||!['private','leader','group','church'].includes(a?.privacy))return null;
 return a as WordOutboxAnswers;
}
export async function saveWordOutbox(owner:string,id:string,answers:WordOutboxAnswers){
 if(!await SecureStore.isAvailableAsync())throw new Error('Secure offline storage is unavailable. Keep this form open until connected.');
 const existing=await getWordOutbox(owner,id);
 if(existing)throw new Error('This Word already has a saved submission awaiting verification.');
 await SecureStore.setItemAsync(key(owner,id),JSON.stringify(answers));
 // Do not claim queued unless both the encrypted text and queue reference are persisted.
 return enqueueOfflineAction({kind:WORD_OUTBOX_KIND,userId:owner,dedupeKey:id,payload:{devotionalId:id}});
}
export async function clearWordOutboxAnswers(owner:string,id:string){
 if(await SecureStore.isAvailableAsync())await SecureStore.deleteItemAsync(key(owner,id));
}
