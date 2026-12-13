'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const pins={
 'UpdatesController.kt':'821f17a73fb8f016cca852f1b501b0f74fa3e8aa72bf9a5d569ca70ca09699f2',
 'procedures/StartupProcedure.kt':'423cd4d0f71b1ca56addece716940f4dee94a77b45c9e3294d07bd25fc3c54b5',
 'loader/FileDownloader.kt':'b4c3d46382586fe5fd450a341709b617b5c8d52434bbdb4a414fd97e03f76be1',
 'errorrecovery/ErrorRecoveryHandler.kt':'b0eb944df709af552d293e4a4f7cc5fc392e0a5eef840bd016b5f6a5b11bf152'
};
function instrument(root,token=process.env.GENESIS_PUBLIC_ANON_JWT){
 assert.match(token,/^[a-zA-Z0-9_-]+[.][a-zA-Z0-9_-]+[.][a-zA-Z0-9_-]+$/);
 const claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString());
 assert.equal(claims.role,'anon');
 assert.equal(claims.ref,'yhanxndaqbmuzbdqlblu');
 assert(claims.exp>Date.now()/1000);
 const base=path.join(root,'android/src/main/java/expo/modules/updates');
 const j='expo.modules.updates.GenesisJournal';
 const files=Object.keys(pins).map(name=>{
   const file=path.join(base,name),s=fs.readFileSync(file,'utf8');
   assert.equal(crypto.createHash('sha256').update(s).digest('hex'),pins[name],name+' changed');
   return [file,s];
 });
 function insert(i,needle,after){
   assert.equal(files[i][1].split(needle).length,2);
   files[i][1]=files[i][1].replace(needle,needle+'\n'+after);
 }
 insert(0,'fun initializeWithoutStarting(context: Context, useDeveloperSupport: Boolean) {','    if (!useDeveloperSupport) '+j+'.start(context)');
 insert(1,'this.launcher = launcher','    '+j+'.selected(launcher.launchedUpdate?.id, launcher.isUsingEmbeddedAssets, true)');
 insert(1,'this@StartupProcedure.launcher = launcher','        '+j+'.selected(launcher.launchedUpdate?.id, launcher.isUsingEmbeddedAssets, false)');
 insert(2,'return parseRemoteUpdateResponse(response)','');
 files[2][1]=files[2][1].replace('return parseRemoteUpdateResponse(response)\n','return parseRemoteUpdateResponse(response).also { parsed ->\n        '+j+'.offer(easClientID, parsed.manifestUpdateResponsePart?.update?.updateEntity?.id, parsed.directiveUpdateResponsePart != null, parsed.responseHeaderData?.manifestFilters?.optString("branchName"))\n      }');
 insert(3,'private fun handleContentAppeared() {','    '+j+'.outcome(true)');
 insert(3,'private fun maybeStartPipeline(exception: Exception) {','    '+j+'.outcome(false)');
 const gradle=path.join(root,'android/build.gradle');
 const source=fs.readFileSync(gradle,'utf8');
 assert.equal(crypto.createHash('sha256').update(source).digest('hex'),'d62ef4fb1f2c80039a8cbb61d1d4450f99c47cf6fe657bb6f868bc02a5f4eb15');
 for(const name of ['GenesisJournal.java','GenesisUpload.java'])
   fs.writeFileSync(path.join(base,name),fs.readFileSync(path.join(__dirname,name),'utf8').replace('__GENESIS_PUBLIC_ANON_JWT__',token),{flag:'wx'});
 fs.writeFileSync(gradle,source.replace('\ndependencies {','\ndependencies {\n  implementation "com.google.android.play:integrity:1.4.0"'));
 for(const [file,s] of files)fs.writeFileSync(file,s);
}
module.exports={instrument};
if(require.main===module){
 assert.equal(process.env.GENESIS_NATIVE_OBSERVER,'1');
 instrument(path.dirname(require.resolve('expo-updates/package.json')));
}
