import test from 'node:test';
import assert from 'node:assert/strict';
import {kingdomDropCell,kingdomSwipeDirection} from '../src/features/games/kingdom/platform/gestureRules.mjs';
import {buildKingdomOfflineLevel} from '../src/features/games/kingdom/platform/kingdomOfflineGenerator.mjs';
import {readFileSync} from 'node:fs';
test('drop rejects outside board, padding, gaps and invalid dimensions',()=>{
 const b={x:20,y:50,width:115,height:115};
 assert.deepEqual(kingdomDropCell(28,58,b,4),{row:0,col:0});
 assert.equal(kingdomDropCell(19,58,b,4),null);
 assert.equal(kingdomDropCell(27+23.5,58,b,4),null);
 assert.equal(kingdomDropCell(130,150,b,4),null);
 assert.equal(kingdomDropCell(NaN,50,b,4),null);
 assert.deepEqual(kingdomDropCell(108,138,b,4),{row:3,col:3});
 assert.equal(kingdomSwipeDirection(10,10),null);
 assert.equal(kingdomSwipeDirection(80,10),'right');
});
test('offline difficulty and variety increase without breaking deterministic retries',()=>{
 const game='jawo-trail-maze',user='account-A';
 const easy=buildKingdomOfflineLevel(game,1,user),hard=buildKingdomOfflineLevel(game,128,user);
 assert.ok(hard[0].visualTokens.length>easy[0].visualTokens.length);
 assert.ok(hard[1].visualTokens.length>easy[1].visualTokens.length);
 const missions=new Set();
 for(let level=1;level<=200;level++){
  const q=buildKingdomOfflineLevel(game,level,user);
  assert.deepEqual(q,buildKingdomOfflineLevel(game,level,user));
  for(const item of q){assert.equal(new Set(item.choices).size,4);assert.ok(item.answer_index>=0&&item.answer_index<4);}
  missions.add(q[2].prompt.replace(/\\d+/g,'#'));
 }
 assert.ok(missions.size>8);
});
test('gesture inputs use canonical game engines and seeded replay layouts',()=>{
 const read=p=>readFileSync(new URL('../src/features/games/'+p,import.meta.url),'utf8');
 assert.match(read('jawo/TrailMazeGameV1.tsx'),/travelRef\.current\(direction\)/);
 assert.match(read('mitch/BlockForgeGameV1.tsx'),/if\(cell\)putRef\.current\(cell.row,cell.col,slot\)/);
 assert.match(read('jawo/trailMazeRules.ts'),/Math.imul\(variation/);
 assert.match(read('kingdom/platform/mergeRules.ts'),/Math.imul\(variation/);
});
