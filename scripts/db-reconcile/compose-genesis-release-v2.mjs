import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {unwrapReviewedTransaction} from './compose-genesis-coordinated-cutover.mjs';
const load=name=>readFileSync(new URL('./'+name+'.sql',import.meta.url),'utf8');
const source=load('genesis_coordinated_cutover_switchboard_candidate');
function rows(pattern,count){
  const match=source.match(pattern)?.[1];
  assert(match && match.trim().split('\n').length===count,'Switchboard inventory drift');
  return match;
}
const flags=rows(/all_flags constant text\[\] := array\[([^\]]+)\]/,7);
assert.equal(flags.match(/'buklod_/g).length,13);
const wall=rows(/wall_rpcs constant text\[\] := array\[([^\]]+)\]/,2);
const jobs=rows(/for plan in select \* from \(values([\s\S]+?)\) configured/,6);
function expand(name){
  return load(name).replace('/*FLAGS*/',flags).replace('/*WALL*/',wall).replace('/*JOBS*/',jobs);
}
export const compatibility=expand('genesis_release_compatibility');
export const fence=expand('genesis_release_fence');
function exact(sql,from,to,count=1){
  assert.equal(sql.split(from).length,count+1,'Unexpected cutover SQL drift');
  return sql.replaceAll(from,to);
}
// Keep the reviewed v1 contract intact. v2 rollback runs after mandatory containment,
// so the 13 flags and five scheduled jobs must already be stopped.
let board=exact(source,'buklod_genesis_switchboard_v1','buklod_genesis_switchboard_v2',2);
board=exact(board,"'Rollback'","'RollbackReadiness'",2);
board=exact(board,"plan.wanted and p_phase='rollback' and prior.phase='enabled'","false");
board=exact(board,"p_phase='rollback' and prior.phase='enabled'","false");
board=exact(board,"if p_phase='rollback' and p_observed->'clientBaselineRestored'",`if p_phase='rollback' and not exists (
 select from private.genesis32_steps s where s.action='restore' and s.completed_at is null
 and s.evidence->>'releaseSha'=launch_sha and s.evidence->'directiveObserved'='true'::jsonb
 and s.evidence->'trace'->'sameInstallation'='true'::jsonb
) then raise exception 'Missing verified restoration claim'; end if;
  if p_phase='rollback' and p_observed->'clientBaselineRestored'`);
const sal=unwrapReviewedTransaction(load('saliksik_r4_canonical_cutover_candidate'));
// Revoke the remaining read grants and verify the exact disabled economics.
// No transient reactivation of rewards, schedules or flags.
const stopped=exact(exact(sal,
 "and r.is_active is distinct from (mode='activate-canonical')","and r.is_active=false"),
 "where id and member_enabled is distinct from (mode='activate-canonical')","where id and member_enabled=false");
function transition(phase){
  return `select private.buklod_genesis_switchboard_v2('${phase}',current_setting('buklod.release')::jsonb,
    ${phase==='prepare'?'null':"current_setting('buklod.observed')::jsonb"});
    select set_config('buklod.open_discipleship_phase','${phase}',true);
    select set_config('buklod.open_discipleship_receipt',current_setting('buklod.release'),true) is not null;
    ${load('genesis_open_discipleship_cutover_candidate')}`;
}
// The shared production floor also reaches other products. Never change it.
const packageGuard=enabled=>`do $guard$
begin
 perform 1 from private.buklod_package_runtime_policy_v1
 where package_name='org.mzbministry.buklod' and enabled=${enabled}
 and minimum_supported_version='2.0.6' and recommended_version='2.0.6' for update;
 if not found then raise exception 'Scoped package policy drift'; end if;
end $guard$;`;
const packageSet=enabled=>`update private.buklod_package_runtime_policy_v1
 set enabled=${enabled},updated_at=clock_timestamp()
 where package_name='org.mzbministry.buklod' and minimum_supported_version='2.0.6'
 and recommended_version='2.0.6' and enabled is distinct from ${enabled};`;
const active=`do $active$
begin
 if not exists(select from private.buklod_genesis_cutover_receipt_v1
 where rollout_sha=current_setting('buklod.release')::jsonb->>'releaseSha'
 and evidence=current_setting('buklod.release')::jsonb and phase='enabled')
 then raise exception 'Activation not verified'; end if;
end $active$;`;
export function effects(action,activated){
  if(['reserve','publish','one','ten','full'].includes(action)) return packageGuard(false)+compatibility;
  if(action==='activate') return [packageGuard(false),compatibility,board,

    load('genesis_mission_journal_member_grant_candidate'),
    "set local buklod.saliksik_r4_cutover='activate-canonical';",sal,
    transition('prepare'),transition('enable')].join('\n');
  if(action==='contain') return activated?packageSet(false)+fence:'';
  if(action==='cutoff') return active+packageGuard(false)+packageSet(true)+packageGuard(true);
  if(action==='web') return active+packageGuard(true);
  if(action==='restore') return activated?
    ["set local buklod.saliksik_r4_cutover='restore-standby';",stopped,transition('rollback'),compatibility].join('\n'):compatibility;
  if(action==='recover') return packageGuard(false);
  throw Error('Unknown Genesis action');
}
