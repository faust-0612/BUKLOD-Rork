/** Game-only difficulty settings; no account/reward authority. */
export const KINGDOM_SIMULATION_TIERS=Object.freeze(['Foundation','Explorer','Mastery']);
export function kingdomSimulationGoals(tier){
 if(!Number.isInteger(tier)||tier<0||tier>2)throw Error('Invalid difficulty');
 return {farmCrates:12+3*tier,farmScore:700+70*tier,farmExtraSpoilage:tier*.02,
  treasuryCoverageBonus:50*tier,treasuryAverage:42+4*tier,treasuryHealth:30+3*tier,treasuryFullCoverage:tier>0,
  enterpriseValue:720+90*tier,enterpriseTrust:18+4*tier,enterpriseProduceCost:22+2*tier,enterpriseProcessCost:14+tier,enterpriseExpandCost:10*tier,
  villageAverage:48+4*tier,villageMaxCritical:tier===0?1:0};
}
export function kingdomScenarioShuffle(values,seed){
 if(!Array.isArray(values)||!Number.isInteger(seed))throw Error('Invalid scenario');
 const out=[...values];if(!seed)return out;
 let x=seed|0||1;for(let i=out.length-1;i>0;i--){x^=x<<13;x^=x>>>17;x^=x<<5;const j=(x>>>0)%(i+1);[out[i],out[j]]=[out[j],out[i]];}
 return out;
}
