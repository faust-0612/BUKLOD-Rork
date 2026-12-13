'use strict';
const a=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const eas=require('../eas.json'),configure=require('../app.config.js');
const profile=eas.build['season2-genesis-production-aab'];
const saved={...process.env};
function cfg(values){for(const k of Object.keys(profile.env))delete process.env[k];Object.assign(process.env,values);return configure({config:{}});}
const prod=cfg({...profile.env,EAS_PROJECT_ID:'23dad7d0-389a-406e-8dec-08965dab85d8',ADMOB_ANDROID_APP_ID:'ca-app-pub-1111111111111111~1111111111'});
a.equal(prod.android.package,'org.mzbministry.buklod');a.equal(prod.android.versionCode,32);
a.equal(prod.version,'2.0.6');a.equal(prod.runtimeVersion,'2.0.6-genesis-production-rc');
a.equal(prod.android.googleServicesFile,'./google-services.production.json');
a.equal(prod.extra.eas.projectId,'23dad7d0-389a-406e-8dec-08965dab85d8');
a.equal(prod.extra.appEnvironment,'production');a.equal(prod.extra.appTarget,'main');
a.equal(prod.icon,'./assets/season2/genesis/genesis-green-b-transparent.png');
a.ok(prod.plugins.includes('./plugins/withBuklodGodotArenaPack.js'));
a.equal(profile.android.buildType,'app-bundle');a.equal(profile.channel,'production');a.equal(profile.android.credentialsSource,'remote');
a.equal(profile.environment,'production');a.equal(profile.distribution,'store');
for(const k of ['EXPO_PUBLIC_BUKLOD_ARENA_RANKED_ENABLED','EXPO_PUBLIC_BUKLOD_ARENA_EXPERIMENTAL','EXPO_PUBLIC_BUKLOD_GENESIS_SHARED_BACKEND_REVIEW','EXPO_PUBLIC_BUKLOD_SEASON2_GENESIS_PREVIEW','EXPO_PUBLIC_BUKLOD_ACADEMY_ENABLED','EXPO_PUBLIC_BUKLOD_SALIKSIK_ENABLED','EXPO_PUBLIC_CHILDREN_TEACHING_ENABLED','EXPO_PUBLIC_POINTS_REWARDED_BONUS_ENABLED'])a.equal(profile.env[k],'false',k);
const stage=cfg({...profile.env,APP_VARIANT:'staging',EXPO_PUBLIC_APP_ENV:'staging',EXPO_PUBLIC_BUKLOD_SEASON2_GENESIS_PREVIEW:'true',EXPO_PUBLIC_BUKLOD_GENESIS_PRODUCTION_RC:'false'});
a.equal(stage.android.package,'org.mzbministry.buklod.staging');a.equal(stage.runtimeVersion,'2.0.6-genesis-godot-ota');a.equal(stage.android.versionCode,18);
const legacy=cfg({APP_VARIANT:'production',EXPO_PUBLIC_APP_ENV:'production'});a.equal(legacy.runtimeVersion,'1.3.2');a.equal(legacy.android.versionCode,30);
const classroom=cfg({...profile.env,BUKLOD_APP_TARGET:'classroom'});a.equal(classroom.android.package,'org.mzbministry.buklod.classroom');a.equal(classroom.runtimeVersion,'1.3.0');
a.throws(()=>cfg({...profile.env,EXPO_PUBLIC_BUKLOD_ARENA_RANKED_ENABLED:'true'}));
for(const k of Object.keys(process.env))delete process.env[k];Object.assign(process.env,saved);
if(process.argv.includes('--environment')){
 Object.assign(process.env,profile.env);
 const live=configure({config:{}});
 a.equal(live.extra.eas.projectId,'23dad7d0-389a-406e-8dec-08965dab85d8');
 a.equal(process.env.EXPO_PUBLIC_SUPABASE_URL,'https://yhanxndaqbmuzbdqlblu.supabase.co');
 a.match(process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY||'',/^sb_publishable_/);
 a.match(process.env.ADMOB_ANDROID_APP_ID||'',/^ca-app-pub-\d{16}~\d+$/);
 a.ok(!process.env.ADMOB_ANDROID_APP_ID.startsWith('ca-app-pub-3940256099942544~'));
 const firebase=JSON.parse(fs.readFileSync('google-services.production.json','utf8'));
 a.ok(firebase.client.some(x=>x.client_info.android_client_info?.package_name===live.android.package),'Production Firebase registration missing');
}
console.log('GENESIS_PRODUCTION_AAB_CONFIG_PASS (source only; no Play release authorization)');
