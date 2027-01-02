import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { supabase } from '@/lib/supabase';
import { getOfflineCache, setOfflineCache, removeOfflineCache } from '@/lib/offlineCache';
import { studentClasses } from './classroomRoles.mjs';
import {
  enqueueOfflineAction, getAccountRecoveryItems, registerOfflineQueueHandler,
  OfflineQueueDeferredError, OfflineQueuePermanentError, type OfflineQueueItem,
} from '@/lib/offlineSyncQueue';

const KIND = 'classroom_student_response_v1';
const LEASE = 3_600_000;
const key = (room: string) => 'student-activities:v1:' + room;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export type StudentTask = {
  id:string; updated_at:string; status:string; submission_types:string[];
  release_rule?:Record<string,unknown>|null; closes_at:string|null; due_at:string|null; available_from:string|null;
};
type Answer = {owner:string; room:string; task:string; revision:string; text:string; link:string};
type SavedAnswer = Answer & {operation:string};
const isOpen = (a:StudentTask, now=Date.now()) =>
  a?.status==='PUBLISHED' && uuid.test(a.id) && Number.isFinite(Date.parse(a.updated_at)) &&
  (!a.release_rule || Object.keys(a.release_rule).length===0) && Array.isArray(a.submission_types) &&
  (!a.available_from || Date.parse(a.available_from)<=now) &&
  (!a.closes_at || Date.parse(a.closes_at)>now) && (!a.due_at || Date.parse(a.due_at)>now);
export function forgetStudentTasks(owner:string,room:string) {
  return removeOfflineCache(key(room),owner);
}

// Cache only previously visible student work. Never cache grades, faculty
// tools, other people's replies, evidence, credentials or signed file URLs.
export async function saveStudentTasks<T extends StudentTask>(owner:string,room:string,rows:T[]) {
  const tasks = rows.filter(a=>isOpen(a) && !/https?:\/\/|(?:token|signature)=/i.test(JSON.stringify(a)))
    .slice(0,24);
  while (tasks.length && JSON.stringify(tasks).length>120000) tasks.pop();
  if (!tasks.length) return forgetStudentTasks(owner,room);
  await setOfflineCache(key(room),tasks,{userId:owner,ttlMs:LEASE});
}

export async function readStudentTasks<T extends StudentTask>(owner:string,room:string) {
  if (!uuid.test(owner)||!uuid.test(room)) return null;
  const [list,work] = await Promise.all([
    getOfflineCache<{classroom_id:string;role_key:string}[]>('classroom-student-list:v1',{userId:owner}),
    getOfflineCache<T[]>(key(room),{userId:owner}),
  ]);
  if (!list||!work||!Array.isArray(work.data)||
      !studentClasses(list.data).some(c=>c.classroom_id===room)) return null;
  const expires = Math.min(list.storedAt,work.storedAt)+LEASE;
  const tasks = work.data.filter(a=>isOpen(a));
  return tasks.length && expires>Date.now() ? {tasks,expires} : null;
}

const draftKey = (owner:string,room:string) => '@buklod/student-work/v1/'+owner+'/'+room;
let writes=Promise.resolve();
function serial<T>(task:()=>Promise<T>) {
  const operation=writes.then(task,task);
  writes=operation.then(()=>undefined,()=>undefined);
  return operation;
}
export async function readStudentDrafts(owner:string,room:string):Promise<Record<string,Answer>> {
  const raw=await AsyncStorage.getItem(draftKey(owner,room));
  const drafts:Record<string,Answer>=Object.create(null);
  if(raw) for(const value of Object.values(JSON.parse(raw)) as Answer[]) {
    if(value?.owner===owner && value.room===room && uuid.test(value.task)) drafts[value.task]=value;
  }
  return drafts;
}
export function saveStudentDraft(value:Answer) {
  return serial(async()=>{
    const {owner,room,task}=value;
    if(!uuid.test(owner)||!uuid.test(room)||!uuid.test(task)||value.text.length>8000||value.link.length>2048)
      throw Error('Check the response and link lengths.');
    const drafts=await readStudentDrafts(owner,room);
    drafts[task]=value;
    if(Object.keys(drafts).length>24 || JSON.stringify(drafts).length>140000)
      throw Error('Finish a saved activity before adding more drafts.');
    await AsyncStorage.setItem(draftKey(owner,room),JSON.stringify(drafts));
  });
}
export function clearStudentDraft(value:Answer) {
  return serial(async()=>{
    const {owner,room,task}=value;
    const drafts=await readStudentDrafts(owner,room);
    const saved=drafts[task];
    if(saved && saved.revision===value.revision && saved.text===value.text && saved.link===value.link) {
      delete drafts[task];
      await AsyncStorage.setItem(draftKey(owner,room),JSON.stringify(drafts));
    }
  });
}

export function pendingStudentAnswer(item:OfflineQueueItem,owner:string,room:string) {
  const row=item.payload as SavedAnswer;
  return item.kind===KIND && owner && item.userId===owner && row?.owner===owner &&
    row.room===room && uuid.test(row.task) ? row : null;
}

export async function queueStudentAnswer(value:Answer) {
  const {owner,room,task,text,link}=value;
  const authorized=await readStudentTasks(owner,room);
  const assignment=authorized?.tasks.find(a=>a.id===task && a.updated_at===value.revision);
  if(!assignment || (!text.trim() && !link.trim()) || text.length>8000 || link.length>2048 ||
     (text && !assignment.submission_types.includes('TEXT')) ||
     (link && (!assignment.submission_types.includes('LINK') || !/^https?:\/\/[^\s]+$/i.test(link))))
    throw Error('Check the assignment, deadline and allowed response types online.');
  return serial(async()=>{
    for(const item of await getAccountRecoveryItems(owner)){
      const prior=pendingStudentAnswer(item,owner,room);
      if(prior?.task===task){
        if(prior.text===text && prior.link===link && prior.revision===value.revision)return item;
        throw Error('A submission is still pending. Save edits as a draft.');
      }
    }
    const operation=randomUUID();
    return enqueueOfflineAction({kind:KIND,userId:owner,payload:{...value,operation},
      dedupeKey:operation,orderingKey:'classroom:'+room+':'+task,maxAttempts:6});
  });
}

type StudentReceipt = SavedAnswer & {attempt:number; submittedAt:string};
const receipts=new Set<(entry:StudentReceipt)=>void>();
export function subscribeStudentReceipt(listener:(entry:StudentReceipt)=>void){
  receipts.add(listener);
  return ()=>{receipts.delete(listener);};
}

export function registerStudentReplay(owner:string) {
  let active=true;
  const same=async()=> {
    if(!active || (await supabase.auth.getSession()).data.session?.user?.id!==owner || !active)
      throw new OfflineQueueDeferredError();
  };
  const unregister=registerOfflineQueueHandler(KIND,async item=>{
    if(!owner || item.userId!==owner)throw new OfflineQueueDeferredError();
    const a=pendingStudentAnswer(item,owner,(item.payload as SavedAnswer)?.room);
    if(!a||!uuid.test(a.room)||!uuid.test(a.operation))throw new OfflineQueuePermanentError('Check the saved activity.');
    await same();
    const abort=new AbortController();
    const timer=setTimeout(()=>abort.abort(),12000);
    try {
      const {data,error}=await (supabase as any).rpc('buklod_submit_saved_classwork_v1',{
        p_owner:owner,p_room:a.room,p_task:a.task,p_operation:a.operation,
        p_revision:a.revision,p_text:a.text,p_link:a.link,
      }).abortSignal(abort.signal);
      await same();
      if(error){
        if(['42501','22023','55000'].includes(error.code)){
          await forgetStudentTasks(owner,a.room);
          throw new OfflineQueuePermanentError('Access or activity changed. Review your saved work online.');
        }
        throw Error('Waiting for the Classroom server.');
      }
      if(data?.id!==a.operation||data.student!==owner||data.assignment!==a.task||
         data.classroom!==a.room||!Number.isFinite(Date.parse(data.submitted_at))||!Number.isSafeInteger(data.attempt)||data.attempt<1)
        throw Error('Waiting for a matching Classroom receipt.');
      await clearStudentDraft(a);
      await same();
      for (const listener of receipts) {
        try { listener({...a,attempt:data.attempt,submittedAt:data.submitted_at}); }
        catch { /* UI errors must never replay a confirmed submission. */ }
      }
      return {serverAcknowledged:true as const};
    }finally{clearTimeout(timer)}
  });
  return ()=>{active=false;unregister();};
}
