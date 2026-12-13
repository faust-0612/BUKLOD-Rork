// Decorative-only deterministic scene sampler; no persistent state or game authority.
export function livingBudget(quality){return quality==="full"?{fps:20,limit:8}:quality==="balanced"?{fps:12,limit:4}:{fps:0,limit:0}}
function validClip(c){return !!c&&["columns","rows","frames","fps"].every(k=>Number.isSafeInteger(c[k])&&c[k]>=1)&&c.columns<=16&&c.rows<=16&&c.frames<=c.columns*c.rows&&c.fps<=30;}
export function sampleActor(actor,elapsedMs){
 const {path}=actor;
 const time=Math.max(0,Number.isFinite(elapsedMs)?elapsedMs:0)+actor.offsetMs;
 const total=path.reduce((s,p)=>s+p.ms,0);
 let local=((time%total)+total)%total,index=0;
 while(index<path.length-1&&local>=path[index].ms){local-=path[index].ms;index++}
 const a=path[index],b=path[(index+1)%path.length],t=local/a.ms;
 const x=a.x+(b.x-a.x)*t,y=a.y+(b.y-a.y)*t;
 const direction=a.direction??(b.x<a.x?'left':'right');
 const action=a.action??((a.x===b.x&&a.y===b.y)?'idle':'walk');
 const candidate=actor.animations?.[action]?.[direction]??actor.animations?.idle?.[direction];
 const selected=candidate&&typeof candidate.assetId==='string'&&validClip(candidate.clip)?candidate:null;
 const clip=selected?.clip??actor.clip;
 const frame=Math.floor((selected?local:time)*clip.fps/1000)%clip.frames;
 return {id:actor.id,x,y,frame,column:frame%clip.columns,row:Math.floor(frame/clip.columns),depth:y,flip:!selected&&actor.mirrorX&&b.x<a.x,assetId:selected?.assetId??actor.assetId,clip};
}
export function validActor(a){
 return !!a&&typeof a.id==="string"&&typeof a.assetId==="string"&&Number.isFinite(a.offsetMs)&&a.offsetMs>=0&&Number.isFinite(a.size)&&a.size>=8&&a.size<=160&&Number.isFinite(a.opacity)&&a.opacity>=0&&a.opacity<=1&&Array.isArray(a.path)&&a.path.length>=2&&a.path.length<=32&&a.path.every(p=>!!p&&[p.x,p.y,p.ms].every(Number.isFinite)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1&&p.ms>=100&&p.ms<=60000)&&validClip(a.clip);
}
export function sampleWorld(actors,elapsedMs,quality){
 const seen=new Set();
 return actors.filter(a=>{if(!validActor(a)||seen.has(a.id))return false;seen.add(a.id);return true}).slice(0,livingBudget(quality).limit).map(a=>sampleActor(a,elapsedMs)).sort((a,b)=>a.depth-b.depth||a.id.localeCompare(b.id));
}
