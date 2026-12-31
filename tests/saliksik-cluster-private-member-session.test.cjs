const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const React = require('react');
const {act, create} = require('react-test-renderer');

function component(file, ports) {
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {compilerOptions:{
    jsx:ts.JsxEmit.ReactJSX, module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022,
    esModuleInterop:true,
  }}).outputText;
  const output = {};
  new Function('require','exports',js)(id => ports[id] ?? require(id), output);
  return output.default;
}

test('private member route isolates history, verifier continuations and manuscript links', async t => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const previousFlag = process.env.EXPO_PUBLIC_SALIKSIK_ENABLED;
  t.after(() => {
    if(previousFlag === undefined) delete process.env.EXPO_PUBLIC_SALIKSIK_ENABLED;
    else process.env.EXPO_PUBLIC_SALIKSIK_ENABLED = previousFlag;
  });
  let member = 'member-a', scope = 'cluster-a', loading = false;
  const calls = [], links = [], advances = [], downloadRequests = [], researchRequests = [];
  const download = Promise.withResolvers(), research = Promise.withResolvers();
  const client = {
    async saliksikCatalog() {
      calls.push([member,scope]);
      return Array.from({length:9}, (_,i) => ({
        id:'i'+i, collection_id:'series', collection_title:'Synthetic collection',
        title:'Study '+i, tier:i===8?'master':'discover', completed:member==='member-a',
      }));
    },
    async saliksikMyResearch() {
      return [{request_id:'r',status:'ready',question:member+' private history'}];
    },
    saliksikRequestCompleteManuscript: () => { downloadRequests.push([member,scope]); return download.promise; },
    saliksikRequestResearch: () => { researchRequests.push([member,scope]); return research.promise; },
    saliksikAutoAdvance: async id => { advances.push(id); return {ready:true}; },
  };
  const ports = {
    'react-native': Object.fromEntries(['View','Text','TextInput','Pressable','ScrollView','ActivityIndicator']
      .map(name=>[name,name]).concat([['StyleSheet',{create:x=>x}],['Linking',{openURL:url=>links.push(url)}]])),
    '@expo/vector-icons': {MaterialCommunityIcons:'Icon'},
    'expo-router': {useLocalSearchParams:()=>({scopeId:scope})},
    '@/providers/AuthProvider': {useAuth:()=>({user:member?{id:member}:null,loading})},
    '@/lib/saliksikClient':client,
  };
  ports['@/lib/faithStudyJourney.mjs'] = await import('../src/lib/faithStudyJourney.mjs');
  ports['@/components/BuklodSaliksikResearchLab'] = component('src/components/BuklodSaliksikResearchLab.tsx',ports);
  const Route = component('src/app/scope/saliksik.tsx',ports);
  let tree;
  const render = () => act(async () => {
    if(tree) tree.update(React.createElement(Route));
    else tree=create(React.createElement(Route));
  });
  t.after(()=>act(async()=>tree.unmount()));
  const byLabel = label => tree.root.findAllByType('Pressable').find(x=>x.props.accessibilityLabel===label);
  const receipt = () => byLabel('Download complete manuscript: Synthetic collection');
  const question = () => tree.root.findByProps({accessibilityLabel:'Research question'});
  const content = () => JSON.stringify(tree.toJSON());
  process.env.EXPO_PUBLIC_SALIKSIK_ENABLED='false';
  await render();
  process.env.EXPO_PUBLIC_SALIKSIK_ENABLED='true';
  loading=true;
  await render();
  loading=false;
  member=null;
  await render();
  assert.deepEqual(calls,[]);
  assert.doesNotMatch(content(),/private history|Research Lab/);
  member='member-a';
  await render();
  assert.equal(receipt().props.disabled,false);
  const priorDownload = receipt().props.onPress;
  await act(async()=>priorDownload());
  member='member-b';
  await render();
  assert.equal(receipt().props.disabled,true);
  assert.doesNotMatch(content(),/member-a private history/);
  assert.match(content(),/member-b private history/);
  assert.match(content(),/CONTINUE/);
  assert.equal(byLabel('Continue research: Study 0').props.disabled,false);
  const suggested=tree.root.findAllByType('Pressable').find(x=>
    x.props.accessibilityLabel?.startsWith('Select research question: '));
  assert.ok(suggested);
  await act(async()=>suggested.props.onPress());
  assert.match(question().props.value,/Juan 1:1/);
  assert.equal(tree.root.findByProps({accessibilityLabel:'Bible passage'}).props.value,'John 1:1-14');
  assert.deepEqual(researchRequests,[]);

  await act(async()=>download.resolve({download_url:'https://fixture.invalid/private-a'}));
  assert.deepEqual(links,[]);
  await act(async()=>priorDownload());
  assert.deepEqual(downloadRequests,[['member-a','cluster-a']]);
  await act(async()=>question().props.onChangeText('Synthetic private question'));
  const submit = tree.root.findAllByType('Pressable').find(x=>
    x.findAllByType('Text').some(text=>text.props.children==='AUTOMATIC RESEARCH'));
  const priorResearch = submit.props.onPress;
  await act(async()=>priorResearch());
  scope='cluster-b';
  await render();
  assert.equal(question().props.value,'');
  await act(async()=>research.resolve({request_id:'former-scope',status:'queued'}));
  assert.deepEqual(advances,[]);
  await act(async()=>priorResearch());
  assert.deepEqual(researchRequests,[['member-b','cluster-a']]);
  member='member-a';
  await render();
  await act(async()=>receipt().props.onPress());
  assert.deepEqual(links,['https://fixture.invalid/private-a']);
});

