'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {promote,webApproval}=require('../scripts/genesis-release-web.cjs');
const {hash}=require('../scripts/genesis-release-policy.cjs');
const alias='https://buklod.expo.app';
const b={action:'web',releaseSha:'a'.repeat(40),baselineIndex:hash('old'),baselineId:'previous',
  baselineUrl:'https://previous.expo.app',webArtifact:16622891120,
  webDigest:'6e6b4fc2a27e560566d63d5a0b3155af293702e2d833f42ca6daf9dc04dcdfbb',
  webSource:'ac535e6532fdfd5240505953fd2e7a179ffbb43f',cutoffVerified:true,
  webContractsVerified:true,webSecurityVerified:true};
test('Separate approval binds the frozen archive and excludes Android-only consent',()=>{
  const auth={sourceSha:b.releaseSha,webArtifactId:b.webArtifact,webArchiveSha256:b.webDigest,
    webSourceSha:b.webSource,productionScope:'season2',webProductionAuthorized:true};
  function validate(fields,other={}){
    const raw=JSON.stringify({...auth,...fields});
    webApproval({...b,webApprovalDigest:hash(raw),...other},raw);
  }
  validate({});
  for(const fields of [{genesisAppOnlySeason1Waiver:true},{webArtifactId:1},{webProductionAuthorized:false}])
    assert.throws(()=>validate(fields));
  assert.throws(()=>validate({},{cutoffVerified:false}));
  assert.throws(()=>validate({},{webApprovalDigest:hash('different')}));
});
function fixture(fault){
  const calls=[];
  let live=false,checks=0;
  const inventory={'dist/index.html':hash('new'),'dist/_expo/static/js/web/app.js':hash('js')};
  function cli(cmd,...args){
    calls.push(cmd);
    if(cmd==='deploy'){
      assert.deepEqual(args,['--export-dir','frozen/dist','--environment','production']);
      return {identifier:'candidate',url:fault==='host'?'https://invalid.example':'https://candidate.expo.app'};
    }
    assert.deepEqual(args,['--prod','--id','candidate']);
    live=true;
    if(fault==='uncertain') throw Error('network');
    return {identifier:'candidate',url:'https://candidate.expo.app',production:{url:fault==='alias'?b.baselineUrl:alias}};
  }
  async function read(url,options){
    assert.equal(options.redirect,'error');
    if(url.startsWith(b.baselineUrl)||(!live && url.startsWith(alias)))
      return new Response(checks && fault==='moved' && url.startsWith(alias)?'other':'old');
    return new Response(url.endsWith('.js')?(fault==='bytes'||live && fault==='post'?'wrong':'js'):'new');
  }
  function check(){if(++checks===2 && fault==='revoked')throw Error('revoked');}
  return {calls,run:()=>promote({b,inventory,cli,read,check,dir:'frozen/dist'})};
}
test('Only verified preview is promoted with retained rollback ID',async()=>{
  const f=fixture();
  assert.deepEqual(await f.run(),{deployment:'candidate',rollback:'previous',alias});
  assert.deepEqual(f.calls,['deploy','deploy:alias']);
});
for(const fault of ['host','bytes','moved','revoked','uncertain','alias','post']){
  test('Fail closed on '+fault,async()=>{
    const f=fixture(fault);
    await assert.rejects(f.run());
    assert.deepEqual(f.calls,['uncertain','alias','post'].includes(fault)?['deploy','deploy:alias']:['deploy']);
  });
}
test('Intake rejects source drift and isolates static files from receipt metadata',()=>{
  const out=execFileSync('python3',['-B','-c',`
import io, json, os, runpy, tempfile, zipfile
from pathlib import Path
m=runpy.run_path("scripts/genesis-release-web-intake.py")
i=m["intake"]
os.environ["GITHUB_TOKEN"]="fixture"
files=[dict(filename=f,status="added") for f in i.ALLOWED]
i.api=lambda *_:io.StringIO(json.dumps(dict(status="ahead",behind_by=0,base_commit=dict(sha=i.SOURCE),files=files)))
def download(path, token):
    with zipfile.ZipFile(path,"x") as z:
        z.writestr("dist/index.html","ok")
        z.writestr("web-rc-sha256.txt","a"*64+"  dist/index.html")
i.download=download
i.verify_archive=lambda _:423
with tempfile.TemporaryDirectory() as tmp:
    root=Path(tmp)
    files[0]["status"]="removed"
    try: m["materialize"](root)
    except ValueError: pass
    else: raise AssertionError()
    assert not any(root.iterdir())
    files[0]["status"]="added"
    m["materialize"](root)
    assert (root/"dist/index.html").read_text()=="ok"
    assert not (root/"web-rc-sha256.txt").exists()
`],{encoding:'utf8'});
  assert.deepEqual(JSON.parse(out),{'dist/index.html':'a'.repeat(64)});
});
