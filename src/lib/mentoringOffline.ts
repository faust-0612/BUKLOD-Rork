import AsyncStorage from '@react-native-async-storage/async-storage';
import {decode} from 'base64-arraybuffer';
import * as Crypto from 'expo-crypto';
import {supabase} from '@/lib/supabase';
import {getOfflineCache, removeOfflineCache, setOfflineCache} from '@/lib/offlineCache';
import {
  enqueueOfflineAction, getAccountRecoveryItems, registerOfflineQueueHandler,
  OfflineQueueDeferredError, OfflineQueuePermanentError, type OfflineQueueItem,
} from '@/lib/offlineSyncQueue';
import {canAccessFormationLesson} from '@/lib/buklodFormationProgress';
import {
  buildGeneratedLessonQuestionContext, buildLessonReflectionContext,
  buildMentoringGeneratedQuestionContext, buildMentoringReflectionContext,
  isValidationAcceptable, validateBuklodResponse, pickGeneratedQuestions,
} from '@/lib/buklodAiResponseValidation';

export type Lesson={id:string;kind:'canonical'|'release';stage:number;title:string};
export type Learner={id:string;name:string;next_start:string|null};
export type Session={id:string;lesson_id?:string;lesson_kind?:Lesson['kind'];enrollment_id?:string|null;role:'mentor'|'mentee';lesson_title:string;started_at:string;ended_at:string|null;state:'active'|'ended_pending_evidence';join_code:string|null;checked_in_at:string|null;attendance_confirmed_at:string|null;attendance_count:number|null;deadline:string|null;evidence_submitted_at:string|null;checkpoint_at:string|null};
export type Context={can_teach:boolean;lessons:Lesson[];learners:Learner[];sessions:Session[]};
export type LocalSession = {
  owner:string; scope:string; requestId:string; lesson:Lesson; roster:string[]; venue:string;
  start:number; midpoint?:number; end?:number; summary:string; photo?:string;
  // The wall clock is for display and review only, never official duration.
  origin:string; monotonicStart:number; uncertain:boolean;
};
export type AnswerDraft = {
  kind:Lesson['kind']; lessonId:string; enrollmentId?:string|null; scope?:string; sessionId?:string;
  questions:string[]; answers:string[]; reflection:string; revision?:string|null;
};
type Report = {requestId:string; lessonId:string; roster:string[]; venue:string; summary:string; photo:string};
export type MentoringAction =
 | {op:'review'; session:LocalSession}
 | {op:'report'; report:Report}
 | {op:'answer'; answer:AnswerDraft}
 | {op:'confirm'|'checkpoint'|'attendance'; scope:string; sessionId:string}
 | {op:'evidence'; scope:string; sessionId:string; photo:string}
 | {op:'end'; scope:string; sessionId:string; summary:string; end:number};

export const mentoringKind='mentoring.v1';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hour=3600000;
const contextKey=(scope:string)=>'mentoring-context-v1:'+scope;
const releaseKey='mentoring-releases-v1';
const pending=(owner:string,name:string)=>'@buklod/mentoring-pending/v1/'+owner+'/'+name;
const processId=Crypto.randomUUID();
const mono=()=>globalThis.performance?.now?.() ?? NaN;
const stop=(reason:string):never=>{throw new OfflineQueuePermanentError(reason);};
function assertSessionTime(value:LocalSession,now:number){
  if(!Number.isFinite(value.start)||now<value.start)throw Error('Device time changed. Check the clock. Your draft is preserved.');
  const elapsed=mono()-value.monotonicStart;
  const uncertain=value.uncertain||value.origin!==processId||!Number.isFinite(elapsed)||Math.abs(now-value.start-elapsed)>60_000;
  return {...value,uncertain};
}
export function startLocalSession(owner:string,scope:string,ctx:Context,lesson:Lesson,roster:string[],venue:string,now=Date.now()):LocalSession{
  if(!owner||!scope||!ctx.can_teach||!ctx.lessons.some(l=>l.id===lesson.id&&l.kind===lesson.kind)
    ||!roster.length||roster.length>50||new Set(roster).size!==roster.length||venue.trim().length<4||venue.trim().length>200
    ||ctx.sessions.some(s=>s.state==='active')
    ||!roster.every(id=>id!==owner&&ctx.learners.some(l=>l.id===id&&(!l.next_start||Date.parse(l.next_start)<=now))))
    throw Error('Check authorized lesson, roster, lesson interval, venue and existing sessions.');
  return {owner,scope,requestId:Crypto.randomUUID(),lesson,roster,venue:venue.trim(),start:now,summary:'',
    origin:processId,monotonicStart:mono(),uncertain:false};
}
export function markLocalSession(value:LocalSession,step:'midpoint'|'end',now=Date.now()):LocalSession{
  const next=assertSessionTime(value,now);
  if(value.end||value.midpoint&&step==='midpoint')return value;
  if(now-value.start<600000)throw Error('The checkpoint opens after 10 minutes.');
  if(step==='midpoint')return {...next,midpoint:now};
  if(!value.midpoint||now-value.start<1200000||now-value.midpoint<300000)
    throw Error('Allow at least 20 minutes total and 5 minutes after your checkpoint.');
  if(value.summary.trim().length<20||value.summary.trim().length>2000)throw Error('Write a teaching summary of 20–2000 characters.');
  return {...next,end:now};
}

// Drafts and photos are outside the disposable cache. Serialize updates and
// only delete the exact revision acknowledged by the server.
let writing=Promise.resolve();
function persist(task:()=>Promise<void>){
  const result=writing.then(task,task);
  writing=result.catch(()=>undefined);
  return result;
}
const localKey=(owner:string,scope:string)=>pending(owner,'session/'+scope);
export async function readLocalSession(owner:string,scope:string):Promise<LocalSession|null>{
  await writing;
  const raw=await AsyncStorage.getItem(localKey(owner,scope));
  if(!raw)return null;
  const value=JSON.parse(raw) as LocalSession;
  if(value.owner!==owner||value.scope!==scope||!uuid.test(value.requestId))throw Error('Cannot read saved session. Data preserved.');
  return value;
}
export function saveLocalSession(value:LocalSession){
  return persist(async()=>{
    const key=localKey(value.owner,value.scope);
    const prior=await AsyncStorage.getItem(key);
    if(prior&&JSON.parse(prior).requestId!==value.requestId)throw Error('Another session is pending in this Cluster.');
    await AsyncStorage.setItem(key,JSON.stringify(value));
  });
}
const draftKey=(owner:string,answer:Pick<AnswerDraft,'kind'|'lessonId'|'sessionId'>)=>
  pending(owner,'answers/'+answer.kind+'/'+answer.lessonId+'/'+(answer.sessionId||'independent'));
export async function readAnswerDraft(owner:string,answer:Pick<AnswerDraft,'kind'|'lessonId'|'sessionId'>):Promise<AnswerDraft|null>{
  await writing;
  const raw=await AsyncStorage.getItem(draftKey(owner,answer));
  return raw?JSON.parse(raw):null;
}
export function saveAnswerDraft(owner:string,answer:AnswerDraft){
  return persist(async()=>{
    if(!owner||answer.answers.length!==4||[...answer.answers,answer.reflection].some(v=>v.length>5000))
      throw Error('Check the account and the length of each answer (up to 5000 characters).');
    const key=draftKey(owner,answer);
    if(!await AsyncStorage.getItem(key)&&(await AsyncStorage.getAllKeys()).filter(k=>k.startsWith(pending(owner,'answers/'))).length>=30)
      throw Error('Sync saved lessons before creating a new draft.');
    await AsyncStorage.setItem(key,JSON.stringify(answer));
  });
}
export function clearAnswerDraft(owner:string,answer:AnswerDraft){
  return persist(async()=>{
    const key=draftKey(owner,answer);
    if(await AsyncStorage.getItem(key)===JSON.stringify(answer))await AsyncStorage.removeItem(key);
  });
}
export async function savePrivateJpeg(owner:string,base64:string):Promise<string>{
  if(!owner||!base64?.startsWith('/9j/')||base64.length>700000)throw Error('Choose a smaller private JPEG photo.');
  const id=Crypto.randomUUID();
  await persist(async()=>{
    if((await AsyncStorage.getAllKeys()).filter(k=>k.startsWith(pending(owner,'jpeg/'))).length>=5)
      throw Error('Sync pending evidence before adding more photos.');
    await AsyncStorage.setItem(pending(owner,'jpeg/'+id),base64);
  });
  return id;
}
export async function forgetPrivateJpeg(owner:string,id:string){
  await AsyncStorage.removeItem(pending(owner,'jpeg/'+id));
}

export async function getMentoringCache<T>(userId:string,key:string){
  if(!userId)return null;
  const result=await getOfflineCache<T>(key,{userId});
  return result&&result.storedAt<=Date.now()&&Date.now()-result.storedAt<24*hour?result:null;
}
export const cachedMentoringContext=(owner:string,scope:string)=>getMentoringCache<Context>(owner,contextKey(scope));
export function revokeMentoringContext(owner:string,scope:string){
  return removeOfflineCache(contextKey(scope),owner);
}
export async function saveMentoringContext(owner:string,scope:string,ctx:Context){
  if(!uuid.test(scope)||!owner)return;
  const data={can_teach:ctx.can_teach===true,lessons:ctx.can_teach?ctx.lessons.slice(0,100):[],
    learners:ctx.can_teach?ctx.learners.slice(0,100):[],
    sessions:ctx.sessions.slice(0,50).map(s=>({...s,join_code:null}))};
  if(JSON.stringify(data).length>100000)return revokeMentoringContext(owner,scope);
  await setOfflineCache(contextKey(scope),data,{userId:owner,ttlMs:24*hour});
}
export const cachedReleases=<T>(owner:string)=>getMentoringCache<T[]>(owner,releaseKey);
export async function saveReleases(owner:string,rows:any[]){
  const data:any[]=[];
  for(const r of rows.slice(0,8)){
    const next={...r,audio_url:null};
    if(JSON.stringify([...data,next]).length<=100000)data.push(next);
  }
  await setOfflineCache(releaseKey,data,{userId:owner,ttlMs:24*hour});
}
async function sameOwner(owner:string,server=false){
  const auth=server?await supabase.auth.getUser():null;
  if(server&&(auth?.error||auth?.data.user?.id!==owner))throw new OfflineQueueDeferredError();
  if(!owner||(await supabase.auth.getSession()).data.session?.user?.id!==owner)throw new OfflineQueueDeferredError();
}
const warming=new Map<string,Promise<boolean>>();
export function warmMentoringOffline(userId:string,scopeId:string):Promise<boolean>{
  if(!uuid.test(scopeId)||!userId)return Promise.resolve(false);
  const key=userId+':'+scopeId;
  const running=warming.get(key);
  if(running)return running;
  const job=(async()=>{
    const saved=await cachedMentoringContext(userId,scopeId);
    if(saved&&Date.now()-saved.storedAt<hour)return true;
    await sameOwner(userId);
    const {data,error}=await (supabase as any).rpc('buklod_my_timed_mentoring_context_v2',{p_scope_id:scopeId});
    await sameOwner(userId);
    if(error||!Array.isArray(data?.sessions)||!Array.isArray(data?.lessons)||!Array.isArray(data?.learners)){
      if(error?.code==='42501')await revokeMentoringContext(userId,scopeId);
      return false;
    }
    await saveMentoringContext(userId,scopeId,data);
    const active=(data as Context).sessions.find(s=>s.lesson_id&&(s.role==='mentor'||s.checked_in_at));
    const pick=active?.lesson_id?{kind:active.lesson_kind,id:active.lesson_id}:data.lessons[0];
    if(pick?.kind==='canonical'){
      // Reuse authorized sequential checks. Never take roster membership alone as a lesson grant.
      const id=pick.id;
      const key='lesson-reading-v1:'+id;
      const grant=await canAccessFormationLesson(id);
      await sameOwner(userId);
      if(!grant?.allowed){
        if(grant?.allowed===false)await removeOfflineCache(key,userId);
        return true;
      }
      const local=await getOfflineCache<any>(key,{userId});
      if(local && local.data?.lesson?.id===id&&Date.now()-local.storedAt<hour)return true;
      const {data:lesson,error:readError}=await (supabase as any).from('learning_lessons')
        .select('id,title,track_id,lesson_number,content,reflection_question,scripture_reference,generated_questions_fil,generated_questions_en,content_hash,learning_tracks(id,formation_program,stage_code,status)')
        .eq('id',id).maybeSingle();
      await sameOwner(userId);
      if(!readError&&lesson?.learning_tracks?.status==='published'&&JSON.stringify(lesson).length<90000){
        // Mentors may only prepare a passed lesson; attendees require the exact checked-in lesson.
        if(data.lessons.some((l:Lesson)=>l.kind==='canonical'&&l.id===id)||active?.checked_in_at){
          await setOfflineCache(key,{lesson,track:lesson.learning_tracks,questions:[],formationLesson:null},
            {userId,ttlMs:24*hour});
        }
      }else if(!readError||readError.code==='42501')await removeOfflineCache(key,userId);
    }else{
      const r=await (supabase as any).rpc('get_my_mentoring_releases_v2').order('release_date',{ascending:false}).limit(4);
      await sameOwner(userId);
      if(!r.error&&Array.isArray(r.data))await saveReleases(userId,r.data);
      else if(r.error?.code==='42501')await removeOfflineCache(releaseKey,userId);
    }
    return !!(await cachedMentoringContext(userId,scopeId));
  })().finally(()=>warming.delete(key));
  warming.set(key,job);
  return job;
}

export function mentoringKey(a:MentoringAction):string{
  return a.op==='report'?a.report.requestId:a.op==='review'?a.session.requestId:
    a.op==='answer'?a.answer.sessionId||a.answer.lessonId:a.sessionId;
}
export function queueMentoring(owner:string,action:MentoringAction){
  const id=mentoringKey(action);
  if(!owner||!uuid.test(id))throw Error('Missing account or mentoring identity.');
  const orderingKey='mentoring:'+id;
  return enqueueOfflineAction({kind:mentoringKind,userId:owner,payload:action,orderingKey,
    dedupeKey:orderingKey+':'+action.op,maxAttempts:8});
}
export async function pendingMentoring(owner:string) {
  return (await getAccountRecoveryItems(owner)).filter(i=>i.kind===mentoringKind);
}
async function call(owner:string,name:string,args:Record<string,unknown>={}){
  await sameOwner(owner);
  const {data,error}=await (supabase as any).rpc(name,args);
  await sameOwner(owner);
  if(error){
    if(error.code==='42501'||error.code==='22023'||error.code==='55000'||error.code==='PGRST202'){
      if(args.p_scope_id)await revokeMentoringContext(owner,String(args.p_scope_id));
      stop('Access or authorization unavailable. Refresh your mentoring access to review this pending action.');
    }
    if(/window expired|version changed|superseded|different details/i.test(error.message))
      stop('The session expired or changed. Review your saved work.');
    throw Error('Mentoring receipt unavailable. Your work is still pending.');
  }
  return data;
}
async function upload(owner:string,session:string,photo:string){
  if(!uuid.test(session)||!uuid.test(photo))return stop('Missing private evidence identity.');
  const path=owner+'/'+session+'/'+photo+'.jpg';
  const key=pending(owner,'jpeg/'+photo);
  const bytes=await AsyncStorage.getItem(key);
  if(bytes===path)return path; // Durable Storage receipt while the attachment RPC retries.
  if(!bytes?.startsWith('/9j/'))return stop('Private photo missing. Reopen the report before retrying.');
  await sameOwner(owner);
  const {data,error}=await supabase.storage.from('buklod-mentoring-evidence')
    .upload(path,decode(bytes),{contentType:'image/jpeg',upsert:false});
  // After a lost response the same immutable path may already exist. Only
  // the actor-bound attachment RPC may confirm it. Never overwrite a photo.
  if(error&&String((error as any).statusCode)!=='409')throw Error('Photo upload pending.');
  if(!error&&data?.path!==path)throw Error('Storage receipt missing.');
  await sameOwner(owner);
  // Preserve bytes until the attachment, including after an ambiguous 409.
  if(!error)await AsyncStorage.setItem(key+':uploaded',path);
  return path;
}
async function uploadOnce(owner:string,session:string,photo:string){
  const path=owner+'/'+session+'/'+photo+'.jpg';
  const key=pending(owner,'jpeg/'+photo);
  return await AsyncStorage.getItem(key+':uploaded')===path?path:upload(owner,session,photo);
}
async function replayReport(owner:string,r:Report){
  const receipt=await call(owner,'report_my_mentor_teaching_with_details_r3',{
    p_lesson_id:r.lessonId,p_attendee_ids:r.roster,p_location:r.venue,p_notes:r.summary,p_request_key:r.requestId});
  const id=receipt?.session_id;
  if(!uuid.test(id))throw Error('Missing mentor report receipt.');
  if(receipt.already_recorded){
    const rows=await call(owner,'get_my_mentor_photo_tasks_r2');
    const row=rows?.find((x:any)=>x.session_id===id);
    if(!row||row.notes!==r.summary||row.location!==r.venue||
      JSON.stringify([...(row.attendee_ids??[])].sort())!==JSON.stringify([...r.roster].sort()))return stop('Conflicting mentor report. Review the server record.');
    if(row.has_photo&&row.photo_path===owner+'/'+id+'/'+r.photo+'.jpg')return;
    if(row.status!=='reported'||row.has_photo)return stop('Report already submitted with different evidence.');
  }
  const path=await uploadOnce(owner,id,r.photo);
  const ack=await call(owner,'attach_my_mentor_session_photo_r2',{p_session_id:id,p_photo_path:path});
  if(ack?.attached!==true||ack?.session_id!==id||ack?.status!=='pending_admin')throw Error('Private attachment receipt pending.');
}
async function replayReview(owner:string,s:LocalSession){
  if(s.owner!==owner||!s.end||!s.midpoint||!s.photo)return stop('Incomplete local session. Reopen your saved work.');
  const args={p_scope_id:s.scope,p_request_id:s.requestId,p_kind:s.lesson.kind,p_lesson_id:s.lesson.id,
    p_roster:s.roster,p_venue:s.venue,p_summary:s.summary.trim(),p_started:new Date(s.start).toISOString(),
    p_midpoint:new Date(s.midpoint).toISOString(),p_ended:new Date(s.end).toISOString(),
    p_uncertain:s.uncertain,p_photo:s.photo,p_consent:true};
  const send=()=>call(owner,'buklod_offline_mentoring_review_v1',args);
  const receipt=await send();
  if(!uuid.test(receipt?.session_id)||receipt.state!=='offline_review'||receipt.request_id!==s.requestId)
    throw Error('Private review receipt pending.');
  if(!receipt.attached){
    await uploadOnce(owner,receipt.session_id,s.photo);
    const ack=await send();
    if(ack?.session_id!==receipt.session_id||ack?.attached!==true||ack?.state!=='offline_review'||ack?.request_id!==s.requestId)
      throw Error('Private evidence confirmation pending.');
  }
  await persist(async()=>{
    const key=localKey(owner,s.scope);
    if(await AsyncStorage.getItem(key)===JSON.stringify(s))await AsyncStorage.removeItem(key);
  });
}
async function confirm(owner:string,sessionId:string){
  const result=await call(owner,'buklod_confirm_timed_mentoring_v1',{p_session_id:sessionId});
  if(result?.state!=='confirmation_received'||!result.confirmed_at)throw Error('Confirmation receipt pending.');
}
async function validate(owner:string,a:AnswerDraft,row:any){
  const current=pickGeneratedQuestions({fil:row.generated_questions_fil,en:row.generated_questions_en});
  if(current.length!==4||JSON.stringify(current)!==JSON.stringify(a.questions))
    return stop('The lesson changed. Reopen the latest questions before resubmitting.');
  const canonical={lessonId:a.lessonId,trackId:row.track_id,enrollmentId:a.enrollmentId,
    lessonTitle:row.title,scriptureReference:row.scripture_reference,aiValidationContext:row.ai_validation_context};
  const release={releaseId:a.lessonId,stageCode:row.stage_code,lessonTitle:row.title_fil,scriptureReference:row.scripture_reference};
  const contexts=current.map((questionText,index)=>a.kind==='canonical'?
    buildGeneratedLessonQuestionContext({...canonical,questionIndex:index+1,questionText}):
    buildMentoringGeneratedQuestionContext({...release,questionIndex:index+1,questionText}));
  contexts.push(a.kind==='canonical'?buildLessonReflectionContext({...canonical,
    questionText:row.reflection_question??'Write your personal reflection.'}):buildMentoringReflectionContext(release));
  for(const [i,questionContext] of contexts.entries()){
    await sameOwner(owner);
    const result=await validateBuklodResponse({questionContext,response:i===4?a.reflection:a.answers[i]});
    if(!isValidationAcceptable(result)||result.failOpen)
      return stop('Review your answers and reflection. No approval has been recorded.');
  }
}
async function replayAnswer(owner:string,a:AnswerDraft){
  if(a.answers.length!==4||a.answers.some(t=>t.trim().length<10)||a.reflection.trim().length<20)
    return stop('Incomplete lesson response.');
  let row:any,existing:any;
  if(a.kind==='release'){
    const response=await (supabase as any).rpc('get_my_mentoring_releases_v2').eq('release_id',a.lessonId).maybeSingle();
    if(response.error)throw Error('Release authorization pending.');
    row=existing=response.data;
    if(!row){
      await removeOfflineCache(releaseKey,owner);
      return stop('This release is no longer assigned.');
    }
  }else{
    const access=await canAccessFormationLesson(a.lessonId);
    if(!a.enrollmentId||!access?.allowed){
      if(access?.allowed===false)await removeOfflineCache('lesson-reading-v1:'+a.lessonId,owner);
      return stop('Current lesson access is required.');
    }
    const lesson=await (supabase as any).from('learning_lessons')
      .select('id,track_id,title,scripture_reference,generated_questions_fil,generated_questions_en,reflection_question,ai_validation_context')
      .eq('id',a.lessonId).single();
    const previous=await (supabase as any).from('learning_lesson_responses')
      .select('id,question_answers,reflection_text,submitted_at,enrollment_id')
      .eq('user_id',owner).eq('lesson_id',a.lessonId).maybeSingle();
    if(lesson.error||previous.error)throw Error('Lesson reconciliation pending.');
    row=lesson.data;existing=previous.data;
  }
  await sameOwner(owner);
  const matches=!!existing?.submitted_at&&JSON.stringify(existing.question_answers)===JSON.stringify(a.answers)
    &&existing.reflection_text===a.reflection&&(a.kind==='release'||existing.enrollment_id===a.enrollmentId);
  if(!matches){
    if((existing?.submitted_at??null)!==(a.revision??null)||['pending_admin','approved'].includes(existing?.submission_status))
      return stop('The server has another response. Review it before submitting changes.');
    if(a.sessionId){
      const access=await call(owner,'buklod_my_mentoring_assessment_access_v1',{p_scope:a.scope,p_kind:a.kind,p_lesson:a.lessonId});
      if(!access?.allowed||access.session_id!==a.sessionId||!access.enforced)
        throw Error('Waiting for official attendance, evidence and assessment access.');
    }
    await validate(owner,a,row);
    const result=await call(owner,'buklod_sync_mentoring_answer_v1',{p_owner:owner,p_scope:a.scope??null,
      p_session_id:a.sessionId??null,p_kind:a.kind,p_lesson_id:a.lessonId,p_enrollment_id:a.enrollmentId??null,
      p_expected:a.revision??null,p_answers:a.answers,p_reflection:a.reflection});
    if(!uuid.test(result?.response_id)||result?.lesson_id!==a.lessonId)throw Error('Lesson receipt pending.');
  }
  if(a.sessionId)await confirm(owner,a.sessionId);
  await clearAnswerDraft(owner,a);
  if(a.kind==='release')await removeOfflineCache(releaseKey,owner);
}
async function replay(item:OfflineQueueItem){
  const owner=item.userId;
  if(!owner)throw new OfflineQueueDeferredError();
  await sameOwner(owner,true);
  const a=item.payload as MentoringAction;
  let photo:string|undefined;
  switch(a.op){
    case 'review':await replayReview(owner,a.session);photo=a.session.photo;break;
    case 'report':await replayReport(owner,a.report);photo=a.report.photo;break;
    case 'answer':await replayAnswer(owner,a.answer);break;
    case 'confirm':await confirm(owner,a.sessionId);break;
    case 'evidence':{
      const path=await uploadOnce(owner,a.sessionId,a.photo);
      const ack=await call(owner,'buklod_attach_timed_mentoring_evidence_v1',{
        p_session_id:a.sessionId,p_path:path,p_consent:true});
      if(ack?.session_id!==a.sessionId||!ack.evidence_submitted_at||ack.state!=='pending_validation')
        throw Error('Attachment receipt pending.');
      photo=a.photo;break;
    }
    case 'end':case 'checkpoint':case 'attendance':{
      // Never replay a delayed End as though the user ended at reconnect.
      const name=a.op==='end'?'buklod_end_saved_mentoring_v1':a.op==='checkpoint'?
        'buklod_timed_mentoring_checkpoint_v1':'buklod_timed_mentee_attendance_v1';
      const result=await call(owner,name,{p_session_id:a.sessionId,
        ...(a.op==='end'?{p_summary:a.summary,p_ended:new Date(a.end).toISOString()}:{})});
      const stamp=a.op==='end'?'ended_at':a.op==='checkpoint'?'checkpoint_at':'attendance_confirmed_at';
      if(result?.session_id!==a.sessionId||!result[stamp])throw Error('Session action receipt pending.');
      break;
    }
    default:return stop('Unknown mentoring action.');
  }
  if(photo)await AsyncStorage.multiRemove([pending(owner,'jpeg/'+photo),pending(owner,'jpeg/'+photo)+':uploaded']);
  return {serverAcknowledged:true as const};
}
export function registerMentoringOfflineHandlers(){
  return registerOfflineQueueHandler(mentoringKind,replay);
}
