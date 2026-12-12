// Isolated mounted-route proof. Supply @electric-sql/pglite, TypeScript, React and react-test-renderer via NODE_PATH.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const React=require('react');
const {act,create}=require('react-test-renderer');
const ts=require('typescript');

test('explicit assignment acknowledgment from mounted personal tracker to isolated SQL history',async t=>{
  globalThis.IS_REACT_ACT_ENVIRONMENT=true;
  const db=new PGlite();
  t.after(()=>db.close());
  for(const file of ['tests/fixtures/action-tracker-disposable-20261201.sql','supabase/migrations/20261201135900_buklod_action_tracker_v1.sql'])
    await db.exec(readFileSync(file,'utf8'));
  const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
  const admin=id(11),recipient=id(12),other=id(13);
  let owner=admin;
  const login=async user=>{
    owner=user;
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user]);
  };
  await db.exec('set role authenticated');
  await login(admin);
  for(const title of ['First','Second'])
    await db.query("select public.buklod_action_assign_v1($1,array[$2::uuid],$3,'File report','instruction','Minutes',current_date)",[id(3),recipient,title]);
  await login(recipient);
  const rpcCalls=[];
  const rpc=async(name,args)=>{
    const signatures={
      buklod_action_my_tasks_v1:['p_offset','p_status'],
      buklod_action_history_v1:['p_task'],
      buklod_action_transition_v1:['p_task','p_version','p_action','p_note']
    };
    const keys=signatures[name];
    assert.ok(keys,name);
    rpcCalls.push({name,args});
    const sql='select public.'+name+'('+keys.map((_,i)=>'$'+(i+1)).join(',')+') as result';
    return {data:(await db.query(sql,keys.map(k=>args[k]))).rows[0].result};
  };
  let pending;
  const shared={};
  const mocks={
    'react-native':Object.fromEntries(['Pressable','Text','TextInput','ScrollView','View','ActivityIndicator'].map(k=>[k,k])),
    'expo-router':{useLocalSearchParams:()=>({scopeId:'mine'}),useFocusEffect:fn=>React.useEffect(fn,[fn])},
    '@/lib/supabase':{supabase:{rpc}},
    '@/components/UI':{Card:'Card',SectionTitle:'SectionTitle',useThemedShared:()=>shared},
    '@/providers/BuklodThemeProvider':{useBuklodTheme:()=>({theme:{}})},
    '@/providers/AuthProvider':{useAuth:()=>({user:{id:owner}})},
    '@/lib/buklodFaithOfflineWarmup':{isSameSignedInAccount:async user=>{if(pending)await pending;return user===owner;}},
    '@/lib/actionAcknowledgment':require('../src/lib/actionAcknowledgment.ts'),
    '@/lib/reports/export':{},'@/lib/communityCoordinatorMarketing':{},
    '@/lib/actionLessonEvidence':{normalizeActionSourceRef:()=>''},
    '@/lib/buklodSafeArea':{useBuklodScopedWorkspaceContentInsets:()=>({})},
  };
  const source=readFileSync('src/app/scope/action-tracker.tsx','utf8');
  const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
  const mod={};
  new Function('require','exports',compiled)(name=>mocks[name]??require(name),mod);
  let root;
  const route=()=>React.createElement(mod.default);
  await act(async()=>{root=create(route());});
  t.after(()=>act(async()=>root.unmount()));
  const wait=async predicate=>{
    for(let i=0;i<100&&!predicate();i++)await act(()=>new Promise(r=>setTimeout(r,10)));
    assert.ok(predicate());
  };
  const buttons=label=>root.root.findAllByType('Pressable').filter(b=>b.findByType('Text').children.join('')===label);
  const has=text=>root.root.findAllByType('Text').some(x=>x.children.join('').includes(text));
  const open='Open task and history',ack='Acknowledge this assignment';
  await wait(()=>buttons(open).length===2);
  await act(()=>buttons(open)[0].props.onPress());
  await wait(()=>has('No explicit acknowledgment recorded.'));
  const stale=buttons(ack)[0].props.onPress;
  await act(()=>buttons(open)[1].props.onPress());
  await wait(()=>has('No explicit acknowledgment recorded.'));
  const selected=rpcCalls.at(-1).args.p_task;
  const writes=()=>rpcCalls.filter(c=>c.name==='buklod_action_transition_v1');
  await act(async()=>{stale();});
  assert.equal(writes().length,0);
  await wait(()=>buttons(open).length===2);
  await act(()=>buttons(open)[1].props.onPress());
  await wait(()=>buttons(ack).length===1);
  await act(async()=>{root.root.findByType('TextInput').props.onChangeText('private unfinished draft');});
  await act(async()=>{const press=buttons(ack)[0].props.onPress;press();press();});
  await wait(()=>has('Acknowledged:'));
  assert.deepEqual(writes().map(c=>c.args),[{p_task:selected,p_version:1,p_action:'acknowledge',p_note:''}]);
  const transition=(version,action,note='')=>db.query('select public.buklod_action_transition_v1($1,$2,$3,$4)',[selected,version,action,note]);
  await assert.rejects(transition(1,'acknowledge'),e=>e.code==='40001');
  const historyFor=async task=>(await db.query('select public.buklod_action_history_v1($1) as events',[task])).rows[0].events;
  const receipts=(await historyFor(selected)).filter(e=>e.action==='acknowledge');
  assert.equal(receipts.length,1);
  assert.deepEqual([receipts[0].actor_id,receipts[0].version,receipts[0].note],[recipient,2,'']);
  assert.ok(Number.isFinite(Date.parse(receipts[0].created_at)));
  await transition(2,'submit','Filed');
  await login(admin);
  await transition(3,'verify');
  await login(recipient);
  await wait(()=>buttons(open).length===2);
  await act(()=>buttons('completed')[0].props.onPress());
  await wait(()=>buttons(open).length===1);
  await act(()=>buttons(open)[0].props.onPress());
  await wait(()=>has('Recipient acknowledged assignment version 1'));
  await act(()=>buttons('open')[0].props.onPress());
  await wait(()=>buttons(open).length===1);
  await act(()=>buttons(open)[0].props.onPress());
  await wait(()=>has('No explicit acknowledgment recorded.'));
  const remaining=rpcCalls.at(-1).args.p_task;
  let resume;
  pending=new Promise(r=>{resume=r;});
  await act(async()=>{buttons(ack)[0].props.onPress();});
  await login(other);
  await act(async()=>{root.update(route());resume();});
  await wait(()=>has('No matching tasks.'));
  assert.equal(writes().length,1);
  await assert.rejects(db.query("select public.buklod_action_transition_v1($1,1,'acknowledge','')",[remaining]),e=>e.code==='42501');
  assert.equal(has('Recipient acknowledged assignment version'),false);
  await login(recipient);
  await db.query("select public.buklod_action_transition_v1($1,1,'block','acknowledge')",[remaining]);
  const blocked=await historyFor(remaining);
  assert.ok(blocked.some(e=>e.action==='block'&&e.note==='acknowledge'));
  assert.equal(blocked.some(e=>e.action==='acknowledge'),false);
});
