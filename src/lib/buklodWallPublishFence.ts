/** Small owner-scoped write fence, NOT a replay queue. Never store captions, paths or tokens. */
type Storage = { read(key:string):Promise<string|null>; write(key:string,value:string):Promise<void>; remove(key:string):Promise<void> };
type Checkpoint = { version:1; operationId:string; startedAt:number };
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function keyFor(owner:string) {
  if(!uuid.test(owner))throw new Error('A valid posting account is required.');
  return 'buklod.wall.publish-checkpoint.v1.'+owner.toLowerCase();
}
export function createWallPublishCheckpoint(storage:Storage) {
  const tails=new Map<string,Promise<unknown>>();
  const active=new Map<string,string>();
  function serialize<T>(key:string,action:()=>Promise<T>):Promise<T> {
    const next=(tails.get(key)??Promise.resolve()).catch(()=>undefined).then(action);
    const settled=next.catch(()=>undefined);
    tails.set(key,settled);
    void settled.finally(()=>{if(tails.get(key)===settled)tails.delete(key);});
    return next;
  }
  async function read(key:string):Promise<Checkpoint|null> {
    const raw=await storage.read(key);
    if(raw===null)return null;
    let value:Checkpoint;
    try{value=JSON.parse(raw);}catch{throw new Error('Posting status is unreadable.');}
    if(value?.version!==1||!uuid.test(value.operationId)||!Number.isSafeInteger(value.startedAt)||value.startedAt<=0)
      throw new Error('Posting status is unreadable.');
    return {version:1,operationId:value.operationId,startedAt:value.startedAt};
  }
  return {
    read(owner:string){const key=keyFor(owner);return serialize(key,()=>read(key));},
    begin(owner:string,operationId:string){
      const key=keyFor(owner);
      if(!uuid.test(operationId))throw new Error('Invalid posting operation.');
      return serialize(key,async()=>{
        if(await read(key))throw new Error('An earlier post still needs a status check.');
        await storage.write(key,JSON.stringify({version:1,operationId,startedAt:Date.now()}));
        active.set(key,operationId);
      });
    },
    finish(owner:string,operationId:string){
      const key=keyFor(owner);
      if(active.get(key)===operationId)active.delete(key);
    },
    acknowledge(owner:string,operationId:string){
      const key=keyFor(owner);
      return serialize(key,async()=>{
        if(active.has(key))throw new Error('Posting is still in progress.');
        const current=await read(key);
        if(!current||current.operationId!==operationId)return false;
        await storage.remove(key);
        return true;
      });
    },
    clear(owner:string,operationId:string){
      const key=keyFor(owner);
      return serialize(key,async()=>{
        const current=await read(key);
        if(!current||current.operationId!==operationId)return false;
        await storage.remove(key);
        return true;
      });
    },
  };
}
