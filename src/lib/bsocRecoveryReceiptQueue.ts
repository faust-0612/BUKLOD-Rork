import AsyncStorage from '@react-native-async-storage/async-storage';

export type RecoveryVerificationInput = {
  recoveryRunId: string;
  verificationType: string;
  success: boolean;
  evidenceCode: string;
  safeMetrics?: Record<string, string | number | boolean | null>;
};
type Receipt = { expires: number; input: RecoveryVerificationInput };
const PREFIX = '@buklod/bsoc-recovery-receipts-v2/';
const MAX_RECEIPTS = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[A-Z0-9_.:-]{2,96}$/;
const METRICS = new Set(['latency_ms','pending_work_count','protected_route_ok','server_ack','duplicate_count','current_state_ok','authorized_scope_ok','user_context_ok','registration_ok','route_rendered','remaining_pending_count']);
let io: Promise<unknown> = Promise.resolve();
const flushing = new Set<string>();
function serial<T>(fn:()=>Promise<T>):Promise<T>{
  const next=io.then(fn,fn);io=next.then(()=>undefined,()=>undefined);return next;
}
function normalize(input: RecoveryVerificationInput): RecoveryVerificationInput {
  if (!UUID.test(input.recoveryRunId) || !CODE.test(input.verificationType) || !CODE.test(input.evidenceCode)) throw new Error('Invalid recovery receipt');
  const safeMetrics = Object.fromEntries(Object.entries(input.safeMetrics??{}).filter(([k,v])=>METRICS.has(k)&&(v===null||typeof v==='boolean'||(typeof v==='number'&&Number.isFinite(v)))).slice(0,12));
  return {recoveryRunId:input.recoveryRunId,verificationType:input.verificationType,success:input.success===true,evidenceCode:input.evidenceCode,safeMetrics};
}
async function read(account:string):Promise<Receipt[]>{
  const raw=await AsyncStorage.getItem(PREFIX+account);
  const parsed:unknown=raw?JSON.parse(raw):[];
  if(!Array.isArray(parsed))throw new Error('Invalid receipt storage');
  return parsed.filter(r=>r&&Number.isFinite(r.expires)&&r.expires>Date.now()&&r.input&&UUID.test(r.input.recoveryRunId));
}
async function write(account:string,rows:Receipt[]){
  await AsyncStorage.setItem(PREFIX+account,JSON.stringify(rows));
}
export async function persistRecoveryReceipt(account:string,expires:number,input:RecoveryVerificationInput){
  if(!UUID.test(account)||!Number.isFinite(expires)||expires<=Date.now())return;
  const safe=normalize(input);
  await serial(async()=>{
    const rows=await read(account);
    if(rows.some(r=>r.input.recoveryRunId===safe.recoveryRunId))return;
    if(rows.length>=MAX_RECEIPTS)throw new Error('Recovery receipt queue full');
    await write(account,[...rows,{expires,input:safe}]);
  });
}
export async function flushRecoveryReceipts(account:string,stillCurrent:()=>Promise<boolean>,send:(input:RecoveryVerificationInput)=>Promise<unknown>){
  if(!UUID.test(account)||flushing.has(account))return;
  flushing.add(account);
  try{
    const rows=await serial(async()=>{const current=await read(account);await write(account,current);return current;});
    for(const row of rows){
      if(!(await stillCurrent()))break;
      if(row.expires<=Date.now())continue;
      try {
        const result=await send(row.input) as {recovery_run_id?:string;state?:string}|null;
        if(result?.recovery_run_id!==row.input.recoveryRunId||!['AUTO_HEALED','RECOVERY_FAILED'].includes(result?.state??''))continue;
        await serial(async()=>{const current=await read(account);await write(account,current.filter(r=>r.input.recoveryRunId!==row.input.recoveryRunId));});
      }catch{ /* retain evidence, do not repeat business operations */ }
    }
  }finally{flushing.delete(account);}
}

// Durable account-bound fence survives a crash before evidence is saved.
// Never replay a possibly executed operation; the server expires the run.
const EXECUTION_PREFIX = '@buklod/bsoc-recovery-executions-v2/';
export async function claimRecoveryExecution(account:string,runId:string,expires:number):Promise<boolean>{
  if(!UUID.test(account)||!UUID.test(runId)||!Number.isFinite(expires)||expires<=Date.now())return false;
  return serial(async()=>{
    const key=EXECUTION_PREFIX+account;
    const raw=await AsyncStorage.getItem(key);
    const parsed:unknown=raw?JSON.parse(raw):[];
    if(!Array.isArray(parsed))throw new Error('Invalid recovery execution storage');
    const now=Date.now();
    if(expires<=now)return false;
    const active=parsed.filter(r=>r&&UUID.test(r.runId)&&Number.isFinite(r.expires)&&r.expires>now);
    if(active.some(r=>r.runId===runId)||(await read(account)).some(r=>r.input.recoveryRunId===runId))return false;
    if(active.length>=MAX_RECEIPTS)return false;
    await AsyncStorage.setItem(key,JSON.stringify([...active,{runId,expires}]));
    return true;
  });
}
