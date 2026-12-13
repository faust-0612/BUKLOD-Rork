import test from 'node:test';
import assert from 'node:assert/strict';
import {makeRhythmChart,judgeRhythmTiming,RHYTHM_TIERS} from '../src/features/games/lhen/rhythmJourneyRules.mjs';
import {createDominoRound,dominoChainValid} from '../src/features/games/elesur/dominoRules.ts';
test('rhythm charts vary, maintain nonoverlap and unlock genuine hold mechanics',()=>{
 for(let seed=1;seed<=30;seed++)for(let level=0;level<3;level++){
  const chart=makeRhythmChart(level,seed);
  assert.equal(chart.length,16);assert.deepEqual(chart,makeRhythmChart(level,seed));
  assert.equal(chart.filter(b=>b.hold).length,level===0?0:4);
  for(let i=0;i<chart.length;i++){
   const b=chart[i],window=RHYTHM_TIERS[level].good;
   if(i>0)assert.ok(b.time-chart[i-1].time-chart[i-1].hold>2*window);
   assert.equal(judgeRhythmTiming(level,b,b.time,b.time+b.hold),'perfect');
   assert.equal(judgeRhythmTiming(level,b,b.time+500,b.time+b.hold+500),'miss');
   if(b.hold)assert.equal(judgeRhythmTiming(level,b,b.time,b.time),'miss');
  }
 }
 assert.notDeepEqual(makeRhythmChart(2,1),makeRhythmChart(2,2));
});
test('domino replay deals maintain a full unique deck',()=>{
 for(let seed=1;seed<=30;seed++)for(let round=0;round<3;round++){
  const state=createDominoRound(round,seed);
  assert.equal(new Set([...state.hands.flat(),...state.stock,...state.chain.map(x=>x.id)]).size,28);
  assert.equal(dominoChainValid(state),true);
 }
 assert.notDeepEqual(createDominoRound(0,1),createDominoRound(0,2));
});
