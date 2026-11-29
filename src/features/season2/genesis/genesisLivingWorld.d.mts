export type LivingQuality='full'|'balanced'|'minimal';
export type LivingActor={id:string;assetId:string;offsetMs:number;size:number;opacity:number;mirrorX?:boolean;path:readonly {x:number;y:number;ms:number}[];clip:{columns:number;rows:number;frames:number;fps:number}};
export type LivingSample={id:string;x:number;y:number;frame:number;column:number;row:number;depth:number;flip?:boolean};
export function livingBudget(quality:LivingQuality):{fps:number;limit:number};
export function validActor(a:unknown):boolean;
export function sampleActor(actor:LivingActor,elapsedMs:number):LivingSample;
export function sampleWorld(actors:readonly LivingActor[],elapsedMs:number,quality:LivingQuality):LivingSample[];
