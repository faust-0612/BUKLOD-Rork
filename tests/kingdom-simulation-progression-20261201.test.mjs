import test from 'node:test';
import assert from 'node:assert/strict';
import {kingdomSimulationGoals,kingdomScenarioShuffle} from '../src/features/games/kingdom/platform/simulationDifficulty.mjs';
import {readFileSync} from 'node:fs';
test('actual simulation goals increase across saved difficulty levels',()=>{
 const levels=[0,1,2].map(kingdomSimulationGoals);
 for(const key of ['farmCrates','farmScore','farmExtraSpoilage','treasuryCoverageBonus','treasuryAverage','treasuryHealth','enterpriseValue','enterpriseTrust','enterpriseProduceCost','enterpriseProcessCost','enterpriseExpandCost','villageAverage']){
  assert.ok(levels[1][key]>levels[0][key]);assert.ok(levels[2][key]>levels[1][key]);
 }
 assert.equal(levels[0].treasuryFullCoverage,false);assert.equal(levels[2].treasuryFullCoverage,true);
 assert.equal(levels[2].villageMaxCritical,0);
 assert.throws(()=>kingdomSimulationGoals(3));
});
test('scenario shuffle preserves every authored asset and is deterministic',()=>{
 const needs=[92,76,68,84,72];const variants=new Set();
 for(let seed=1;seed<=100;seed++){
  const next=kingdomScenarioShuffle(needs,seed);assert.deepEqual([...next].sort(),[...needs].sort());
  assert.deepEqual(next,kingdomScenarioShuffle(needs,seed));variants.add(next.join(','));
 }
 assert.ok(variants.size>20);
});
test('local unlocks use actual win outcomes and account-scoped storage',()=>{
 const read=p=>readFileSync(new URL('../src/features/games/'+p,import.meta.url),'utf8');
 const hook=read('kingdom/platform/KingdomLocalDifficulty.tsx');
 assert.ok(hook.includes("user.id+'/'+gameId"));assert.ok(hook.includes('if(!won||!old.ready'));
 for(const p of ['angel/KingdomTreasuryGameV1.tsx','vhen/FarmToMarketGameV1.tsx','phan/EnterpriseBuilderGameV1.tsx','elesur/VillageBuilderGameV1.tsx']){
  const ui=read(p);assert.ok(ui.includes('difficulty.complete(!failed)'));assert.ok(ui.includes('KingdomDifficultyPicker'));
 }
});
