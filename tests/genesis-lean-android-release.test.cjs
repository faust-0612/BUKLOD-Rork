const test=require('node:test'),assert=require('node:assert/strict');
const check=require('../scripts/genesis-lean-android-release.cjs');
test('protect candidate identity and reject drift or inherited publication authority',()=>{
 const bytes=Buffer.from('yhanxndaqbmuzbdqlblu.supabase.co'),sha='f'.repeat(40);
 const r={sha,package:'org.mzbministry.buklod',runtime:'2.0.6-genesis-production-rc',publicationAuthorized:false,
 flags:{EXPO_PUBLIC_BUKLOD_ACADEMY_ENABLED:'true',EXPO_PUBLIC_SALIKSIK_ENABLED:'true'},
 bundleSha256:require('node:crypto').createHash('sha256').update(bytes).digest('hex')};
 assert.equal(check(r,sha,bytes),r.bundleSha256);
 for(const k of Object.keys(r))assert.throws(()=>check({...r,[k]:true},sha,bytes));
 assert.throws(()=>check(r,sha,Buffer.concat([bytes,bytes])));
});
