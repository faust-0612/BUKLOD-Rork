import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';

const read=path=>readFileSync(path,'utf8');
const code=stripTypeScriptTypes(read('src/lib/buklodAdSenseWeb.ts')).replace(/^export /gm,'');
function browser(approved,live,client='ca-pub-1234567890123456'){
  const scripts=[];
  const document={getElementById:id=>scripts.find(s=>s.id===id),createElement:()=>({}),head:{appendChild:s=>scripts.push(s)}};
  const process={env:{EXPO_PUBLIC_ADSENSE_CLIENT_ID:client,EXPO_PUBLIC_ADSENSE_SITE_APPROVED:approved,EXPO_PUBLIC_ADS_ALLOW_LIVE_IDS:live}};
  return {scripts,load:vm.runInNewContext(code+'\nensureWebAdSense',{process,document})};
}
test('unapproved, disabled or invalid publishers never inject a loader',()=>{
  for(const args of [[undefined,'true'],['false','true'],['true','false'],['true','true','ca-pub-123']]){
    const {scripts,load}=browser(...args);
    assert.equal(load(),false);
    assert.equal(scripts.length,0);
  }
});
test('repeated provider and eligible slot mounts share one loader',()=>{
  const {scripts,load}=browser('true','true');
  assert.ok(load() && load());
  assert.equal(scripts.length,1);
  assert.match(scripts[0].src,/adsbygoogle\.js\?client=ca-pub-1234567890123456$/);
  const slot=read('src/components/BuklodWebAdSlot.web.tsx');
  assert.match(slot,/buklodAdSenseTechnicalState\(\).canLoadLiveScript/);
  assert.match(slot,/!routeSafe \|\|\s*!eligible \|\|\s*!canServeGoogle/);
});
test('export injection preserves verification metadata and rejects static loaders',()=>{
  const script=read('scripts/inject-adsense-web-head.cjs').split("let html = fs.readFileSync(target")[1];
  function run(initial){
    let data=initial;
    const fs={readFileSync:()=>data,writeFileSync:(_,next)=>{data=next}};
    vm.runInNewContext("let html = fs.readFileSync(target"+script,{fs,target:'index.html',marker:'test',client:'ca-pub-1234567890123456'});
    return data;
  }
  const html=run('<head></head>');
  assert.equal(run(html),html);
  assert.match(html,/google-adsense-account/);
  assert.doesNotMatch(html,/<script/);
  assert.throws(()=>run(html+'<script src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"></script>'),/bypasses/);
  assert.doesNotMatch(read('src/app/+html.tsx'),/adsbygoogle\.js/);
});
