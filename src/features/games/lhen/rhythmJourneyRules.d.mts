export type RhythmBeat={time:number;accent:boolean;hold:number};
export const RHYTHM_TIERS:readonly {name:string;gap:number;perfect:number;good:number;hold:number}[];
export function makeRhythmChart(level:number,seed:number):RhythmBeat[];
export function judgeRhythmTiming(level:number,beat:RhythmBeat,pressedAt:number,releasedAt?:number):'perfect'|'good'|'miss';
