import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
const root=resolve(import.meta.dirname,'..');
const read=p=>readFileSync(resolve(root,p),'utf8');
const historicalStage='4e26efbacf4c3ea1fe1069eaf31f79fdc52639e6';
const parityScript='scripts/season2-native-apk-source-parity.mjs';
const runParity=cwd=>spawnSync(process.execPath,[parityScript],{cwd,encoding:'utf8'});
test('Historical Genesis preview source matches its own signed 2.0.0 APK',t=>{
 const temp=mkdtempSync(resolve(tmpdir(),'buklod-apk-parity-'));
 const checkout=resolve(temp,'historical-checkout');
 const git=(cwd,args)=>execFileSync('git',args,{cwd,encoding:'utf8',timeout:30000});
 let added=false;
 t.after(()=>{
   try{if(added)git(root,['worktree','remove','--force',checkout]);}
   finally{rmSync(temp,{recursive:true,force:true});}
 });
 git(root,['worktree','add','--detach','--no-checkout',checkout,historicalStage]);
 added=true;
 // The comparisons read native trees from Git objects. Only materialize
 // the historical validator and the two JSON files it reads from disk.
 git(checkout,['checkout',historicalStage,'--',parityScript,'package.json','eas.json']);
 const job=runParity(checkout);
 assert.equal(job.status,0,job.stderr||job.stdout);
 const report=JSON.parse(job.stdout);
 assert.equal(report.nativeSourceCompatible,true);
 assert.equal(report.sourceSha,historicalStage);
 assert.equal(report.physicalDeviceVerified,false);
 assert.equal(report.signedNativeBaselineSha,'a04d9ccf91e508a062bab8a7657297e574ae40a2');
 assert.equal(report.verifiedSignedApkSha256,'f2608820b522a2d58fbbcfe94be10df600f7c3915a509e625f53902288770900');
 assert.equal(report.verifiedSignedApkVersionCode,13);
 assert.equal(report.verifiedSignedEasBuildId,'42ce5047-70dc-47e1-b8a9-77948c9b8dba');
 assert.equal(report.package,'org.mzbministry.buklod.staging');
 assert.equal(report.runtime,'2.0.0-genesis-preview');
 assert.equal(report.stagingOtaPublished,false);
 assert.equal(report.existingSignedApkLiveReverified,false);
});
test('Current Genesis OTA source cannot be certified by the old staging APK',()=>{
 const job=runParity(root);
 assert.notEqual(job.status,0,'current Genesis must not receive historical staging approval');
 assert.match(job.stderr,/Native source changed from signed APK/);
 assert.doesNotMatch(job.stdout,/"nativeSourceCompatible":true/);
 const prod=JSON.parse(read('eas.json')).build['season2-genesis-production-aab'];
 assert.equal(prod.channel,'production');
 assert.equal(prod.env.EXPO_PUBLIC_BUKLOD_GENESIS_PRODUCTION_RC,'true');
 assert.notEqual(prod.channel,'season2-genesis-preview');
});
test('Native compatibility compares pinned source and dependencies; cannot build or publish',()=>{
 const script=read('scripts/season2-native-apk-source-parity.mjs');
 const workflow=read('.github/workflows/season2-map-conso-source-qa-20261121.yml');
 for(const file of ['app.config.js','metro.config.js','babel.config.js','package-lock.json',
  'modules','plugins','android','ios','scripts/genesis-assert-native-autolinking.mjs'])
  assert.ok(script.includes(file),'Required native input missing: '+file);
 assert.match(script,/cat-file','-e'/);
 assert.match(script,/git\(\['diff','--name-only'/);
 assert.match(script,/assert\.deepEqual\(currentPkg\[key\]/);
 assert.match(workflow,/fetch-depth: 0/);
 assert.match(workflow,/node scripts\/season2-native-apk-source-parity\.mjs/);
 assert.doesNotMatch(script,/\beas-cli\b|\beas update\b|\beas build\b|supabase\.rpc|apply_migration/i);
 assert.doesNotMatch(workflow,/\bEXPO_TOKEN\b|actions\/upload-artifact/);
});
