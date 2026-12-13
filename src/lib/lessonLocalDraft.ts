import * as SecureStore from 'expo-secure-store';
const ID=/^[a-f0-9-]{36}$/i;
export type LessonLocalDraft={answers:string[];reflection:string;contentHash:string};
function key(owner:string,enrollment:string,lesson:string){
 if(![owner,enrollment,lesson].every(x=>ID.test(x)))throw Error('Original lesson identity required.');
 return 'buklod.lesson.draft.v1.'+owner+'.'+enrollment+'.'+lesson;
}
export async function readLessonLocalDraft(owner:string,enrollment:string,lesson:string):Promise<LessonLocalDraft|null>{
 if(!await SecureStore.isAvailableAsync())return null;
 const raw=await SecureStore.getItemAsync(key(owner,enrollment,lesson));
 if(!raw)return null;
 const d=JSON.parse(raw);
 if(!Array.isArray(d?.answers)||d.answers.length!==4||d.answers.some((x:unknown)=>typeof x!=='string')||typeof d.reflection!=='string'||typeof d.contentHash!=='string')throw Error('Saved lesson draft requires recovery.');
 return d;
}
export async function saveLessonLocalDraft(owner:string,enrollment:string,lesson:string,draft:LessonLocalDraft){
 if(!await SecureStore.isAvailableAsync())throw Error('Secure local storage unavailable. Keep your answers open.');
 await SecureStore.setItemAsync(key(owner,enrollment,lesson),JSON.stringify(draft));
}
export async function clearLessonLocalDraft(owner:string,enrollment:string,lesson:string){
 if(await SecureStore.isAvailableAsync())await SecureStore.deleteItemAsync(key(owner,enrollment,lesson));
}
