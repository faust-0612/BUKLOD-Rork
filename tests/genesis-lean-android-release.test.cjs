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
test('approved Kingdom fallback has immutable history and a pinned checksum',()=>{
 const fs=require('node:fs');
 const workflow=fs.readFileSync('.github/workflows/genesis-production-android-rc.yml','utf8');
 assert.match(workflow,/fetch-depth: 0\s+persist-credentials: false/);
 const fallback=fs.readFileSync('scripts/restore-genesis-206-approved-ota-pack.sh','utf8');
 assert.match(fallback,/git merge-base --is-ancestor/);
 assert.ok(workflow.includes(fallback.match(/^sha=([0-9a-f]{64})$/m)[1]));
});
