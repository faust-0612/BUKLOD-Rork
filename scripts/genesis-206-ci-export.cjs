'use strict';
const assert=require('node:assert/strict');
const {spawnSync,execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const profile=require('../eas.json').build['season2-genesis-production-aab'];

const featureKeys=['EXPO_PUBLIC_BUKLOD_ACADEMY_ENABLED','EXPO_PUBLIC_SALIKSIK_ENABLED'];
function resolveExportEnv(incoming,consolidated=false){
  if(consolidated){
    for(const [key,value] of Object.entries({APP_VARIANT:'production',EXPO_PUBLIC_APP_ENV:'production',BUKLOD_APP_TARGET:'main'})){
      assert.equal(incoming[key],value,'Consolidated Android RC requires '+key+'='+value);
    }
  }
  return {...incoming,...profile.env,EXPO_NO_DOTENV:'1',
    ...(consolidated?Object.fromEntries(featureKeys.map(key=>[key,'true'])):{})};
}

function main(){
  const args=process.argv.slice(2);
  assert.ok(!args.length||(args.length===1&&args[0]==='--consolidated-qa'),'Unknown export option');
  const consolidated=args.length===1;
  const env=resolveExportEnv(process.env,consolidated);
  const sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
  if(consolidated)assert.equal(process.env.GITHUB_SHA,sha,'QA must export the checked-out GitHub SHA');
  const r=spawnSync('npx',['--no-install','expo','export','--platform','android','--output-dir','rc'],{env,stdio:'inherit'});
  if(r.error)throw r.error;
  if(r.status!==0)process.exit(r.status||1);
  const m=JSON.parse(fs.readFileSync('rc/metadata.json','utf8'));
  const bundle=m.fileMetadata?.android?.bundle;
  assert.ok(bundle,'Android bundle absent');
  if(consolidated){
    const identityEnv={...process.env};
    Object.assign(process.env,env);
    let config;
    try{config=require('../app.config.js')({config:{}});}
    finally{for(const key of Object.keys(process.env))delete process.env[key];Object.assign(process.env,identityEnv);}
    assert.equal(config.android.package,'org.mzbministry.buklod');
    assert.equal(config.runtimeVersion,'2.0.6-genesis-production-rc');
    assert.equal(config.extra.eas.projectId,'23dad7d0-389a-406e-8dec-08965dab85d8');
    assert.deepEqual(Object.keys(m.fileMetadata),['android'],'Unexpected platform in Android RC');
    const root=path.resolve('rc'),bundlePath=path.resolve(root,bundle);
    assert.ok(bundlePath.startsWith(root+path.sep),'Android bundle outside RC');
    const bytes=fs.readFileSync(bundlePath);
    assert.ok(bytes.length,'Android bundle empty');
    fs.writeFileSync('rc/genesis-consolidated-export.json',JSON.stringify({
      scope:'main-android-qa-only',sha,package:config.android.package,runtime:config.runtimeVersion,
      bundle,bundleSha256:crypto.createHash('sha256').update(bytes).digest('hex'),
      flags:Object.fromEntries(featureKeys.map(key=>[key,env[key]])),publicationAuthorized:false,
    },null,2)+'\n');
  }
  console.log('EXACT_ANDROID_EXPORT_PASS',sha);
}
if(require.main===module)main();
module.exports={resolveExportEnv};
