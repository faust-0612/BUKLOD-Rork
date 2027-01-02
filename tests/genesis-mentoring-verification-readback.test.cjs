const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const React=require('react');
const {act,create}=require('react-test-renderer');
const ts=require('typescript');

test('focused Mentoring session reads only exact eligible server verification and discards stale results',async t=>{
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 const scope='10000000-0000-0000-0000-000000000001';
 const session='10000000-0000-0000-0000-000000000002';
 const unrelated='10000000-0000-0000-0000-000000000003';
 const reads=[];
 let current='owner-a',root,authEvent;
 const verified={evidence_validated:true,confirmed:true,verified:true,verified_count:null,reward_state:'not_credited_by_candidate'};
 let respond=async()=>({data:verified,error:null});
 const supabase={
  auth:{async getUser(){return {data:{user:current?{id:current}:null}};},
   onAuthStateChange(fn){authEvent=fn;return {data:{subscription:{unsubscribe(){}}}};}},
  rpc:async(name,args)=>{
   if(name==='buklod_my_mentor_accountability_v1')return {data:null,error:null};
   if(name==='buklod_my_timed_mentoring_context_v2'){
    assert.deepEqual(args,{p_scope_id:scope});
    return {data:{can_teach:false,lessons:[],learners:[],sessions:current==='owner-a'?[{
     id:session,role:'mentee',lesson_title:'Official fixture lesson',state:'ended_pending_evidence',
     started_at:'2026-12-09T00:00:00Z',checked_in_at:'2026-12-09T00:00:00Z',attendance_confirmed_at:'2026-12-09T00:20:00Z',
    }]:[]},error:null};
   }
   assert.equal(name,'buklod_my_timed_confirmation_v1');
   assert.deepEqual(args,{p_session_id:session});reads.push(current);
   return respond();
  },
 };
 const ports={react:React,'react-native':Object.fromEntries(['View','Text','TextInput','Pressable','ActivityIndicator'].map(x=>[x,x])),
  '@/providers/AuthProvider':{useAuth:()=>({user:{id:current}})},
  '@/providers/NetworkProvider':{useNetwork:()=>({online:true})},
  '@/lib/mentoringOffline':{cachedMentoringContext:async()=>null,saveMentoringContext:async()=>{},readLocalSession:async()=>null},
  '@/components/BuklodMentoringDrafts':{useMentoringPending:()=>[],PendingMentoring:()=>null},
  'expo-crypto':{randomUUID:()=>session},'expo-image-picker':{},'expo-image-manipulator':{},'base64-arraybuffer':{},
  'expo-router':{router:{},useFocusEffect:fn=>React.useEffect(fn,[fn])},'@/lib/supabase':{supabase}};
 const file='src/components/BuklodTimedMentoringCard.tsx';
 const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 const exp={};new Function('require','exports',code)(id=>{assert.ok(ports[id],id);return ports[id];},exp);
 const screen=id=>React.createElement(exp.default,{scopeId:scope,focusSessionId:id});
 const content=()=>JSON.stringify(root.toJSON());
 const press=()=>root.root.findAllByType('Pressable').find(el=>el.findAllByType('Text').some(tx=>tx.children.includes('Check server verification status'))).props.onPress();
 await act(async()=>{root=create(screen(unrelated));});
 t.after(async()=>act(async()=>root.unmount()));
 assert.deepEqual(reads,[]);
 await act(async()=>root.update(screen(session)));
 assert.deepEqual(reads,['owner-a']);
 assert.match(content(),/Verified lesson participation/);
 assert.match(content(),/Reward credit is separate/);
 respond=async()=>({data:null,error:{code:'42501'}});
 await act(async()=>press());
 assert.doesNotMatch(content(),/Verified lesson participation/);
 assert.match(content(),/Verification status unavailable/);
 const late=Promise.withResolvers();
 respond=()=>late.promise;
 await act(async()=>press());
 current='owner-b';
 await act(async()=>{authEvent('SIGNED_IN');late.resolve({data:verified,error:null});});
 assert.doesNotMatch(content(),/Verified lesson participation|Official fixture lesson/);
 assert.deepEqual(reads,['owner-a','owner-a','owner-a']);
});
