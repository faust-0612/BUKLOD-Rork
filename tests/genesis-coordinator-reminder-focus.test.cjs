const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const React=require('react');
const {act,create}=require('react-test-renderer');

const source=fs.readFileSync('src/app/scope/action-tracker.tsx','utf8')
 .split('function CoordinatorPersonalActions(')[1].split('export default function ActionTracker')[0];
const compiled=ts.transpileModule('export function CoordinatorPersonalActions('+source,{
 compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS},
}).outputText;
function deferred(){
 let resolve;
 const promise=new Promise(ok=>{resolve=ok;});
 return {promise,resolve};
}
test('personal Coordinator reminder settles while blurred and is usable when focus returns',async t=>{
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 let focused=true,owner='coordinator',muted=false,root;
 const writes=[],pending=[];
 const exports={};
 const params={
  require, exports, ...Object.fromEntries(['useState','useCallback','useRef'].map(k=>[k,React[k]])),
  useFocusEffect:callback=>React.useEffect(()=>focused?callback():undefined,[focused,callback]),
  useThemedShared:()=>({}), isSameSignedInAccount:async id=>id===owner,
  rpc:async(name,args)=>{
   if(name==='buklod_ccs_my_action_tasks_v1')return {total:1,tasks:[{
    id:'mine',campaign_title:'Community event',title:'Prepare program',deliverable:'Agenda',due_date:'2026-12-12',
    status:'OPEN',overdue:false,reminder_muted:muted,pause_until:null,reminder_due:false,
   }]};
   assert.equal(name,'buklod_ccs_action_reminder_v1');
   writes.push(args);
   const op=deferred();pending.push(op);
   await op.promise;
   muted=args.p_mode==='MUTE';
  },
  ...Object.fromEntries(['Card','Text','ActivityIndicator','Action','View'].map(k=>[k,k])),
 };
 new Function(...Object.keys(params),compiled)(...Object.values(params));
 const route=()=>React.createElement(exports.CoordinatorPersonalActions,{owner:'coordinator',filter:'open'});
 const button=label=>root.root.findAllByType('Action').find(x=>x.props.label===label);
 t.after(async()=>{if(root)await act(async()=>root.unmount());});
 await act(async()=>{root=create(route());});
 await act(async()=>button('Mute reminder').props.onPress());
 assert.equal(button('Resume reminder').props.disabled,true);
 focused=false;await act(async()=>root.update(route()));
 await act(async()=>pending[0].resolve());
 focused=true;await act(async()=>root.update(route()));
 assert.equal(button('Resume reminder').props.disabled,false);
 assert.ok(root.root.findAllByType('Text').some(x=>x.children.join('')==='Reminder muted'));
 owner='different';
 await act(async()=>button('Resume reminder').props.onPress());
 assert.equal(writes.length,1);
 owner='coordinator';
 await act(async()=>button('Resume reminder').props.onPress());
 focused=false;await act(async()=>root.update(route()));
 focused=true;await act(async()=>root.update(route()));
 assert.equal(button('Resume reminder').props.disabled,true);
 await act(async()=>pending[1].resolve());
 assert.deepEqual(writes.map(w=>w.p_mode),['MUTE','RESUME']);
 assert.equal(button('Mute reminder').props.disabled,false);
});
