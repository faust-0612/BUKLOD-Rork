const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const React=require('react');
const {act,create}=require('react-test-renderer');

const compile=(source,ports,globals={})=>{
 const {outputText}=ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS}});
 const exports={};new Function('require','exports',...Object.keys(globals),outputText)(
  name=>ports[name]??require(name),exports,...Object.values(globals));
 return exports;
};
const route=fs.readFileSync('src/app/formation/mission-journal.tsx','utf8');
const api=fs.readFileSync('src/lib/buklodFormationProgress.ts','utf8')
 .split('export async function submitFormationMissionJournal(')[1].split('export async function createMyFormationMissionProject')[0];

test('Mission Journal sends once and only gives confirmed feedback to the original member',async t=>{
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 let shown='alice',session='alice',root,back=0,held=false,receipt='journal-1';
 const notices=[],calls=[],replies=[];
 const supabase={auth:{getSession:async()=>({data:{session:session?{user:{id:session}}:null}})},rpc:async(name,args)=>{
  calls.push({name,session,args});
  if(held)await new Promise(resolve=>replies.push(resolve));
  return {data:receipt,error:null};
 }};
 const progress=compile('export async function submitFormationMissionJournal('+api,{}, {supabase});
 const {default:Screen}=compile(route,{
  'react-native':{...Object.fromEntries(['ScrollView','Text','TextInput','View'].map(k=>[k,k])),
   StyleSheet:{create:x=>x},Alert:{alert:(...a)=>notices.push(a)}},
  'expo-router':{Redirect:'Redirect',router:{back:()=>back++}},
  '@/components/UI':{Button:'Button',Card:'Card',SectionTitle:'SectionTitle',shared:{}},
  '@/providers/AuthProvider':{useAuth:()=>({user:shown?{id:shown}:null,loading:false})},
  '@/lib/theme':{colors:{}},'@/lib/supabase':{supabase},'@/lib/buklodFormationProgress':progress,
 });
 const tree=()=>React.createElement(Screen);
 const text=()=>root.root.findAllByType('TextInput');
 const submit=()=>root.root.findByType('Button').props.onPress();
 t.after(async()=>{if(root)await act(async()=>root.unmount());});
 await act(async()=>{root=create(tree());});
 await act(async()=>text()[3].props.onChangeText('Organize a voluntary neighborhood event'));
 session='bob';await act(async()=>void submit());
 assert.equal(calls.length,0,'never send an old member form through a new session');
 session='alice';held=true;
 await act(async()=>{void submit();void submit();});
 assert.equal(calls.length,1);assert.equal(calls[0].name,'submit_formation_mission_journal_v1');
 assert.equal(calls[0].args.p_payload.action_category,'MISSION');
 shown='bob';session='bob';await act(async()=>root.update(tree()));
 assert.equal(text()[3].props.value,'');
 await act(async()=>replies.shift()());
 assert.deepEqual(notices,[]);assert.equal(back,0);
 held=false;receipt=null;
 await act(async()=>text()[3].props.onChangeText('Plan a group volunteer event'));
 await act(async()=>void submit());
 assert.equal(back,0);assert.equal(notices.at(-1)[0],'Submission not confirmed');
 receipt='journal-2';await act(async()=>void submit());
 assert.equal(back,1);assert.equal(notices.at(-1)[0],'Submitted');
 shown=null;session=null;await act(async()=>root.update(tree()));
 assert.equal(root.root.findByType('Redirect').props.href,'/(auth)/login');
});
