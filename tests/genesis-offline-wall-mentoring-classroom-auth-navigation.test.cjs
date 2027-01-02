const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {stripTypeScriptTypes}=require('node:module');
const fs=require('node:fs');
const read=f=>fs.readFileSync(f,'utf8');
// Load the real queue and handlers without an Expo runtime. Only storage,
// account state, clock and the transport are test doubles.
function load(path,env,names) {
  const code=stripTypeScriptTypes(read('src/lib/'+path+'.ts'))
    .replace(/^import [\s\S]*? from '[^']+';\s*$/gm,'').replace(/^export /gm,'');
  return new Function(...Object.keys(env),code+'\nreturn {'+names+'};')(...Object.values(env));
}
const user=randomUUID(), room=randomUUID(), task=randomUUID(), other=randomUUID();
const now=Date.now();
const assignment={id:task,title:'Saved task',updated_at:new Date(now-8000).toISOString(),
  status:'PUBLISHED',submission_types:['TEXT','LINK'],due_at:new Date(now+1200000).toISOString()};
const answer={owner:user,room,task,revision:assignment.updated_at,text:'My work',link:''};
function setup(){
  const state={id:user,time:now,db:new Map(),cache:new Map(),calls:[],request:()=>({data:null})};
  const AsyncStorage={
    async getItem(k){return state.db.get(k)??null;},async setItem(k,v){state.db.set(k,v);},
    async removeItem(k){state.db.delete(k);},async multiRemove(keys){for(const key of keys)state.db.delete(key);}
  };
  const supabase={auth:{getUser:async()=>({data:{user:{id:state.id}}}),getSession:async()=>({data:{session:{user:{id:state.id}}}})},
    rpc(name,args){
      state.calls.push({name,args});
      const result=Promise.resolve(state.request(name,args));
      result.abortSignal=()=>result;
      return result;
    }};
  const env={AsyncStorage,supabase,Crypto:{randomUUID},randomUUID,WALL_TEXT_MAX_CHARS:24000,
    Date:class extends Date{static now(){return state.time;}},
    studentClasses:require('../src/lib/education/classroomRoles.mjs').studentClasses,
    getOfflineCache:async(k,o)=>state.cache.get(o.userId+'/'+k)??null,
    setOfflineCache:async(k,data,o)=>state.cache.set(o.userId+'/'+k,{data,storedAt:state.time}),
    removeOfflineCache:async(k,owner)=>state.cache.delete(owner+'/'+k),
    invalidateWallPages:async()=>{state.revoked=true;}};
  state.boot=()=>{
    const q=load('offlineSyncQueue',env,'registerOfflineQueueHandler,enqueueOfflineAction,getAccountRecoveryItems,retryStoppedAction,OfflineQueueDeferredError,OfflineQueuePermanentError,drainOfflineQueue,subscribeOfflineQueue');
    const deps={...env,...q};
    const classroom=load('education/classroomOffline',deps,'saveStudentTasks,readStudentTasks,saveStudentDraft,readStudentDrafts,queueStudentAnswer,registerStudentReplay,subscribeStudentReceipt');
    const wall=load('communityWallReplay',deps,'queueWallAction,registerCommunityWallReplay');
    const mentor=load('mentoringOffline',deps,'queueMentoring,registerMentoringOfflineHandlers,startLocalSession,markLocalSession,saveLocalSession,readLocalSession');
    classroom.registerStudentReplay(user);wall.registerCommunityWallReplay(user);mentor.registerMentoringOfflineHandlers();
    return {...q,...classroom,...wall,...mentor,drain:()=>q.drainOfflineQueue({userId:user,concurrency:1})};
  };
  state.enroll=()=>env.setOfflineCache('classroom-student-list:v1',[{classroom_id:room,role_key:'STUDENT',status:'ACTIVE'}],{userId:user});
  return state;
}
test('Classroom survives restart and mismatched ACK without duplicate attempts or discarded edits',async()=>{
  const s=setup();let app=s.boot();
  await app.saveStudentTasks(user,room,[assignment]);
  await assert.rejects(app.queueStudentAnswer(answer));
  await s.enroll();
  await app.saveStudentDraft(answer);
  const [a,b]=await Promise.all([app.queueStudentAnswer(answer),app.queueStudentAnswer(answer)]);
  assert.equal(a.id,b.id);
  await assert.rejects(app.queueStudentAnswer({...answer,text:'edit'}));
  await app.saveStudentDraft({...answer,text:'new draft'});
  app=s.boot();
  s.id=other;
  await app.drain();
  assert.equal(s.calls.length,0);
  assert.equal(await app.readStudentTasks(other,room),null);
  assert.deepEqual(Object.keys(await app.readStudentDrafts(other,room)),[]);
  s.id=user;
  const receipt={id:a.payload.operation,submitted_at:new Date(now).toISOString(),student:user,classroom:room,assignment:task,attempt:1};
  let confirmed=0;
  app.subscribeStudentReceipt(()=>{confirmed++;});
  s.request=()=>({data:{...receipt,student:other}});
  assert.equal((await app.drain()).pendingCount,1);
  assert.equal(confirmed,0);
  s.time+=3000;s.request=()=>({data:receipt});
  assert.equal((await app.drain()).pendingCount,0);
  assert.equal(confirmed,1);
  assert.equal(s.calls[0].args.p_operation,s.calls[1].args.p_operation);
  assert.equal((await app.readStudentDrafts(user,room))[task].text,'new draft');
});
test('Classroom hides deadline, gated and expired data, stops on revocation and retains the response',async()=>{
  const s=setup(),app=s.boot();await s.enroll();
  await app.saveStudentTasks(user,room,[{...assignment,release_rule:{cohort:'private'}},{...assignment,due_at:new Date(now).toISOString()}]);
  assert.equal(await app.readStudentTasks(user,room),null);
  await app.saveStudentTasks(user,room,[assignment]);
  await app.queueStudentAnswer(answer);
  s.request=()=>({error:{code:'42501'}});
  const result=await app.drain();
  assert.equal(result.items[0].nextAttemptAt,Number.MAX_SAFE_INTEGER);
  assert.equal(result.items[0].payload.text,answer.text);
  assert.equal(await app.readStudentTasks(user,room),null);
  await app.saveStudentTasks(user,room,[{...assignment,due_at:null}]);
  s.time+=3600001;
  assert.equal(await app.readStudentTasks(user,room),null);
  await app.drain();assert.equal(s.calls.length,1);
  assert.equal(await app.retryStoppedAction(other,result.items[0]),false);
  const retry=await Promise.all([app.retryStoppedAction(user,result.items[0]),app.retryStoppedAction(user,result.items[0])]);
  assert.deepEqual(retry,[true,false]);
  await app.drain();
  assert.equal(s.calls[0].args.p_operation,s.calls[1].args.p_operation);
});
test('Wall stops dependent votes after lost ACK, reuses the UUID on restart and isolates owners',async()=>{
  const s=setup();let app=s.boot();
  const vote={kind:'vote',postId:task,options:['A','B'],desired:0,before:null};
  const first=await app.queueWallAction(user,vote);
  await app.queueWallAction(user,{...vote,before:0,desired:1});
  await app.queueWallAction(other,vote);
  assert.equal((await app.drain()).pendingCount,3);
  assert.equal(s.calls.length,1);
  app=s.boot();s.time+=3000;
  s.request=(_,{p_action,p_operation})=>({data:{owner:user,id:task,kind:'vote',ack:true,operation:p_operation,
    poll:{post_id:task,options:vote.options,counts:[1,0],my_vote:p_action.desired}}});
  const result=await app.drain();
  assert.equal(result.pendingCount,1);
  assert.equal(result.items[0].userId,other);
  assert.equal(s.calls[1].args.p_operation,first.payload.operation);
  assert.deepEqual(s.calls.map(c=>c.args.p_action.desired),[0,0,1]);
  await app.queueWallAction(user,{kind:'reaction',before:null,desired:'amen',postId:task});
  s.request=()=>({error:{code:'42501'}});
  await app.drain();assert.ok(s.revoked);
});
test('Mentoring timer survives restart, keeps disputed time in review, requires an exact evidence receipt',async()=>{
  const s=setup();let app=s.boot();
  const lesson={id:task,kind:'canonical'};
  const ctx={can_teach:true,lessons:[lesson],learners:[{id:other}],sessions:[]};
  const draft=app.startLocalSession(user,room,ctx,lesson,[other],'School',now);
  assert.throws(()=>app.markLocalSession(draft,'midpoint',now-1));
  assert.throws(()=>app.markLocalSession(draft,'midpoint',now+599999));
  await app.saveLocalSession(draft);app=s.boot();
  assert.equal(await app.readLocalSession(other,room),null);
  const half=app.markLocalSession(await app.readLocalSession(user,room),'midpoint',now+600000);
  assert.ok(half.uncertain);
  assert.throws(()=>app.markLocalSession(half,'end',now+1199999));
  const done=app.markLocalSession({...half,summary:'A complete teaching session.',photo:randomUUID()},'end',now+1200000);
  await app.saveLocalSession(done);
  await app.queueMentoring(user,{op:'review',session:done});
  const receipt={session_id:task,state:'offline_review',attached:true,request_id:done.requestId};
  s.request=()=>({data:{...receipt,request_id:other}});
  assert.equal((await app.drain()).pendingCount,1);
  assert.ok(await app.readLocalSession(user,room));
  s.time+=3000;s.request=()=>({data:receipt});
  assert.equal((await app.drain()).pendingCount,0);
  assert.equal(await app.readLocalSession(user,room),null);
  assert.ok(s.calls.every(q=>q.name==='buklod_offline_mentoring_review_v1'&&q.args.p_uncertain===true));
});
test('Shared coordinator registers account handlers and actual student navigation reaches the work route',()=>{
  const code=read('src/components/BuklodSyncCoordinator.tsx');
  for(const handler of ['registerStudentReplay(user.id)','registerCommunityWallReplay(user.id)','registerMentoringOfflineHandlers()'])assert.ok(code.includes(handler));
  assert.match(read('src/app/profile/buklod-classroom.tsx'),/\/profile\/buklod-classroom-work/);
  assert.match(read('src/app/profile/buklod-classroom-work.tsx'),/pending\(assignment\.id\)/);
});
test('Only the active faculty owner can enter the grade import and edit path',()=>{
  const {ownsClassroom}=require('../src/lib/education/classroomRoles.mjs');
  const record={id:room,faculty_user_id:user,status:'ACTIVE'};
  assert.ok(ownsClassroom(record,user,room));
  assert.equal(ownsClassroom(record,other,room),false);
  assert.equal(ownsClassroom(record,user,task),false);
  assert.equal(ownsClassroom({...record,status:'ARCHIVED'},user,room),false);
  assert.equal(ownsClassroom(null,user,room),false);
});
