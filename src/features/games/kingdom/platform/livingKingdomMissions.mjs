// Local entertainment only. No reward or wallet authority.
export const KINGDOM_TIERS=Object.freeze(['Settlement','Village','Town','City','Kingdom']);
export const MISSION_COUNT=15;
export const RESOURCES=Object.freeze(['wood','stone','food']);
export function normalizeProgress(v){const n=Number(v);return Number.isSafeInteger(n)?Math.max(0,Math.min(15,n)):0;}
export function worldPosition(v){const n=normalizeProgress(v);return {completed:n,tier:Math.min(4,Math.floor(n/3)),mission:Math.min(15,n+1),finished:n===15};}
export function createMission(index){
 if(!Number.isInteger(index)||index<0||index>=MISSION_COUNT)throw Error('Invalid mission');
 const tier=Math.floor(index/3),size=tier<2?4:5;
 const targets=RESOURCES.map((_,i)=>2+tier+((index+i)%3===2?1:0));
 const optimal=targets.reduce((s,n)=>s+Math.ceil(n/2),0);
 const moves=optimal+Math.max(0,2-Math.floor(tier/2));
 const cells=[];
 for(let i=0;i<3;i++)for(let j=0;j<Math.ceil(targets[i]/2);j++)cells.push({resource:RESOURCES[i],yield:2});
 for(let i=0;cells.length<size*size;i++)cells.push({resource:RESOURCES[(i+index)%3],yield:i%4===0?0:1});
 let seed=(index+1)*7919;
 for(let i=cells.length-1;i>0;i--){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const j=seed%(i+1);[cells[i],cells[j]]=[cells[j],cells[i]];}
 return {index,size,targets,moves,stock:[0,0,0],cells:cells.map((t,id)=>({...t,id,used:false})),status:'playing'};
}
export function harvest(run,id){
 if(run.status!=='playing'||!Number.isInteger(id)||!run.cells[id]||run.cells[id].used)return run;
 const tile=run.cells[id],stock=[...run.stock];stock[RESOURCES.indexOf(tile.resource)]+=tile.yield;
 const moves=run.moves-1;
 return {...run,stock,moves,cells:run.cells.map(c=>c.id===id?{...c,used:true}:c),status:stock.every((n,i)=>n>=run.targets[i])?'won':moves===0?'lost':'playing'};
}
export function createLivingKingdomStore(storage){
 const pending=new Map();
 const key=owner=>{if(typeof owner!=='string'||!owner.trim())throw Error('Account required');return 'buklod:kingdom:living:v1:'+owner;};
 async function read(owner){return normalizeProgress(await storage.getItem(key(owner)));}
 function complete(owner,run){
  if(!run||run.status!=='won'||!Number.isInteger(run.index)||run.index<0||run.index>=15||!run.stock.every((n,i)=>n>=run.targets[i]))return Promise.reject(Error('Mission not completed'));
  const k=key(owner),prior=pending.get(k)??Promise.resolve();
  const task=prior.catch(()=>undefined).then(async()=>{const n=await read(owner);if(run.index<n)return n;if(run.index!==n)throw Error('Complete earlier missions first');await storage.setItem(k,String(n+1));return n+1;});
  pending.set(k,task);void task.finally(()=>{if(pending.get(k)===task)pending.delete(k);}).catch(()=>undefined);return task;
 }
 return {read,complete};
}
