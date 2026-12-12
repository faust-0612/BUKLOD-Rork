export const KINGDOM_TIERS:readonly string[];
export const MISSION_COUNT:number;
export const RESOURCES:readonly ('wood'|'stone'|'food')[];
export type Mission={index:number;size:number;targets:number[];moves:number;stock:number[];cells:{resource:'wood'|'stone'|'food';yield:number;id:number;used:boolean}[];status:'playing'|'won'|'lost'};
export function normalizeProgress(value:unknown):number;
export function worldPosition(value:number):{completed:number;tier:number;mission:number;finished:boolean};
export function createMission(index:number):Mission;
export function harvest(run:Mission,id:number):Mission;
export function createLivingKingdomStore(storage:{getItem(key:string):Promise<string|null>;setItem(key:string,value:string):Promise<unknown>}):{read(owner:string):Promise<number>;complete(owner:string,run:Mission):Promise<number>};
