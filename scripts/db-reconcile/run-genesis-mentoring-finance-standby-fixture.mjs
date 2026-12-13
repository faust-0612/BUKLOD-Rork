import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {files} from './mentoring-finance-fixtures.mjs';
import {composeMentoringFinanceStandby,candidates,baseline,postflight} from './compose-genesis-mentoring-finance-standby.mjs';
const root=process.env.BUKLOD_PGLITE_PACKAGE_DIR;
if(!root)throw Error('Isolated pinned package directory required');
const {PGlite}=await import(pathToFileURL(resolve(root,'dist','index.js')).href);
const db=new PGlite();
const rows=(sql,args)=>db.query(sql,args).then(r=>r.rows);
const first=files.indexOf('scripts/db-reconcile/'+candidates[0]);
const snapshot=()=>rows(`select
 (select jsonb_agg(to_jsonb(l) order by l.id) from public.buklod_points_ledger l) as bp,
 (select jsonb_agg(to_jsonb(q) order by q.id) from private.buklod_community_qmp_events q) as qmp,
 (select jsonb_agg(to_jsonb(a) order by a.user_id,a.settlement_period_id) from private.buklod_community_qmp_accounts a) as accounts`);
const absent=()=>rows("select to_regclass('private.buklod_mentoring_share_reversal_receipts_v1') is null as no_receipts,to_regclass('private.buklod_mentoring_share_scan_state_v1') is null as no_scan,to_regprocedure('private.buklod_apply_faithful_mentoring_reversal_v1(text,uuid)') is null as no_faithful");
const standby=()=>rows("select (select enabled from private.buklod_mentoring_finance_operator_cutover_v1 where singleton) as operator,(select enabled from private.buklod_mentoring_dispatch_cutover_v1 where singleton) as dispatch,(select active from cron.job where jobname='buklod-mentor-reward-dispatch-v1') as worker");
async function rejectTransaction(sql,expected){
 try {await assert.rejects(db.exec(sql),expected);}
 finally {await db.exec('ROLLBACK;');}
}
try{
 assert.ok(first>0);
 for(const path of files.slice(0,first))await db.exec(await readFile(path,'utf8'));
 await db.exec(`create schema cron;create table cron.job(jobname text primary key,active boolean);
 insert into cron.job values('buklod-mentor-reward-dispatch-v1',false);
 update private.buklod_mentoring_finance_operator_cutover_v1 set enabled=false;
 update private.buklod_mentoring_dispatch_cutover_v1 set enabled=false;`);
 const before=await snapshot();
 assert.deepEqual(await absent(),[{no_receipts:true,no_scan:true,no_faithful:true}]);
 const catalog=await Promise.all(baseline.map(async ([signature,digest,anon,auth,service])=>{
  const [row]=await rows("select md5(pg_get_functiondef($1::regprocedure)) as digest,has_function_privilege('anon',$1::regprocedure,'execute') as anon,has_function_privilege('authenticated',$1::regprocedure,'execute') as auth,has_function_privilege('service_role',$1::regprocedure,'execute') as service",[signature]);
  return {signature,expected:{digest,anon,auth,service},actual:row};
 }));
 for(const entry of catalog)assert.deepEqual(entry.actual,entry.expected,entry.signature);
 const pack=await composeMentoringFinanceStandby();
 await db.exec('grant execute on function public.buklod_admin_apply_mentoring_case_award_v1(uuid,uuid,boolean) to anon');
 await rejectTransaction(pack,/Mentoring finance catalog drift/);
 await db.exec('revoke execute on function public.buklod_admin_apply_mentoring_case_award_v1(uuid,uuid,boolean) from anon');
 assert.deepEqual(await absent(),[{no_receipts:true,no_scan:true,no_faithful:true}]);
 await db.exec("update cron.job set active=true");
 await rejectTransaction(pack,/Mentoring finance standby changed/);
 await db.exec("update cron.job set active=false");
 assert.ok(pack.includes(postflight()));
 const fault=pack.replace(postflight(),"grant execute on function public.buklod_admin_apply_mentoring_share_reversal_v1(uuid,text,boolean) to anon;\n"+postflight());
 await rejectTransaction(fault,/Finance function ACL mismatch/);
 assert.deepEqual(await absent(),[{no_receipts:true,no_scan:true,no_faithful:true}]);
 assert.deepEqual(await snapshot(),before);
 await db.exec(pack);
 assert.deepEqual(await absent(),[{no_receipts:false,no_scan:false,no_faithful:false}]);
 assert.deepEqual(await standby(),[{operator:false,dispatch:false,worker:false}]);
 assert.deepEqual(await snapshot(),before);
 await rejectTransaction(pack,/Mentoring finance catalog drift|Unexpected existing finance/);
 assert.deepEqual(await snapshot(),before);
 console.log('GENESIS_FINANCE_STANDBY_ATOMIC_REHEARSAL_PASS');
 // Run all three existing behavioral fixtures against the installed package.
 // Synthetic flags are turned back on only inside this disposable instance.
 await db.exec("update private.buklod_mentoring_dispatch_cutover_v1 set enabled=true");
 for(const path of files.slice(first).filter(p=>p.startsWith('tests/')))await db.exec(await readFile(path,'utf8'));
 console.log('GENESIS_FINANCE_PACKAGED_BEHAVIOR_PASS');
}finally{await db.close();}
