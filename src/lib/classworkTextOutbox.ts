import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import {enqueueOfflineAction,getOfflineQueueSnapshot} from '@/lib/offlineSyncQueue';
export const CLASSWORK_OUTBOX_KIND='classwork_text_submit_v1';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type ClassworkDraft={classroomId:string;assignmentId:string;requestId:string;text:string;link:string};
function key(owner:string,assignment:string){
 if(!UUID.test(owner)||!UUID.test(assignment))throw Error('Original account and assignment required.');
 return 'buklod.classwork.draft.v1.'+owner+'.'+assignment;
}
export async function loadClassworkDraft(owner:string,assignment:string):Promise<ClassworkDraft|null>{
 if(!await SecureStore.isAvailableAsync())return null;
 const raw=await SecureStore.getItemAsync(key(owner,assignment));
 if(!raw)return null;
 const d=JSON.parse(raw);
 if(d?.assignmentId!==assignment||!UUID.test(d.classroomId)||!UUID.test(d.requestId)||typeof d.text!=='string'||typeof d.link!=='string')throw Error('Saved activity needs recovery.');
 return d;
}
export async function queueClassworkText(owner:string,classroomId:string,assignmentId:string,text:string,link:string){
 if(!await SecureStore.isAvailableAsync())throw Error('Secure offline storage unavailable. Keep your answers open.');
 if(!UUID.test(classroomId))throw Error('Classroom required.');
 const existing=(await getOfflineQueueSnapshot()).items.find(x=>x.userId===owner&&x.kind===CLASSWORK_OUTBOX_KIND&&x.dedupeKey===assignmentId);
 if(existing)throw Error('This activity already has a pending submission.');
 const prior=await loadClassworkDraft(owner,assignmentId);
 const draft={classroomId,assignmentId,requestId:prior?.requestId??Crypto.randomUUID(),text,link};
 await SecureStore.setItemAsync(key(owner,assignmentId),JSON.stringify(draft));
 return enqueueOfflineAction({kind:CLASSWORK_OUTBOX_KIND,userId:owner,dedupeKey:assignmentId,payload:{classroomId,assignmentId,requestId:draft.requestId}});
}
export async function clearClassworkDraft(owner:string,assignmentId:string){
 if(await SecureStore.isAvailableAsync())await SecureStore.deleteItemAsync(key(owner,assignmentId));
}
