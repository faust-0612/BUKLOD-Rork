const test=require('node:test'),assert=require('node:assert/strict');
const {resolveProfile,check,clientJWT}=require('../tools/genesis-native/rc.cjs');
test('33 preserves remote signing, all consolidated Android flags and financial isolation',()=>{
 const p=resolveProfile('genesis-observer-33');
 const expected={...require('../eas.json').build['season2-genesis-production-aab'].env,EXPO_PUBLIC_BUKLOD_ACADEMY_ENABLED:'true',EXPO_PUBLIC_SALIKSIK_ENABLED:'true'};
 const actual=check(p,expected);
 assert.equal(actual.android.versionCode,33);
 for(const delta of [{autoIncrement:true},{android:{...p.android,credentialsSource:'local'}},{channel:'staging'}])assert.throws(()=>check({...p,...delta},expected));
 for(const key of ['EXPO_PUBLIC_BUKLOD_ACADEMY_ENABLED','EXPO_PUBLIC_SALIKSIK_ENABLED','EXPO_PUBLIC_BUKLOD_ARENA_RANKED_ENABLED','EXPO_PUBLIC_POINTS_REWARDED_BONUS_ENABLED'])
   assert.throws(()=>check({...p,env:{...p.env,[key]:expected[key]==='true'?'false':'true'}},expected));
});
test('receiver accepts only a current project-specific anonymous client JWT',()=>{
 const jwt=o=>'e30.'+Buffer.from(JSON.stringify({ref:'yhanxndaqbmuzbdqlblu',role:'anon',exp:3000000000,...o})).toString('base64url')+'.fixture';
 assert.equal(clientJWT({GENESIS_PUBLIC_ANON_JWT:jwt({})}),jwt({}));
 for(const d of [{role:'service_role'},{ref:'wrong'},{exp:0}])assert.throws(()=>clientJWT({GENESIS_PUBLIC_ANON_JWT:jwt(d)}));
 assert.equal(clientJWT({}),null);
});
