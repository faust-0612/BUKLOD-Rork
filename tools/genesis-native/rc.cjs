'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {build,cli}=require('../../eas.json');
const project='23dad7d0-389a-406e-8dec-08965dab85d8';
const frozen='9d80398b07fbe988f188bd50eaca7c419c3c4958';
function resolveProfile(name,depth=0){
 assert(depth<5);
 const current=build[name];
 const parent=current.extends?resolveProfile(current.extends,depth+1):{};
 return {...parent,...current,env:{...parent.env,...current.env},android:{...parent.android,...current.android}};
}
function check(profile,source){
 const a=require('../../app.config.js');
 const saved={...process.env};
 try{
  Object.assign(process.env,profile.env);
  const c=a({config:{}});
  assert.equal(cli.appVersionSource,'local');
  assert.equal(profile.autoIncrement,false);
  assert.equal(profile.android.buildType,'app-bundle');
  assert.equal(profile.android.credentialsSource,'remote');
  assert.equal(profile.environment,'production');
  assert.equal(profile.channel,'production');
  assert.equal(profile.distribution,'store');
  assert.equal(c.extra.eas.projectId,project);
  assert.equal(c.android.package,'org.mzbministry.buklod');
  assert.equal(c.android.versionCode,33);
  assert.equal(c.version,'2.0.6');
  assert.equal(c.runtimeVersion,'2.0.6-genesis-observer-33');
  assert(c.plugins.includes('./tools/genesis-native/plugin.cjs'));
  for(const [key,value] of Object.entries(source))assert.equal(profile.env[key],value,key);
  for(const key of ['EXPO_PUBLIC_BUKLOD_ARENA_RANKED_ENABLED','EXPO_PUBLIC_BUKLOD_ARENA_EXPERIMENTAL','EXPO_PUBLIC_BUKLOD_GENESIS_SHARED_BACKEND_REVIEW','EXPO_PUBLIC_CHILDREN_TEACHING_ENABLED','EXPO_PUBLIC_POINTS_REWARDED_BONUS_ENABLED'])assert.equal(profile.env[key],'false',key);
  return c;
 }finally{process.env=saved;}
}
function frozenSource(){
 const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
 git('merge-base','--is-ancestor',frozen,'HEAD');
 const changed=git('diff','--no-renames','--name-only',frozen,'HEAD','--','src','modules','plugins','assets','package.json','package-lock.json','google-services.production.json','scripts/genesis-206-ci-export.cjs');
 assert.equal(changed,'','Frozen client source or dependencies changed');
 const original=JSON.parse(git('show',frozen+':eas.json')).build['season2-genesis-production-aab'];
 const expected=require('../../scripts/genesis-206-ci-export.cjs').resolveExportEnv(
   {APP_VARIANT:'production',BUKLOD_APP_TARGET:'main',EXPO_PUBLIC_APP_ENV:'production'},true);
 assert.deepEqual(original,build['season2-genesis-production-aab']);
 delete expected.EXPO_NO_DOTENV;
 return expected;
}
function clientJWT(env){
 const jwt=env.GENESIS_PUBLIC_ANON_JWT||env.EXPO_PUBLIC_SUPABASE_ANON_KEY||env.SUPABASE_ANON_KEY;
 if(!jwt)return null;
 const d=JSON.parse(Buffer.from(jwt.split('.')[1],'base64url'));
 assert(d.role==='anon'&&d.ref==='yhanxndaqbmuzbdqlblu'&&d.exp>Date.now()/1000);
 return jwt;
}
if(require.main===module){
 const profile=resolveProfile('genesis-observer-33');
 const c=check(profile,frozenSource());
 const e=process.env;
 assert(e.EXPO_PUBLIC_SUPABASE_URL==='https://yhanxndaqbmuzbdqlblu.supabase.co');
 assert(e.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.startsWith('sb_publishable_'));
 assert(/^ca-app-pub-\d{16}~\d+$/.test(e.ADMOB_ANDROID_APP_ID)&&!e.ADMOB_ANDROID_APP_ID.startsWith('ca-app-pub-3940256099942544~'));
 assert(JSON.parse(fs.readFileSync(c.android.googleServicesFile)).client.some(x=>x.client_info.android_client_info?.package_name===c.android.package));
 console.log('MAIN identity, frozen source and consolidated flags confirmed');
 console.log('Observer gateway credential available:',Boolean(clientJWT(e)));
}
module.exports={resolveProfile,check,clientJWT};
