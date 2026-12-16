const assert=require('node:assert/strict'), inspect=require('../scripts/genesis-route-observation.cjs');
const id=require('node:crypto').randomUUID(), baseId=require('node:crypto').randomUUID();
const c={id,name:'production',updateBranches:[{id:baseId,name:'production'}],branchMapping:{version:0,data:[{branchId:baseId,branchMappingLogic:'true'}]}};
assert.deepEqual(inspect({currentPage:c}),{channelId:id,baseId});
for(const delta of [{isPaused:true},{name:'preview'},{id:'invalid'},{branchMapping:{version:0,data:[]}}])assert.throws(()=>inspect({...c,...delta}));
