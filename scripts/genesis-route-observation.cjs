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
  const appId='23dad7d0-389a-406e-8dec-08965dab85d8';
  const query='query ViewBranch($appId: String!, $name: String!) { app { byId(appId: $appId) { id updateBranchByName(name: $name) { id name } } } }';
  fetch('https://api.expo.dev/graphql',{method:'POST',redirect:'error',headers:{authorization:'Bearer '+process.env.EXPO_TOKEN,'content-type':'application/json'},body:JSON.stringify({query,variables:{appId,name:policy.branch}}),signal:AbortSignal.timeout(15000)}).then(async res=>{
    assert(res.ok);
    const data=await res.json();
    assert(!data.errors);
    const app=data.data.app.byId;
    assert.equal(app.id,appId);
    assert.equal(app.updateBranchByName,null);
    console.log('Verified candidate branch absent',policy.branch);
  });
}
