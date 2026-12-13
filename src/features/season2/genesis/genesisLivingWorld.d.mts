export type LivingQuality='full'|'balanced'|'minimal';
export type LivingClip={columns:number;rows:number;frames:number;fps:number};
export type LivingDirection='left'|'right';
export type LivingActor={id:string;assetId:string;offsetMs:number;size:number;opacity:number;mirrorX?:boolean;path:readonly {x:number;y:number;ms:number;action?:string;direction?:LivingDirection}[];clip:LivingClip;animations?:Readonly<Record<string,Partial<Record<LivingDirection,{assetId:string;clip:LivingClip}>>>>};
export type LivingSample={id:string;x:number;y:number;frame:number;column:number;row:number;depth:number;flip?:boolean;assetId:string;clip:LivingClip};
export function livingBudget(quality:LivingQuality):{fps:number;limit:number};
export function validActor(a:unknown):boolean;
export function sampleActor(actor:LivingActor,elapsedMs:number):LivingSample;
export function sampleWorld(actors:readonly LivingActor[],elapsedMs:number,quality:LivingQuality):LivingSample[];
