-- Candidate only: install and rehearse in a disposable database.
-- No activation on installation, no remote calls, no ledger/member changes.
create schema if not exists private;
create table if not exists private.buklod_genesis_cutover_receipt_v1 (
  rollout_sha text primary key check (rollout_sha ~ '^[0-9a-f]{40}$'),
  artifact_sha text not null check (artifact_sha ~ '^[0-9a-f]{40}$'),
  bundle_sha text not null check (bundle_sha ~ '^[0-9a-f]{64}$'),
  evidence jsonb not null,
  original_flags jsonb not null,
  phase text not null check (phase in ('prepared','enabled','rolled_back')),
  touched_at timestamptz not null default now()
);
alter table private.buklod_genesis_cutover_receipt_v1 enable row level security;
revoke all on private.buklod_genesis_cutover_receipt_v1 from public, anon, authenticated, service_role;

create or replace function private.buklod_genesis_switchboard_v1(p_phase text,p_release jsonb,p_observed jsonb default null)
returns text language plpgsql security invoker set search_path=pg_catalog as $$
declare
  plan record;
  flag_state jsonb;
  changed int;
  has_stamp boolean;
  st_before jsonb := '{}'::jsonb;
  prior private.buklod_genesis_cutover_receipt_v1%rowtype;
  launch_sha text := p_release->>'releaseSha';
  art_sha text := p_release->>'artifactSourceSha';
  bundle_sha256 text := p_release->>'bundleSha256';
  project_runtime constant text := '2.0.6-genesis-production-rc';
  prior_legacy text := p_release->>'legacyManifestId';
  feature text;
  all_flags constant text[] := array[
    'buklod_mentoring_entry_cutover_v1','buklod_mentoring_assessment_cutover_v1',
    'buklod_mentoring_session_notice_cutover_v1','buklod_mentoring_photo_cutover_v1',
    'buklod_mentoring_worker_cutover_v1','buklod_mentee_reminder_cutover_v1',
    'buklod_timed_reward_cutover_v1','buklod_mentoring_dispatch_cutover_v1',
    'buklod_mentor_accountability_cutover_v1','buklod_abaka_auto_cutover_v1',
    'buklod_mentoring_share_cutover_v1','buklod_mentoring_extended_reward_cutover_v1',
    'buklod_mentoring_finance_operator_cutover_v1'
  ];
  wall_rpcs constant text[] := array[
    'public.get_buklod_public_community_feed_v8_page(uuid,text,integer,integer,timestamptz,uuid)',
    'public.get_buklod_public_community_feed_v8_session(uuid,uuid,boolean,integer,integer)'
  ];
  wall_rpc text;
  def_id regprocedure;
begin
  perform pg_advisory_xact_lock(hashtextextended('buklod:genesis:consolidated-switchboard:v1',0));
  if p_phase is null or p_phase not in ('prepare','enable','rollback')
    or launch_sha is null or launch_sha !~ '^[0-9a-f]{40}$'
    or art_sha is null or art_sha !~ '^[0-9a-f]{40}$'
    or bundle_sha256 is null or bundle_sha256 !~ '^[0-9a-f]{64}$'
    or p_release->>'runtime' is distinct from project_runtime
    or coalesce(prior_legacy,'') !~ '^[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$'
    or p_release->'legacyCutoffDisabled' is distinct from 'true'::jsonb
    or jsonb_typeof(p_release->'proofs') is distinct from 'object'
    or p_release - array['releaseSha','artifactSourceSha','bundleSha256','runtime','legacyManifestId','legacyCutoffDisabled','proofs'] <> '{}'::jsonb
    or (p_release->'proofs') - array['Wall','SALIKSIK','Academy','AcademyQR','Mentoring','ABAKA','Journal','Utos','Reporting','GovernmentUpdates','Notifications','MentoringFinance','MentoringExtendedReversal','AdMob','InstantNavigation','CommunityCoordinator','Rollback'] <> '{}'::jsonb
  then raise exception 'Incomplete exact coordinated release receipt'; end if;
  foreach feature in array array['Wall','SALIKSIK','Academy','AcademyQR','Mentoring','ABAKA',
      'Journal','Utos','Reporting','GovernmentUpdates','Notifications','MentoringFinance','MentoringExtendedReversal','AdMob','InstantNavigation','CommunityCoordinator','Rollback'] loop
    if coalesce(p_release->'proofs'->>feature,'') !~ '^[a-zA-Z0-9_.:/-]{12,160}$' then
      raise exception 'Missing authenticated cutover evidence for %',feature;
    end if;
  end loop;
  select * into prior from private.buklod_genesis_cutover_receipt_v1 r where r.rollout_sha=launch_sha for update;
  if p_phase='prepare' then
    if prior.rollout_sha is not null or exists(select 1 from private.buklod_genesis_cutover_receipt_v1 where phase in ('prepared','enabled')) then
      raise exception 'Another Genesis release is already recorded';
    end if;
  elsif prior.rollout_sha is null or prior.artifact_sha<>art_sha or prior.bundle_sha<>bundle_sha256
     or prior.evidence is distinct from p_release or prior.phase='rolled_back' then
    raise exception 'Genesis activation/rollback does not match the prepared receipt';
  end if;
  if p_phase='enable' and (prior.phase<>'prepared'
    or p_observed->>'runtime' is distinct from project_runtime
    or p_observed->>'bundleSha256' is distinct from bundle_sha256
    or p_observed->>'legacyManifestId' is distinct from prior_legacy
    or coalesce(p_observed->>'genesisManifestId','') !~ '^[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$'
    or lower(p_observed->>'genesisManifestId')=lower(prior_legacy)) then
     raise exception 'Verified Android delivery and unchanged legacy manifest required';
  end if;
  if p_phase='rollback' and p_observed->'clientBaselineRestored' is distinct from 'true'::jsonb then
    raise exception 'Client baseline must be verified before restoring standby database access';
  end if;
  -- ABAKA uses the approved protected external scheduler; never queue its
  -- credentials through pg_net. Leave existing reporting workers untouched.
  for plan in select * from (values
     ('buklod-abaka-draft-worker-v1','30 21 * * *','select private.buklod_abaka_dispatch_cron_v1()',false),
     ('buklod-action-tracker-reminders-v1','30 0 * * *','select private.buklod_action_dispatch_daily_v1()',true),
     ('buklod-mentee-reminders-v1','*/15 0-11 * * *','select public.buklod_dispatch_mentee_reminders_v1(25)',true),
     ('buklod-mentor-accountability-v1','*/15 * * * *','select public.buklod_reconcile_mentor_accountability_batch_v1(100)',true),
     ('buklod-mentor-finalization-v1','2-59/5 * * * *','select public.buklod_finalize_mentoring_batch_v1(25)',true),
     ('buklod-mentor-reward-dispatch-v1','4-59/5 * * * *','select public.buklod_dispatch_mentoring_rewards_v1(25)',true)
  ) configured(jobname,schedule,command,wanted) loop
    select jsonb_build_object('id',j.jobid,'active',j.active) into flag_state
        from cron.job j where j.jobname=plan.jobname and j.schedule=plan.schedule
          and rtrim(j.command,'; ')=plan.command for update;
    if flag_state is null or (flag_state->'active' is distinct from to_jsonb(plan.wanted and p_phase='rollback' and prior.phase='enabled')) then
      raise exception 'Missing or changed exact standby schedule %',plan.jobname;
    end if;
    if plan.wanted and p_phase in ('enable','rollback') then
      perform cron.alter_job((flag_state->>'id')::bigint,active:=p_phase='enable');
    end if;
  end loop;
  -- The separately-reviewed canonical SALIKSIK script must be composed into
  -- the same DB transaction before the switchboard prepare/rollback call.
  if (select count(*) from public.saliksik_rollout where id and member_enabled is not distinct from (p_phase<>'rollback'))<>1
     or (select count(*) from public.buklod_point_rules where (activity_type,base_points) in
          (('saliksik_discover',10),('saliksik_investigate',20),('saliksik_master',35),('saliksik_series',50))
          and is_active is not distinct from (p_phase<>'rollback'))<>4 then
    raise exception 'Canonical SALIKSIK transaction is not in its required phase';
  end if;
  foreach wall_rpc in array wall_rpcs loop
    def_id:=to_regprocedure(wall_rpc);
    if def_id is null or has_function_privilege('anon',def_id,'execute') or has_function_privilege('service_role',def_id,'execute')
       or has_function_privilege('authenticated',def_id,'execute') is distinct from (p_phase<>'prepare') then
      raise exception 'Wall v8 RPC ACL or standby state drift';
    end if;
    if p_phase='prepare' then
      execute 'grant execute on function '||def_id||' to authenticated';
    elsif p_phase='rollback' then
      execute 'revoke execute on function '||def_id||' from authenticated';
    end if;
  end loop;
  -- The dispatcher requires both share and extended flags. Coordinate them
  -- with the timed reward and operator flags, but only after independent
  -- authenticated finance and extended reversal proofs have been bound to
  -- this exact release. This does not implement or authorize reversal.
  -- No legacy finance flag is changed here.
  foreach feature in array all_flags loop
    if to_regclass('private.'||feature) is null then raise exception 'Missing expected Genesis standby flag %',feature; end if;
    select exists(select 1 from pg_attribute a where a.attrelid=to_regclass('private.'||feature)
       and a.attname='activated_at' and not a.attisdropped) into has_stamp;
    if has_stamp then
      execute format('select jsonb_build_object(''enabled'',enabled,''activated_at'',activated_at) from private.%I where singleton for update',feature) into flag_state;
    else
      execute format('select jsonb_build_object(''enabled'',enabled) from private.%I where singleton for update',feature) into flag_state;
    end if;
    if flag_state is null or flag_state->'enabled' is distinct from to_jsonb(p_phase='rollback' and prior.phase='enabled') then
      raise exception 'Genesis standby flag drift: %',feature;
    end if;
    if p_phase='prepare' then
      st_before:=st_before||jsonb_build_object(feature,flag_state);
    else
      if jsonb_typeof(prior.original_flags->feature) is distinct from 'object' then
         raise exception 'Missing prior singleton receipt: %',feature;
      end if;
      if has_stamp then
        execute format('update private.%I set enabled=$1, activated_at=$2 where singleton',feature)
          using p_phase='enable',case when p_phase='enable' then now() else (prior.original_flags->feature->>'activated_at')::timestamptz end;
      else
        execute format('update private.%I set enabled=$1 where singleton',feature) using p_phase='enable';
      end if;
      get diagnostics changed=row_count;
      if changed<>1 then raise exception 'Genesis singleton row count changed for %',feature;end if;
    end if;
  end loop;
  if p_phase='prepare' then
    insert into private.buklod_genesis_cutover_receipt_v1(rollout_sha,artifact_sha,bundle_sha,evidence,original_flags,phase)
      values(launch_sha,art_sha,bundle_sha256,p_release,st_before,'prepared');
    return 'prepared';
  end if;
  update private.buklod_genesis_cutover_receipt_v1 set phase=(case when p_phase='enable' then 'enabled' else 'rolled_back' end),touched_at=now()
      where rollout_sha=launch_sha;
  return (case when p_phase='enable' then 'enabled' else 'rolled_back' end);
end;
$$;
revoke all on function private.buklod_genesis_switchboard_v1(text,jsonb,jsonb) from public, anon, authenticated, service_role;
