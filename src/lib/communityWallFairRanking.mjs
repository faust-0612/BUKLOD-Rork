// Internal ranking reference. Only pass server-authorized candidates and verified aggregate signals. Never expose anonymous owner keys. Not wired to the live feed.
export function rankFairFeed(candidates, options) {
  const {seed, asOf, previousTop = [], limit = 500} = options;
  if (typeof seed !== "string" || !seed || !Number.isFinite(asOf)) throw new TypeError("session seed and frozen time required");
  if (!Number.isInteger(limit) || limit < 1 || limit > 500 || candidates.length > 500) throw new RangeError("bounded pool required");
  const prior = new Set(previousTop.slice(0,10)), used = new Set(), out = [];
  const bounded = (v, max) => Number.isFinite(v) ? Math.min(max, Math.max(0,v)) : 0;
  const hash = (s) => { let h=2166136261; for(let i=0;i<s.length;i++) { h=Math.imul(h^s.charCodeAt(i),16777619); } h^=h>>>16; h=Math.imul(h,0x85ebca6b); h^=h>>>13; h=Math.imul(h,0xc2b2ae35); h^=h>>>16; return ((h>>>0)+1)/4294967297; };
  const rows = [...new Map(candidates.filter(p=>typeof p.id==="string" && p.id && Number.isFinite(p.createdAt) && p.createdAt<=asOf).map(p=>[p.id,p])).values()].map(p=>{
    const age=(asOf-p.createdAt)/3600000;
    const views=bounded(p.verifiedImpressions,1e6);
    const engagement=bounded(p.distinctVerifiedEngagers,1e4);
    const popular=(1+Math.log1p(engagement))*(1+Math.min(1,engagement/(views+20)))*Math.exp(-age/336);
    return {p,age, weights:{trending:popular,fresh:Math.exp(-age/48),discovery:(p.seen?0.15:1)/(1+Math.log1p(views)),relevant:bounded(p.relevance,1),rediscovery:popular}};
  });
  const lanes=["trending","fresh","discovery","relevant","trending","fresh","discovery","trending","fresh","discovery","relevant","trending","fresh","discovery","trending","fresh","discovery","relevant","trending","rediscovery"];
  const availableNovel=rows.filter(x=>!prior.has(x.p.id)).length;
  const target=Math.min(3,availableNovel,limit);
  let novel=0;
  const poolFor=(lane,x)=>lane==="trending"?x.p.distinctVerifiedEngagers>0:lane==="fresh"?x.age<=72:lane==="discovery"?!x.p.seen:lane==="relevant"?x.weights.relevant>0:x.age>=72&&x.p.distinctVerifiedEngagers>0;
  for(let i=0;i<Math.min(limit,rows.length);i++){
    let remaining=rows.filter(x=>!used.has(x.p.id));
    if(i<10 && novel<target && Math.min(10,limit)-i<=target-novel) remaining=remaining.filter(x=>!prior.has(x.p.id));
    const last=out[out.length-1];
    const distinct=remaining.filter(x=>!last?.authorKey||!x.p.authorKey||x.p.authorKey!==last.authorKey);
    if(distinct.length)remaining=distinct;
    const lane=lanes[i%lanes.length];
    const eligible=remaining.filter(x=>poolFor(lane,x));
    const pool=eligible.length?eligible:remaining;
    let best=null,bestScore=Infinity;
    for(const x of pool){
      const weight=Math.max(0.001,eligible.length?x.weights[lane]:x.weights.discovery+x.weights.fresh+x.weights.trending);
      const novelty=i<10&&prior.has(x.p.id)?0.25:1;
      const score=-Math.log(hash(JSON.stringify([seed,lane,i,x.p.id])))/(weight*novelty);
      if(score<bestScore||(score===bestScore&&x.p.id<best.p.id)){best=x;bestScore=score;}
    }
    if(!best)break;
    used.add(best.p.id);out.push(best.p);if(i<10&&!prior.has(best.p.id))novel++;
  }
  return out.map(p=>p.id);
}
