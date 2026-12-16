const assert = require('node:assert/strict');
const policy = require('./genesis-release-policy.cjs');
function inspect(input) {
  const c=input.currentPage ?? input;
  assert.equal(c.name,'production');
  assert.match(c.id,/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
  assert(!c.isPaused);
  const b=c.updateBranches.find(b=>b.name==='production');
  assert(b && b.id!==c.id);
  assert.deepEqual(typeof c.branchMapping==='string'?JSON.parse(c.branchMapping):c.branchMapping,policy.route(b.id,null,0));
  return {channelId:c.id,baseId:b.id};
}
module.exports=inspect;
if(require.main===module){
  const {parseToolJson}=require('./promote-protected-genesis-android.cjs');
  const raw=require('node:child_process').execFileSync('npx',['--yes','eas-cli@21.1.0','channel:view','production','--limit','10','--json','--non-interactive'],{encoding:'utf8',stdio:['ignore','pipe','ignore']});
  console.log(JSON.stringify(inspect(parseToolJson(raw,'channel'))));
}
