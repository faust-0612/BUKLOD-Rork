'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {promote,webApproval}=require('../scripts/genesis-release-web.cjs');
const {hash}=require('../scripts/genesis-release-policy.cjs');
const alias='https://buklod.expo.app';
const b={action:'web',executorSha:'c'.repeat(40),releaseSha:'a'.repeat(40),baselineIndex:hash('old'),baselineId:'previous',
  baselineUrl:'https://previous.expo.app',webArtifact:17127262099,
  webDigest:'1703b59e8dc29acaa08b9795ed908c58663a3f9a71b03f7b537dbc6da22d532d',
  webSource:'663b7211d686a47e46075794338ddb03ee2dac67',cutoffVerified:true,
  webContractsVerified:true,webSecurityVerified:true};
test('Separate approval binds the frozen archive and excludes Android-only consent',()=>{
  const auth={sourceSha:b.executorSha,webArtifactId:b.webArtifact,webArchiveSha256:b.webDigest,
    webSourceSha:b.webSource,productionScope:'season2',webProductionAuthorized:true};
  function validate(fields,other={}){
    const raw=JSON.stringify({...auth,...fields});
    webApproval({...b,webApprovalDigest:hash(raw),...other},raw);
  }
  validate({});
  for(const fields of [{sourceSha:b.releaseSha},{genesisAppOnlySeason1Waiver:true},{webArtifactId:1},{webProductionAuthorized:false}])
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
import subprocess
subprocess.run=lambda *a,**k:None
subprocess.check_output=lambda *a,**k:delta
def download(path, token):
    with zipfile.ZipFile(path,"x") as z:
        z.writestr("dist/index.html","ok")
        z.writestr("web-rc-sha256.txt","a"*64+"  dist/index.html")
i.download=download
i.verify_archive=lambda _:i.FILE_COUNT
with tempfile.TemporaryDirectory() as tmp:
    root=Path(tmp)
    delta=b"src/unreviewed.ts"
    try: m["materialize"](root)
    except ValueError: pass
    else: raise AssertionError()
    assert not any(root.iterdir())
    delta="\\0".join(i.ALLOWED).encode()
    i.verify_archive=lambda _:i.FILE_COUNT+1
    try: m["materialize"](root)
    except ValueError: pass
    else: raise AssertionError("Unexpected candidate count accepted")
    (root/"candidate.zip").unlink()
    i.verify_archive=lambda _:i.FILE_COUNT
    m["materialize"](root)
    assert (root/"dist/index.html").read_text()=="ok"
    assert not (root/"web-rc-sha256.txt").exists()
`],{encoding:'utf8'});
  assert.deepEqual(JSON.parse(out),{'dist/index.html':'a'.repeat(64)});
});

test('separate pinned public and immutable rollback HTML must contain the same exact app bundle',async()=>{
  const {verifyRollbackPair}=require('../scripts/genesis-release-web.cjs');
  const {createHash}=require('node:crypto');
  const live='https://buklod.expo.app',old='https://old.expo.app',asset='/_expo/static/js/web/entry.js';
  const a='<html><script src="'+asset+'"></script><title>public</title></html>';
  const b='<html><script src="'+asset+'"></script><title>immutable</title></html>';
  const digest=s=>createHash('sha256').update(s).digest('hex');
  const read=(fault)=>async(url)=>new Response(url===live+'/'?(fault==='index'?'changed':a):url===old+'/'?(fault==='paths'?b.replace('entry.js','other.js'):b):url===live+asset&&fault==='bytes'?'different':'exact-bundle');
  await verifyRollbackPair(live,old,[digest(a)],digest(b),read());
  await assert.rejects(verifyRollbackPair(live,old,[digest(a)],digest(b),read('index')));
  await assert.rejects(verifyRollbackPair(live,old,[digest(a)],digest(b.replace('entry.js','other.js')),read('paths')));
  await assert.rejects(verifyRollbackPair(live,old,[digest(a)],digest(b),read('bytes')));
});

test('recover a correct immutable predecessor from project deployment inventory without treating the stale alias as rollback',async()=>{
 const {findHostedRollback}=require('../scripts/genesis-release-web.cjs');
 const {createHash}=require('node:crypto');
 const live='https://buklod.expo.app',asset='/_expo/static/js/web/entry.js';
 const current='<html><script src="'+asset+'"></script></html>';
 const stale='<html><script src="'+asset.replace('entry','old')+'"></script></html>';
 const expected=createHash('sha256').update(current).digest('hex');
 const rows=[{deploymentIdentifier:'stale123',url:'https://buklod--stale123.expo.app/'},
 {deploymentIdentifier:'right123',url:'https://buklod--right123.expo.app/'}];
 const read=async url=>new Response(url.endsWith(asset)?'bundle':url.includes('stale123')?stale:current);
 assert.deepEqual(await findHostedRollback(rows,live,expected,'stale123',read),
   {id:'right123',origin:'https://buklod--right123.expo.app'});
 await assert.rejects(findHostedRollback(rows.slice(0,1),live,expected,'stale123',read),/No immutable deployment/);
 await assert.rejects(findHostedRollback([{...rows[1],url:'https://other.expo.app/'}],live,expected,'right123',read));
 const damaged=async url=>new Response(url.endsWith(asset)?url.includes('right123')?'damaged':'bundle':current);
 await assert.rejects(findHostedRollback(rows.slice(1),live,expected,'right123',damaged),/Rollback bundle bytes differ/);
});
