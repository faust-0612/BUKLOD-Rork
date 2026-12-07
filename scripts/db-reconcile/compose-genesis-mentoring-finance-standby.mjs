import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {unwrapReviewedTransaction} from './compose-genesis-coordinated-cutover.mjs';
const load=name=>readFile(new URL('./'+name,import.meta.url),'utf8');
// Read-only production catalog snapshot 2026-12-07. The three replaced
// function bodies were also compared byte-for-byte with reviewed source.
export const baseline=[
  [
    "public.buklod_admin_apply_mentoring_case_award_v1(uuid,uuid,boolean)",
    "a530bd3baefeaf9641eee4630938252e",
    false,
    true,
    false
  ],
  [
    "public.buklod_admin_mentoring_case_awards_v1(uuid)",
    "a2072a030e4dd6838dbc2a04df151b13",
    false,
    true,
    false
  ],
  [
    "public.buklod_dispatch_mentoring_rewards_v1(integer)",
    "80aa24025384a5f934328de81e12ee37",
    false,
    false,
    true
  ],
  [
    "private.buklod_mentoring_reward_reversal_evidence_v1(text)",
    "5af381073a14d0cbdf47c48516eb4520",
    false,
    false,
    false
  ],
  [
    "private.buklod_mentoring_share_source_credit_v1(text,uuid,text)",
    "5507e3ee0ce10acd96161749819d2e9c",
    false,
    false,
    false
  ]
];
export const candidates=["mentoring_faithful_reversal_candidate.sql","mentoring_share_reversal_candidate.sql","mentoring_share_invalidation_detection_candidate.sql"];
const missingFunctions=['private.buklod_mentoring_faithful_case_link_v1(text,uuid)','private.buklod_apply_faithful_mentoring_reversal_v1(text,uuid)','private.buklod_mentoring_share_reversal_source_v1(text)','public.buklod_admin_mentoring_share_reversal_page_v1(text,integer)','public.buklod_admin_apply_mentoring_share_reversal_v1(uuid,text,boolean)','private.buklod_scan_mentoring_share_invalidations_v1(integer)'];
const missingTables=['private.buklod_mentoring_share_reversal_receipts_v1','private.buklod_mentoring_share_scan_state_v1'];
const sqlList=values=>values.map(v=>"'"+v+"'").join(',');
const standby=`
 if (select count(*) from private.buklod_mentoring_finance_operator_cutover_v1 where singleton and enabled=false)<>1
 or (select count(*) from private.buklod_mentoring_dispatch_cutover_v1 where singleton and enabled=false)<>1
 or (select count(*) from cron.job where jobname='buklod-mentor-reward-dispatch-v1' and active=false)<>1
 then raise exception 'Mentoring finance standby changed';end if;`;
export function preflight(){
 return `DO $guard$
 declare r record; oid_value regprocedure; n text;
 begin
 perform pg_advisory_xact_lock(hashtextextended('buklod:genesis:consolidated-switchboard:v1',0));
 -- Prevent concurrent flag activation until the entire install commits.
 perform 1 from private.buklod_mentoring_finance_operator_cutover_v1 where singleton for update;
 perform 1 from private.buklod_mentoring_dispatch_cutover_v1 where singleton for update;
 perform 1 from cron.job where jobname='buklod-mentor-reward-dispatch-v1' for update;
 ${standby}
 for r in select * from (values ${baseline.map(x=>'('+x.map(v=>typeof v==='string'?"'"+v+"'":String(v)).join(',')+')').join(',')}) b(signature,digest,anon_acl,auth_acl,service_acl) loop
 oid_value:=to_regprocedure(r.signature);
 if oid_value is null or md5(pg_get_functiondef(oid_value)) is distinct from r.digest
 or has_function_privilege('anon',oid_value,'execute') is distinct from r.anon_acl
 or has_function_privilege('authenticated',oid_value,'execute') is distinct from r.auth_acl
 or has_function_privilege('service_role',oid_value,'execute') is distinct from r.service_acl
 then raise exception 'Mentoring finance catalog drift: %',r.signature;end if;
 end loop;
 foreach n in array array[${sqlList(missingFunctions)}] loop
 if to_regprocedure(n) is not null then raise exception 'Unexpected existing finance function: %',n;end if;
 end loop;
 foreach n in array array[${sqlList(missingTables)}] loop
 if to_regclass(n) is not null then raise exception 'Unexpected existing finance table: %',n;end if;
 end loop;
 end $guard$;`;
}
export function postflight(){
 return `DO $verify$
 declare n text; oid_value regprocedure; rel regclass;
 begin
 ${standby}
 foreach n in array array[${sqlList(missingFunctions)},'public.buklod_admin_apply_mentoring_case_award_v1(uuid,uuid,boolean)','public.buklod_admin_mentoring_case_awards_v1(uuid)','public.buklod_dispatch_mentoring_rewards_v1(integer)'] loop
 oid_value:=to_regprocedure(n);
 if oid_value is null or has_function_privilege('anon',oid_value,'execute')
 or has_function_privilege('authenticated',oid_value,'execute') is distinct from (n like 'public.buklod_admin_%')
 or has_function_privilege('service_role',oid_value,'execute') is distinct from (n like 'public.buklod_dispatch_%')
 then raise exception 'Finance function ACL mismatch: %',n;end if;
 end loop;
 foreach n in array array[${sqlList(missingTables)}] loop
 rel:=to_regclass(n);
 if rel is null or not exists(select 1 from pg_class where oid=rel and relrowsecurity)
 or has_table_privilege('anon',rel,'select') or has_table_privilege('authenticated',rel,'select') or has_table_privilege('service_role',rel,'select')
 then raise exception 'Finance table ACL mismatch: %',n;end if;
 end loop;
 if (select count(*) from private.buklod_mentoring_share_reversal_receipts_v1)<>0
 or (select count(*) from private.buklod_mentoring_share_scan_state_v1 where singleton and after_key is null and completed_passes=0)<>1
 then raise exception 'Unexpected financial data on standby install';end if;
 end $verify$;`;
}
export async function composeMentoringFinanceStandby(read=load){
 const pack=['BEGIN;',"SET LOCAL lock_timeout = '2s';","SET LOCAL statement_timeout = '25s';",preflight()];
 for(const name of candidates)pack.push(unwrapReviewedTransaction(await read(name)));
 pack.push(postflight(),'COMMIT;');
 return pack.join('\n')+'\n';
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 composeMentoringFinanceStandby().then(sql=>process.stdout.write(sql)).catch(()=>{console.error('Standby package rejected');process.exitCode=1;});
}
