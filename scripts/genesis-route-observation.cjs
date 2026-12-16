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
  const profile=require('../eas.json').build['season2-genesis-production-aab'];
  assert.equal(profile.channel,'production');
  Object.assign(process.env,profile.env);
  const cli=(...args)=>{
    const result=require('node:child_process').spawnSync('npx',['--yes','eas-cli@21.1.0',...args,'--json','--non-interactive'],{encoding:'utf8',timeout:120000});
    if(result.status!==0){
      const reason=['not logged in','not authorized','Invalid','Unexpected argument','not found','Cannot find module','config','permission','ENOTFOUND','ETIMEDOUT','Unauthorized','GraphQL','not a valid command'].filter(s=>(result.stderr+result.stdout).toLowerCase().includes(s.toLowerCase()));
      throw Error('Read failed '+args[0]+' '+reason.join(','));
    }
    return parseToolJson(result.stdout,args[0]);
  };
  const route=cli('channel:view','production','--limit','10');
  console.log('Envelope',Object.keys(route).filter(k=>['id','currentPage','branchMapping','name'].includes(k)));
  console.log(JSON.stringify(inspect(route)));
  const branches=cli('branch:list','--limit','100');
  const rows=branches.currentPage??branches;
  assert(Array.isArray(rows));
  console.log('Candidate search',rows.length,rows.some(b=>b.name===policy.branch),Boolean(branches.nextPage));
}
