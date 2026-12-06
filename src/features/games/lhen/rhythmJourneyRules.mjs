/** Deterministic non-credit rhythm charts with increasingly demanding timing. */
export const RHYTHM_TIERS=Object.freeze([
 {name:'Foundation',gap:640,perfect:85,good:180,hold:0},
 {name:'Tempo',gap:520,perfect:75,good:155,hold:280},
 {name:'Virtuoso',gap:445,perfect:65,good:130,hold:330},
]);
export function makeRhythmChart(level,seed){
 const tier=RHYTHM_TIERS[level];
 if(!tier||!Number.isInteger(seed))throw Error('Invalid rhythm chart');
 let x=seed|0||1;
 const next=()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return x>>>0;};
 let time=1000;
 return Array.from({length:16},(_,i)=>{
  const hold=tier.hold>0&&i%4===3?tier.hold:0;
  const beat={time,accent:i%4===0,hold};
  time+=tier.gap+(next()%5-2)*35+(hold?hold+80:0);
  return beat;
 });
}
export function judgeRhythmTiming(level,beat,pressedAt,releasedAt){
 const tier=RHYTHM_TIERS[level];
 if(!tier||!beat||!Number.isFinite(pressedAt))return 'miss';
 const startError=Math.abs(pressedAt-beat.time);
 const endError=beat.hold?Math.abs(releasedAt-(beat.time+beat.hold)):0;
 if(beat.hold&&(!Number.isFinite(releasedAt)||releasedAt<pressedAt))return 'miss';
 const error=Math.max(startError,endError);
 return error<=tier.perfect?'perfect':error<=tier.good?'good':'miss';
}
