import assert from 'node:assert/strict';
export function parseChannelView(value, expected='connect-production'){
  // EAS channel:view emits {currentPage: channelWithNewBranches}.
  // Older/direct response shapes are accepted only when their identity is exact.
  const c=value?.currentPage??value;
  assert.ok(c && typeof c==='object' && !Array.isArray(c),'Invalid channel view object');
  assert.equal(c.name,expected,'Unexpected channel name');
  assert.ok(typeof c.id==='string' && c.id.length>0,'Missing channel ID');
  assert.ok(Array.isArray(c.updateBranches),'Missing mapped branch records');
  return {channel:c.name,id:c.id,isPaused:c.isPaused??null,branchMapping:c.branchMapping??null,branches:c.updateBranches.map(b=>({id:b.id,name:b.name,latestUpdateGroup:b.latestUpdateGroup??null}))};
}
