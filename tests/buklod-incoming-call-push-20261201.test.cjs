const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { stripTypeScriptTypes } = require('node:module');
const { runInNewContext } = require('node:vm');
const read = p => readFileSync(resolve(__dirname, '..', p), 'utf8');
const executable = stripTypeScriptTypes(read('src/utils/setPushConfig.ts'))
  .replace(/^import[\s\S]*?;\s*/gm, '')
  .replace(/\bexport\s+/g, '') + '\nsetPushConfig();';
function harness(env = {}, options = {}) {
  let cfg, created, tokenCalls = 0;
  const session = id => ({user:{id},access_token:'session',expires_at:Math.floor(Date.now()/1000)+300});
  let current = options.loggedOut ? null : session('member-a');
  runInNewContext(executable, {
    Platform:{OS:'android'}, __DEV__:false, process:{env}, console,
    AsyncStorage:{multiSet:async()=>{if(options.storageFailure)throw Error('storage unavailable')},
      multiGet:async()=>[['@buklod_stream_push_user_id','old-member']]},
    supabase:{auth:{
      getSession:async()=>({data:{session:current},error:options.sessionError?Error('unavailable'):null}),
      refreshSession:async()=>({data:{session:current},error:null})},
      functions:{invoke:async()=>{tokenCalls++;if(options.switchDuringToken)current=session('member-b');return {data:{token:'stream-token'},error:null}}}},
    rememberStreamApiKey:async()=>{}, resolveStreamApiKey:async()=>'key', resolvePersonDisplayName:(_,id)=>id,
    StreamVideoRN:{setPushConfig:x=>{cfg=x}}, StreamVideoClient:{getOrCreateInstance:x=>{created=x;return x}}
  });
  return {cfg,get created(){return created},get tokenCalls(){return tokenCalls},
    logout(){current=null},switchAccount(){current=session('member-b')}};
}
test('MAIN production, MAIN staging and standalone OTA fallback preserve Android FCM identity',()=>{
  assert.equal(harness({EXPO_PUBLIC_APP_ENV:'production'}).cfg.android.pushProviderName,'firebase-video-production');
  assert.equal(harness({EXPO_PUBLIC_APP_ENV:'staging'}).cfg.android.pushProviderName,'firebase-video-staging');
  assert.equal(harness({EXPO_PUBLIC_APP_ENV:'staging',EXPO_PUBLIC_BUKLOD_APP_TARGET:'connect'}).cfg.android.pushProviderName,'firebase-video-production');
  assert.equal(harness({EXPO_PUBLIC_STREAM_ANDROID_PUSH_PROVIDER_NAME:'explicit'}).cfg.android.pushProviderName,'explicit');
});
test('valid cold-start session still works if cached identity write fails',async()=>{
  const h=harness({}, {storageFailure:true}), c=await h.cfg.createStreamVideoClient();
  assert.equal(c.user.id,'member-a');
  assert.equal(await c.tokenProvider(),'stream-token');
  assert.equal(h.tokenCalls,1);
});
test('logged-out or unavailable session never resurrects cached identity',async()=>{
  for(const options of [{loggedOut:true},{sessionError:true}]){
    const h=harness({},options);
    assert.equal(await h.cfg.createStreamVideoClient(),undefined);
    assert.equal(h.created,undefined);
    assert.equal(h.tokenCalls,0);
  }
});
test('token request rejects logout and account switching before or during retrieval',async()=>{
  for(const change of ['logout','switchAccount']){
    const h=harness(),c=await h.cfg.createStreamVideoClient();
    h[change]();
    await assert.rejects(c.tokenProvider(),/session no longer matches/);
    assert.equal(h.tokenCalls,0);
  }
  const h=harness({}, {switchDuringToken:true}),c=await h.cfg.createStreamVideoClient();
  await assert.rejects(c.tokenProvider(),/recipient changed/);
});
test('scoped calls retain fresh IDs, exact roster, native ringing and signed-out missed-call guard',()=>{
  const caller=read('src/components/BuklodScopeCallLauncher.tsx');
  assert.match(caller,/buklod_connect_scope_call_members/);
  assert.match(caller,/ring: true/);
  assert.match(caller,/members:\s*freshRows\.map/);
  assert.match(read('src/lib/buklodStreamCall.ts'),/buklod-scope-\$\{safe \|\| 'scope'\}-\$\{buklodCallNonce\(\)\}/);
  const handler=read('src/utils/setFirebaseListeners.android.ts');
  assert.match(handler,/setBackgroundMessageHandler\(/);
  assert.match(handler,/await firebaseDataHandler\(/);
  assert.match(handler,/sessionError \|\| !sessionData\.session\?\.user\?\.id/);
  const entry=read('index.js');
  assert.ok(entry.indexOf('setPushConfig();')<entry.indexOf("import 'expo-router/entry'"));
});
