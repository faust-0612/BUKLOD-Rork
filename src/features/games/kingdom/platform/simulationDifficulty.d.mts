export const KINGDOM_SIMULATION_TIERS:readonly string[];
export function kingdomSimulationGoals(tier:number):{
 farmCrates:number;farmScore:number;farmExtraSpoilage:number;treasuryCoverageBonus:number;treasuryAverage:number;treasuryHealth:number;treasuryFullCoverage:boolean;
 enterpriseValue:number;enterpriseTrust:number;enterpriseProduceCost:number;enterpriseProcessCost:number;enterpriseExpandCost:number;
 villageAverage:number;villageMaxCritical:number;
};
export function kingdomScenarioShuffle<T>(values:readonly T[],seed:number):T[];
