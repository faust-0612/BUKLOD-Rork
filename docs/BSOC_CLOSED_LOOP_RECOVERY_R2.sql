-- DEV migration candidate; not applied. Keep playbooks SHADOW until device binding and QA.
begin;
CREATE OR REPLACE FUNCTION public.buklod_bsoc_system_escalate_health_event_v1(p_event_id uuid, p_reason text DEFAULT 'unresolved closed-loop recovery'::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  e public.bsoc_health_events%rowtype;
  case_id uuid;
begin
  select *
  into e
  from public.bsoc_health_events
  where id=p_event_id
  for update;

  if not found then
    return null;
  end if;

  if e.incident_id is not null then
    update public.bsoc_health_events
    set lifecycle_state='LINKED_TO_INCIDENT',
        updated_at=now()
    where id=e.id;

    return null;
  end if;

  if e.support_case_id is not null then
    return e.support_case_id;
  end if;

  if e.error_signature in ('SYNC_QUEUE_STUCK','AUTH_SESSION_STALE') then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
      concat_ws('|','BSOC_ACTIVE_CASE',e.user_id::text,e.app_id,e.environment,e.platform,e.error_signature),0));
    select f.id into case_id from public.user_feedback f
    where f.user_id=e.user_id and f.status::text not in ('resolved','closed')
      and f.diagnostics->>'source'='BSOC_CLOSED_LOOP_SELF_HEAL'
      and f.diagnostics->>'app_id'=e.app_id
      and f.app_environment::text is not distinct from e.environment::text
      and f.diagnostics->>'platform' is not distinct from e.platform
      and f.diagnostics->>'error_signature'=e.error_signature
    order by f.created_at,f.id limit 1;
    if case_id is not null then
      update public.bsoc_health_events set support_case_id=case_id,lifecycle_state='ESCALATED',updated_at=now() where id=e.id;
      return case_id;
    end if;
  end if;
  insert into public.user_feedback(
    user_id,
    category,
    title,
    message,
    status,
    app_version,
    app_environment,
    diagnostics
  )
  values(
    e.user_id,
    'bug'::public.feedback_category,
    left('Auto escalation: '||e.error_signature,140),
    'BUKLOD detected an unresolved technical issue after bounded recovery. Operational diagnostics were attached automatically.',
    'new'::public.feedback_status,
    e.app_version,
    e.environment,
    jsonb_build_object(
      'source','BSOC_CLOSED_LOOP_SELF_HEAL',
      'health_event_id',e.id,
      'app_id',e.app_id,
      'platform',e.platform,
      'route_module',e.route_module,
      'health_category',e.health_category,
      'safe_error_code',e.safe_error_code,
      'error_signature',e.error_signature,
      'first_detected',e.first_seen_at,
      'last_detected',e.last_seen_at,
      'repeat_count',e.repeat_count,
      'local_self_heal_result',e.local_self_heal_result,
      'lifecycle_state',e.lifecycle_state,
      'recommended_next_action',left(coalesce(p_reason,''),240)
    )
  )
  returning id into case_id;

  update public.bsoc_health_events
  set support_case_id=case_id,
      lifecycle_state='ESCALATED',
      updated_at=now()
  where id=e.id;

  insert into public.bsoc_recovery_audit(
    initiator_id,
    target_user_id,
    app_id,
    route_module,
    event_id,
    reason,
    before_state,
    actions,
    after_state,
    verification_result,
    attempt_count,
    support_case_id
  )
  values(
    null,
    e.user_id,
    e.app_id,
    e.route_module,
    e.id,
    left(coalesce(p_reason,'unresolved closed-loop recovery'),500),
    jsonb_build_object('lifecycle_state',e.lifecycle_state),
    jsonb_build_array(jsonb_build_object('action','CREATE_SUPPORT_CASE')),
    jsonb_build_object('support_case_id',case_id),
    'NOT_RUN',
    0,
    case_id
  );

  return case_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.buklod_bsoc_escalate_health_event_v1(p_event_id uuid, p_recommended_next_action text DEFAULT 'Review unresolved recovery diagnostics'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := auth.uid();
  e public.bsoc_health_events%rowtype;
  case_id uuid;
begin
  if actor is null or not (
    public.buklod_bsoc_can('bsoc.support.manage')
    or public.buklod_bsoc_can('bsoc.incidents.manage')
  ) then
    raise exception 'BUKLOD BSOC support/incident permission required';
  end if;

  select * into e
  from public.bsoc_health_events
  where id=p_event_id
  for update;
  if not found then raise exception 'Health event not found'; end if;

  if e.incident_id is not null then
    update public.bsoc_health_events
    set lifecycle_state='LINKED_TO_INCIDENT',updated_at=now()
    where id=e.id;
    return jsonb_build_object(
      'event_id',e.id,'incident_id',e.incident_id,
      'support_case_created',false,'state','LINKED_TO_INCIDENT'
    );
  end if;

  if e.support_case_id is not null then
    return jsonb_build_object(
      'event_id',e.id,'support_case_id',e.support_case_id,
      'support_case_created',false,'state','ESCALATED'
    );
  end if;

  if e.error_signature in ('SYNC_QUEUE_STUCK','AUTH_SESSION_STALE') then
    case_id:=public.buklod_bsoc_system_escalate_health_event_v1(e.id,p_recommended_next_action);
    return jsonb_build_object('event_id',e.id,'support_case_id',case_id,'state','ESCALATED');
  end if;
  insert into public.user_feedback(
    user_id,category,title,message,status,app_version,app_environment,diagnostics
  )
  values(
    e.user_id,
    'bug'::public.feedback_category,
    left('Auto escalation: '||e.error_signature,140),
    'BUKLOD detected an unresolved recoverable technical issue. Operational diagnostics were attached automatically.',
    'new'::public.feedback_status,
    e.app_version,
    e.environment,
    jsonb_build_object(
      'source','BSOC_CLOSED_LOOP_SELF_HEAL',
      'health_event_id',e.id,
      'app_id',e.app_id,
      'platform',e.platform,
      'route_module',e.route_module,
      'health_category',e.health_category,
      'safe_error_code',e.safe_error_code,
      'error_signature',e.error_signature,
      'first_detected',e.first_seen_at,
      'last_detected',e.last_seen_at,
      'repeat_count',e.repeat_count,
      'local_self_heal_result',e.local_self_heal_result,
      'lifecycle_state',e.lifecycle_state,
      'recommended_next_action',left(coalesce(p_recommended_next_action,''),240)
    )
  )
  returning id into case_id;

  update public.bsoc_health_events
  set support_case_id=case_id,lifecycle_state='ESCALATED',updated_at=now()
  where id=e.id;

  insert into public.bsoc_recovery_audit(
    initiator_id,target_user_id,app_id,route_module,event_id,reason,
    before_state,actions,after_state,verification_result,attempt_count,support_case_id
  )
  values(
    actor,e.user_id,e.app_id,e.route_module,e.id,
    'unresolved health event escalated to support',
    jsonb_build_object('lifecycle_state',e.lifecycle_state),
    jsonb_build_array(jsonb_build_object('action','CREATE_SUPPORT_CASE')),
    jsonb_build_object('support_case_id',case_id),
    'NOT_RUN',0,case_id
  );

  return jsonb_build_object(
    'event_id',e.id,'support_case_id',case_id,
    'support_case_created',true,'state','ESCALATED'
  );
end;
$function$;

CREATE OR REPLACE FUNCTION private.buklod_record_recovery_verification_r2(p_recovery_run_id uuid, p_verification_type text, p_success boolean, p_evidence_code text, p_safe_metrics jsonb, p_device_ref text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := auth.uid();
  r public.bsoc_recovery_runs%rowtype;
  pb public.bsoc_recovery_playbooks%rowtype;
  metrics jsonb := coalesce(p_safe_metrics,'{}'::jsonb);
  forbidden_key text;
  final_state text;
  target_command public.bsoc_recovery_commands%rowtype;
begin
  if actor is null then raise exception 'Authentication required'; end if;

  select * into r
  from public.bsoc_recovery_runs
  where id=p_recovery_run_id
  for update;
  if not found then raise exception 'Recovery run not found'; end if;
  if r.target_user_id<>actor then raise exception 'Recovery run belongs to another user'; end if;
  if r.mode<>'ENABLED' then raise exception 'Shadow runs cannot be marked AUTO_HEALED'; end if;
  select c.* into target_command from public.bsoc_recovery_commands c
  where c.recovery_run_id=r.id order by c.created_at desc limit 1 for update;
  if not found then raise exception 'Recovery command missing'; end if;
  if (r.app_id='BUKLOD_MAIN' and target_command.action_kind in ('REQUEST_CLIENT_SESSION_REFRESH','REQUEST_CLIENT_SYNC_RESUME'))
     or target_command.action_payload ? 'target_device_ref_hash' then
    if p_device_ref is null or length(p_device_ref) not between 12 and 160
       or target_command.action_payload->>'target_device_ref_hash' is distinct from md5(trim(p_device_ref)) then
      raise exception 'Recovery device mismatch';
    end if;
  end if;
  if r.state in ('AUTO_HEALED','RECOVERY_FAILED') then
    return jsonb_build_object('recovery_run_id',r.id,'state',r.state,'verified',r.state='AUTO_HEALED','replayed',true);
  end if;
  if r.state not in ('REMOTE_RECOVERY_RUNNING','VERIFYING') then
    raise exception 'Recovery run is not awaiting verification';
  end if;
  if target_command.status<>'DELIVERED' or target_command.expires_at<=now() then
    raise exception 'Command not delivered or expired';
  end if;

  select * into pb
  from public.bsoc_recovery_playbooks
  where playbook_id=r.playbook_id and version=r.playbook_version;
  if not found then raise exception 'Recovery playbook missing'; end if;

  if upper(trim(coalesce(p_verification_type,''))) <> upper(pb.verification_type) then
    raise exception 'Verification type does not match playbook';
  end if;
  if upper(trim(coalesce(p_evidence_code,''))) !~ '^[A-Z0-9_.:-]{2,96}$' then
    raise exception 'Evidence code must be privacy-safe';
  end if;
  if jsonb_typeof(metrics)<>'object' then raise exception 'Safe metrics must be a JSON object'; end if;

  select k into forbidden_key
  from jsonb_object_keys(metrics) k
  where k not in (
    'latency_ms','pending_work_count','protected_route_ok','server_ack',
    'duplicate_count','current_state_ok','authorized_scope_ok',
    'user_context_ok','registration_ok','route_rendered','remaining_pending_count'
  )
  limit 1;

  if forbidden_key is not null then
    raise exception 'Unsupported verification metric key: %',forbidden_key;
  end if;

  if r.app_id='BUKLOD_MAIN' and coalesce(p_success,false) and upper(pb.verification_type)='SYNC_ACK' then
    if p_evidence_code is distinct from 'SYNC_HANDLER_RECEIPTS_V2'
       or metrics->'server_ack' is distinct from 'true'::jsonb
       or metrics->'remaining_pending_count' is distinct from '0'::jsonb
       or jsonb_typeof(metrics->'pending_work_count') is distinct from 'number' then
      p_success:=false; p_evidence_code:='SYNC_EVIDENCE_INSUFFICIENT';
    elsif (metrics->>'pending_work_count')::numeric<=0 then
      p_success:=false; p_evidence_code:='SYNC_EVIDENCE_INSUFFICIENT';
    end if;
  elsif r.app_id='BUKLOD_MAIN' and coalesce(p_success,false) and upper(pb.verification_type)='AUTH_HEARTBEAT' then
    if p_evidence_code is distinct from 'AUTH_SERVER_HEARTBEAT_V2'
       or metrics->'protected_route_ok' is distinct from 'true'::jsonb
       or metrics->'user_context_ok' is distinct from 'true'::jsonb then
      p_success:=false; p_evidence_code:='AUTH_EVIDENCE_INSUFFICIENT';
    end if;
  end if;
  insert into public.bsoc_recovery_verifications(
    recovery_run_id,reporter_user_id,verification_type,success,evidence_code,safe_metrics
  )
  values(
    r.id,actor,upper(trim(p_verification_type)),coalesce(p_success,false),
    upper(trim(p_evidence_code)),metrics
  );

  final_state:=case when coalesce(p_success,false) then 'AUTO_HEALED' else 'RECOVERY_FAILED' end;

  update public.bsoc_recovery_runs
  set state=final_state,
      verification_result=case when p_success then 'PASS' else 'FAIL' end,
      after_state=metrics,
      failure_reason=case when p_success then null else upper(trim(p_evidence_code)) end,
      finished_at=now(),
      updated_at=now()
  where id=r.id;

  update public.bsoc_recovery_commands
  set status='ACKNOWLEDGED',acknowledged_at=now()
  where recovery_run_id=r.id
    and status in ('PENDING','DELIVERED');

  update public.bsoc_health_events
  set lifecycle_state=final_state,updated_at=now()
  where id=r.event_id;

  insert into public.bsoc_recovery_audit(
    initiator_id,target_user_id,app_id,route_module,playbook_id,playbook_version,
    recovery_run_id,event_id,reason,before_state,actions,after_state,
    verification_result,duration_ms,attempt_count,incident_id,support_case_id
  )
  values(
    actor,r.target_user_id,r.app_id,r.route_module,r.playbook_id,r.playbook_version,
    r.id,r.event_id,'client verification heartbeat',r.before_state,r.proposed_actions,
    metrics,case when p_success then 'PASS' else 'FAIL' end,
    greatest(0,(extract(epoch from (now()-r.started_at))*1000)::integer),
    r.attempt_count,r.incident_id,r.support_case_id
  );

  return jsonb_build_object(
    'recovery_run_id',r.id,
    'state',final_state,
    'verified',coalesce(p_success,false)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.buklod_bsoc_orchestrate_recovery_v1(p_event_id uuid, p_execute boolean DEFAULT false, p_reason text DEFAULT 'closed-loop recovery evaluation'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := auth.uid();
  e public.bsoc_health_events%rowtype;
  pb public.bsoc_recovery_playbooks%rowtype;
  run_id uuid;
  recent_count integer;
  action_whitelist text[] := array[
    'REQUEST_CLIENT_SESSION_REFRESH',
    'REQUEST_CLIENT_SYNC_RESUME',
    'REQUEST_CLIENT_ROUTE_RECOVERY',
    'REQUEST_CLIENT_PUSH_REFRESH',
    'REQUEST_CLIENT_ORG_RERESOLVE'
  ];
begin
  if actor is null then raise exception 'Authentication required'; end if;

  if coalesce(p_execute,false) then
    if not public.buklod_bsoc_can('bsoc.safe_recovery.execute') then
      raise exception 'BUKLOD BSOC safe-recovery permission required';
    end if;
  elsif not (
    public.buklod_bsoc_can('bsoc.observability.read')
    or public.buklod_bsoc_can('bsoc.playbooks.read')
  ) then
    raise exception 'BUKLOD BSOC observability permission required';
  end if;

  select * into e
  from public.bsoc_health_events
  where id=p_event_id
  for update;
  if not found then raise exception 'Health event not found'; end if;

  if e.incident_id is not null then
    update public.bsoc_health_events
    set lifecycle_state='LINKED_TO_INCIDENT',updated_at=now()
    where id=e.id;

    return jsonb_build_object(
      'event_id',e.id,
      'state','LINKED_TO_INCIDENT',
      'incident_id',e.incident_id,
      'recovery_started',false
    );
  end if;

  if e.privacy_classification='SECURITY_REVIEW_REQUIRED'
     or e.auth_state='LOCKED'
     or e.error_signature like 'FINANCE%'
     or e.error_signature like 'PAYOUT%'
     or e.error_signature like 'ROLE_%'
     or e.error_signature like 'ACCOUNT_DELETE%'
     or e.error_signature like 'SECURITY_%' then
    update public.bsoc_health_events
    set lifecycle_state='ESCALATED',updated_at=now()
    where id=e.id;

    return jsonb_build_object(
      'event_id',e.id,
      'state','ESCALATED',
      'reason','HUMAN_CONTROLLED_ONLY',
      'recovery_started',false
    );
  end if;

  select * into pb
  from public.bsoc_recovery_playbooks p
  where p.health_category=e.health_category
    and p.error_signature=e.error_signature
    and (p.app_id is null or p.app_id=e.app_id)
    and not p.kill_switch
    and p.mode<>'DISABLED'
  order by
    case when p.app_id=e.app_id then 0 else 1 end,
    p.version desc
  limit 1;

  if not found or pb.risk_level<>'LOW' then
    update public.bsoc_health_events
    set lifecycle_state='RECOVERY_FAILED',updated_at=now()
    where id=e.id;

    return jsonb_build_object(
      'event_id',e.id,
      'state','RECOVERY_FAILED',
      'reason','NO_ELIGIBLE_LOW_RISK_PLAYBOOK',
      'recovery_started',false
    );
  end if;

  if not (pb.action_kind = any(action_whitelist)) then
    raise exception 'Playbook action kind is not in the safe recovery allowlist';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    concat_ws('|','BSOC_RECOVERY',e.user_id::text,e.app_id,pb.playbook_id),0));
  select count(*) into recent_count
  from public.bsoc_recovery_runs r
  where r.target_user_id=e.user_id
    and r.playbook_id=pb.playbook_id
    and r.app_id=e.app_id
    and r.started_at >= now() - make_interval(secs=>pb.cooldown_seconds)
    and (r.mode='ENABLED' or pb.mode='SHADOW');

  if recent_count>0 then
    return jsonb_build_object(
      'event_id',e.id,
      'state','REMOTE_RECOVERY_ELIGIBLE',
      'reason','COOLDOWN_DEDUPED',
      'recovery_started',false
    );
  end if;

  if not coalesce(p_execute,false) or pb.mode='SHADOW' then
    insert into public.bsoc_recovery_runs(
      event_id,playbook_id,playbook_version,mode,state,initiated_by,target_user_id,
      app_id,route_module,attempt_count,before_state,proposed_actions,verification_result
    )
    values(
      e.id,pb.playbook_id,pb.version,'SHADOW','SHADOW_PROPOSED',actor,e.user_id,
      e.app_id,e.route_module,0,
      jsonb_build_object(
        'auth_state',e.auth_state,
        'sync_state',e.sync_state,
        'network_state',e.network_state,
        'pending_work_count',e.pending_work_count,
        'lifecycle_state',e.lifecycle_state
      ),
      jsonb_build_array(jsonb_build_object(
        'action_kind',pb.action_kind,
        'action_spec',pb.action_spec,
        'timeout_seconds',pb.timeout_seconds
      )),
      'NOT_RUN'
    )
    returning id into run_id;

    update public.bsoc_health_events
    set lifecycle_state='REMOTE_RECOVERY_ELIGIBLE',updated_at=now()
    where id=e.id;

    insert into public.bsoc_recovery_audit(
      initiator_id,target_user_id,app_id,route_module,playbook_id,playbook_version,
      recovery_run_id,event_id,reason,before_state,actions,verification_result,attempt_count
    )
    values(
      actor,e.user_id,e.app_id,e.route_module,pb.playbook_id,pb.version,
      run_id,e.id,left(coalesce(p_reason,'shadow evaluation'),500),
      jsonb_build_object(
        'auth_state',e.auth_state,'sync_state',e.sync_state,
        'network_state',e.network_state,'pending_work_count',e.pending_work_count
      ),
      jsonb_build_array(jsonb_build_object('would_execute',pb.action_kind)),
      'NOT_RUN',0
    );

    return jsonb_build_object(
      'event_id',e.id,
      'recovery_run_id',run_id,
      'state','SHADOW_PROPOSED',
      'playbook_id',pb.playbook_id,
      'playbook_version',pb.version,
      'would_execute',pb.action_kind,
      'recovery_started',false
    );
  end if;

  if e.app_id='BUKLOD_MAIN' and e.error_signature in ('SYNC_QUEUE_STUCK','AUTH_SESSION_STALE') and e.device_ref_hash is null then
    return jsonb_build_object('event_id',e.id,'state','RECOVERY_FAILED','reason','DEVICE_EVIDENCE_MISSING','recovery_started',false);
  end if;

  if pb.mode<>'ENABLED' or pb.kill_switch then
    raise exception 'Playbook is not enabled for execution';
  end if;
  if pb.qa_verified_at is null then
    raise exception 'Playbook cannot execute before QA verification';
  end if;
  if not pb.executor_ready then
    raise exception 'Playbook executor is not ready';
  end if;

  insert into public.bsoc_recovery_runs(
    event_id,playbook_id,playbook_version,mode,state,initiated_by,target_user_id,
    app_id,route_module,attempt_count,before_state,proposed_actions,verification_result
  )
  values(
    e.id,pb.playbook_id,pb.version,'ENABLED','REMOTE_RECOVERY_RUNNING',actor,e.user_id,
    e.app_id,e.route_module,1,
    jsonb_build_object(
      'auth_state',e.auth_state,
      'sync_state',e.sync_state,
      'network_state',e.network_state,
      'pending_work_count',e.pending_work_count,
      'lifecycle_state',e.lifecycle_state
    ),
    jsonb_build_array(jsonb_build_object(
      'action_kind',pb.action_kind,
      'action_spec',pb.action_spec
    )),
    'PENDING'
  )
  returning id into run_id;

  insert into public.bsoc_recovery_commands(
    recovery_run_id,target_user_id,app_id,action_kind,action_payload,expires_at
  )
  values(
    run_id,e.user_id,e.app_id,pb.action_kind,
    jsonb_build_object(
      'playbook_id',pb.playbook_id,
      'playbook_version',pb.version,
      'event_id',e.id,
      'timeout_seconds',pb.timeout_seconds,
      'action_spec',pb.action_spec
    ) || case when e.app_id='BUKLOD_MAIN' and e.error_signature in ('SYNC_QUEUE_STUCK','AUTH_SESSION_STALE') then jsonb_build_object('target_device_ref_hash',e.device_ref_hash) else '{}'::jsonb end,
    now()+make_interval(secs=>case when e.app_id='BUKLOD_MAIN' and e.error_signature in ('SYNC_QUEUE_STUCK','AUTH_SESSION_STALE') then greatest(pb.timeout_seconds,120) else pb.timeout_seconds end)
  );

  update public.bsoc_health_events
  set lifecycle_state='REMOTE_RECOVERY_RUNNING',updated_at=now()
  where id=e.id;

  insert into public.bsoc_recovery_audit(
    initiator_id,target_user_id,app_id,route_module,playbook_id,playbook_version,
    recovery_run_id,event_id,reason,before_state,actions,verification_result,attempt_count
  )
  values(
    actor,e.user_id,e.app_id,e.route_module,pb.playbook_id,pb.version,
    run_id,e.id,left(coalesce(p_reason,'approved safe recovery'),500),
    jsonb_build_object(
      'auth_state',e.auth_state,'sync_state',e.sync_state,
      'network_state',e.network_state,'pending_work_count',e.pending_work_count
    ),
    jsonb_build_array(jsonb_build_object('queued',pb.action_kind)),
    'PENDING',1
  );

  return jsonb_build_object(
    'event_id',e.id,
    'recovery_run_id',run_id,
    'state','REMOTE_RECOVERY_RUNNING',
    'playbook_id',pb.playbook_id,
    'playbook_version',pb.version,
    'command_queued',true,
    'recovery_started',true
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.buklod_poll_recovery_commands_v1(p_app_id text, p_limit integer DEFAULT 5)
 RETURNS TABLE(command_id uuid, recovery_run_id uuid, action_kind text, action_payload jsonb, expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := auth.uid();
  app_key text := upper(trim(coalesce(p_app_id,'')));
  lim integer := greatest(1,least(coalesce(p_limit,5),20));
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if not exists(
    select 1 from public.bsoc_app_health_contracts
    where app_id=app_key and enabled
  ) then
    raise exception 'Unknown app health contract';
  end if;

  update public.bsoc_recovery_commands c
  set status='EXPIRED'
  where c.target_user_id=actor
    and c.app_id=app_key
    and c.status in ('PENDING','DELIVERED')
    and c.expires_at<=now();

  return query
  with chosen as (
    select c.id
    from public.bsoc_recovery_commands c
    where c.target_user_id=actor
      and c.app_id=app_key
      and c.status='PENDING'
      and not (c.action_payload ? 'target_device_ref_hash')
      and not (c.app_id='BUKLOD_MAIN' and c.action_kind in ('REQUEST_CLIENT_SESSION_REFRESH','REQUEST_CLIENT_SYNC_RESUME'))
      and c.expires_at>now()
    order by c.created_at
    limit lim
    for update skip locked
  ),
  delivered as (
    update public.bsoc_recovery_commands c
    set status='DELIVERED',delivered_at=now()
    from chosen x
    where c.id=x.id
    returning c.*
  )
  select d.id,d.recovery_run_id,d.action_kind,d.action_payload,d.expires_at
  from delivered d
  order by d.created_at;
end;
$function$;
CREATE OR REPLACE FUNCTION public.buklod_poll_recovery_commands_v2(p_app_id text, p_device_ref text, p_limit integer DEFAULT 5)
 RETURNS TABLE(command_id uuid, recovery_run_id uuid, action_kind text, action_payload jsonb, expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := auth.uid();
  app_key text := upper(trim(coalesce(p_app_id,'')));
  lim integer := greatest(1,least(coalesce(p_limit,5),20));
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if p_device_ref is null or length(p_device_ref) not between 12 and 160 then raise exception 'Device reference required'; end if;
  if not exists(
    select 1 from public.bsoc_app_health_contracts
    where app_id=app_key and enabled
  ) then
    raise exception 'Unknown app health contract';
  end if;

  update public.bsoc_recovery_commands c
  set status='EXPIRED'
  where c.target_user_id=actor
    and c.app_id=app_key
    and c.status in ('PENDING','DELIVERED')
    and c.expires_at<=now();

  return query
  with chosen as (
    select c.id
    from public.bsoc_recovery_commands c
    where c.target_user_id=actor
      and c.app_id=app_key
      and c.status='PENDING'
      and (case when c.app_id='BUKLOD_MAIN' and c.action_kind in ('REQUEST_CLIENT_SESSION_REFRESH','REQUEST_CLIENT_SYNC_RESUME') or c.action_payload ? 'target_device_ref_hash'
        then c.action_payload->>'target_device_ref_hash'=md5(trim(p_device_ref))
        else true end)
      and c.expires_at>now()
    order by c.created_at
    limit lim
    for update skip locked
  ),
  delivered as (
    update public.bsoc_recovery_commands c
    set status='DELIVERED',delivered_at=now()
    from chosen x
    where c.id=x.id
    returning c.*
  )
  select d.id,d.recovery_run_id,d.action_kind,d.action_payload-'target_device_ref_hash',d.expires_at
  from delivered d
  order by d.created_at;
end;
$function$;
CREATE OR REPLACE FUNCTION public.buklod_bsoc_process_closed_loop_v1(p_limit integer DEFAULT 200)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  lim integer:=greatest(1,least(coalesce(p_limit,200),1000));
  action_whitelist text[]:=array[
    'REQUEST_CLIENT_SESSION_REFRESH',
    'REQUEST_CLIENT_SYNC_RESUME',
    'REQUEST_CLIENT_ROUTE_RECOVERY',
    'REQUEST_CLIENT_PUSH_REFRESH',
    'REQUEST_CLIENT_ORG_RERESOLVE'
  ];
  v_expired integer:=0;
  v_shadow integer:=0;
  v_remote_started integer:=0;
  v_escalated integer:=0;
  v_skipped integer:=0;
  v_run_id uuid;
  v_recent integer;
  v_attempts integer;
  v_case uuid;
  v_corr jsonb;
  e public.bsoc_health_events%rowtype;
  pb public.bsoc_recovery_playbooks%rowtype;
  expired_run record;
begin
  /*
   * First correlate shared failures so individual users do not create a
   * recovery or support storm while one system incident is active.
   */
  v_corr:=public.buklod_bsoc_correlate_health_incidents_system_v1(20,5);

  /*
   * Commands that passed their verified execution window fail closed.
   * No timeout can become AUTO_HEALED.
   */
  for expired_run in
    select
      r.id as recovery_run_id,
      r.event_id,
      r.target_user_id,
      r.app_id,
      r.route_module,
      r.playbook_id,
      r.playbook_version,
      r.before_state,
      r.proposed_actions,
      r.started_at,
      r.attempt_count
    from public.bsoc_recovery_runs r
    where r.state in ('REMOTE_RECOVERY_RUNNING','VERIFYING')
      and exists (
        select 1
        from public.bsoc_recovery_commands c
        where c.recovery_run_id=r.id
          and c.status in ('PENDING','DELIVERED','EXPIRED')
          and c.expires_at<=now()
      )
    order by r.started_at
    limit lim
    for update of r skip locked
  loop
    update public.bsoc_recovery_commands
    set status='EXPIRED'
    where recovery_run_id=expired_run.recovery_run_id
      and status in ('PENDING','DELIVERED');

    update public.bsoc_recovery_runs
    set state='RECOVERY_FAILED',
        verification_result='FAIL',
        failure_reason='RECOVERY_TIMEOUT',
        finished_at=now(),
        updated_at=now()
    where id=expired_run.recovery_run_id
      and state in ('REMOTE_RECOVERY_RUNNING','VERIFYING');

    update public.bsoc_health_events
    set lifecycle_state='RECOVERY_FAILED',
        updated_at=now()
    where id=expired_run.event_id
      and lifecycle_state not in ('AUTO_HEALED','LINKED_TO_INCIDENT');

    insert into public.bsoc_recovery_audit(
      initiator_id,
      target_user_id,
      app_id,
      route_module,
      playbook_id,
      playbook_version,
      recovery_run_id,
      event_id,
      reason,
      before_state,
      actions,
      after_state,
      verification_result,
      duration_ms,
      attempt_count
    )
    values(
      null,
      expired_run.target_user_id,
      expired_run.app_id,
      expired_run.route_module,
      expired_run.playbook_id,
      expired_run.playbook_version,
      expired_run.recovery_run_id,
      expired_run.event_id,
      'remote recovery timed out before verification proof',
      expired_run.before_state,
      expired_run.proposed_actions,
      jsonb_build_object('failure_reason','RECOVERY_TIMEOUT'),
      'FAIL',
      greatest(
        0,
        (extract(epoch from (now()-expired_run.started_at))*1000)::integer
      ),
      expired_run.attempt_count
    );

    v_expired:=v_expired+1;
  end loop;

  /*
   * Process only unresolved, non-incident health events. Local SUCCESS is
   * intentionally left alone: no support case, no remote action, no fake
   * AUTO_HEALED transition.
   */
  for e in
    select he.*
    from public.bsoc_health_events he
    where he.incident_id is null
      and he.support_case_id is null
      and he.lifecycle_state in (
        'DETECTED',
        'LOCAL_RECOVERY_ATTEMPTED',
        'REMOTE_RECOVERY_ELIGIBLE',
        'RECOVERY_FAILED'
      )
    order by
      case he.severity
        when 'CRITICAL' then 1
        when 'ERROR' then 2
        when 'WARNING' then 3
        else 4
      end,
      he.last_seen_at
    limit lim
    for update skip locked
  loop
    if e.local_self_heal_result='SUCCESS' then
      v_skipped:=v_skipped+1;
      continue;
    end if;

    if e.privacy_classification='SECURITY_REVIEW_REQUIRED'
       or e.auth_state='LOCKED'
       or e.error_signature like 'FINANCE%'
       or e.error_signature like 'PAYOUT%'
       or e.error_signature like 'ROLE_%'
       or e.error_signature like 'ACCOUNT_DELETE%'
       or e.error_signature like 'SECURITY_%'
       or e.error_signature like 'OWNERSHIP_%'
       or e.error_signature like 'BREAK_GLASS%' then
      v_case:=public.buklod_bsoc_system_escalate_health_event_v1(
        e.id,
        'Human-controlled safety boundary. Automatic recovery prohibited.'
      );

      if v_case is not null then
        v_escalated:=v_escalated+1;
      end if;

      continue;
    end if;

    pb:=null;

    select p.*
    into pb
    from public.bsoc_recovery_playbooks p
    where p.health_category=e.health_category
      and p.error_signature=e.error_signature
      and (p.app_id is null or p.app_id=e.app_id)
      and p.risk_level='LOW'
      and p.action_kind=any(action_whitelist)
      and not p.kill_switch
      and p.mode<>'DISABLED'
    order by
      case when p.app_id=e.app_id then 0 else 1 end,
      p.version desc
    limit 1;

    if not found then
      if e.lifecycle_state='RECOVERY_FAILED'
         or e.last_seen_at<=now()-interval '2 minutes' then
        v_case:=public.buklod_bsoc_system_escalate_health_event_v1(
          e.id,
          'No eligible LOW-risk automatic recovery playbook.'
        );

        if v_case is not null then
          v_escalated:=v_escalated+1;
        end if;
      else
        v_skipped:=v_skipped+1;
      end if;

      continue;
    end if;

    select count(*)
    into v_attempts
    from public.bsoc_recovery_runs r
    where r.event_id=e.id
      and r.playbook_id=pb.playbook_id;

    if v_attempts>=pb.max_attempts then
      v_case:=public.buklod_bsoc_system_escalate_health_event_v1(
        e.id,
        'Automatic recovery reached the playbook max-attempt limit.'
      );

      if v_case is not null then
        v_escalated:=v_escalated+1;
      end if;

      continue;
    end if;

    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
      concat_ws('|','BSOC_RECOVERY',e.user_id::text,e.app_id,pb.playbook_id),0));
    select count(*)
    into v_recent
    from public.bsoc_recovery_runs r
    where r.target_user_id=e.user_id
      and r.playbook_id=pb.playbook_id
      and r.app_id=e.app_id
      and r.started_at>=now()-make_interval(secs=>pb.cooldown_seconds);

    if v_recent>0 then
      if pb.mode='SHADOW'
         and e.last_seen_at<=now()-interval '2 minutes' then
        v_case:=public.buklod_bsoc_system_escalate_health_event_v1(
          e.id,
          'Playbook remains in SHADOW and the user is still unresolved.'
        );

        if v_case is not null then
          v_escalated:=v_escalated+1;
        end if;
      else
        v_skipped:=v_skipped+1;
      end if;

      continue;
    end if;

    if pb.mode='SHADOW' then
      insert into public.bsoc_recovery_runs(
        event_id,
        playbook_id,
        playbook_version,
        mode,
        state,
        initiated_by,
        target_user_id,
        app_id,
        route_module,
        attempt_count,
        before_state,
        proposed_actions,
        verification_result
      )
      values(
        e.id,
        pb.playbook_id,
        pb.version,
        'SHADOW',
        'SHADOW_PROPOSED',
        null,
        e.user_id,
        e.app_id,
        e.route_module,
        0,
        jsonb_build_object(
          'auth_state',e.auth_state,
          'sync_state',e.sync_state,
          'network_state',e.network_state,
          'pending_work_count',e.pending_work_count,
          'lifecycle_state',e.lifecycle_state
        ),
        jsonb_build_array(jsonb_build_object(
          'would_execute',pb.action_kind,
          'timeout_seconds',pb.timeout_seconds
        )),
        'NOT_RUN'
      )
      returning id into v_run_id;

      update public.bsoc_health_events
      set lifecycle_state='REMOTE_RECOVERY_ELIGIBLE',
          updated_at=now()
      where id=e.id;

      insert into public.bsoc_recovery_audit(
        initiator_id,
        target_user_id,
        app_id,
        route_module,
        playbook_id,
        playbook_version,
        recovery_run_id,
        event_id,
        reason,
        before_state,
        actions,
        verification_result,
        attempt_count
      )
      values(
        null,
        e.user_id,
        e.app_id,
        e.route_module,
        pb.playbook_id,
        pb.version,
        v_run_id,
        e.id,
        'automatic SHADOW evaluation; no mutation executed',
        jsonb_build_object(
          'auth_state',e.auth_state,
          'sync_state',e.sync_state,
          'network_state',e.network_state,
          'pending_work_count',e.pending_work_count
        ),
        jsonb_build_array(jsonb_build_object('would_execute',pb.action_kind)),
        'NOT_RUN',
        0
      );

      v_shadow:=v_shadow+1;

      /*
       * SHADOW proves decision quality but does not heal a user. After a
       * short grace window unresolved users are routed to human support.
       */
      if e.last_seen_at<=now()-interval '2 minutes' then
        v_case:=public.buklod_bsoc_system_escalate_health_event_v1(
          e.id,
          'Playbook is in SHADOW. User remains unresolved and requires support.'
        );

        if v_case is not null then
          v_escalated:=v_escalated+1;
        end if;
      end if;

      continue;
    end if;

    if e.app_id='BUKLOD_MAIN' and e.error_signature in ('SYNC_QUEUE_STUCK','AUTH_SESSION_STALE') and e.device_ref_hash is null and pb.mode='ENABLED' then
      v_case:=public.buklod_bsoc_system_escalate_health_event_v1(e.id,'Device evidence missing; remote execution withheld.');
      if v_case is not null then v_escalated:=v_escalated+1; end if;
      continue;
    end if;

    if pb.mode='ENABLED'
       and pb.qa_verified_at is not null
       and pb.executor_ready then
      insert into public.bsoc_recovery_runs(
        event_id,
        playbook_id,
        playbook_version,
        mode,
        state,
        initiated_by,
        target_user_id,
        app_id,
        route_module,
        attempt_count,
        before_state,
        proposed_actions,
        verification_result
      )
      values(
        e.id,
        pb.playbook_id,
        pb.version,
        'ENABLED',
        'REMOTE_RECOVERY_RUNNING',
        null,
        e.user_id,
        e.app_id,
        e.route_module,
        1,
        jsonb_build_object(
          'auth_state',e.auth_state,
          'sync_state',e.sync_state,
          'network_state',e.network_state,
          'pending_work_count',e.pending_work_count,
          'lifecycle_state',e.lifecycle_state
        ),
        jsonb_build_array(jsonb_build_object(
          'action_kind',pb.action_kind,
          'action_spec',pb.action_spec
        )),
        'PENDING'
      )
      returning id into v_run_id;

      insert into public.bsoc_recovery_commands(
        recovery_run_id,
        target_user_id,
        app_id,
        action_kind,
        action_payload,
        expires_at
      )
      values(
        v_run_id,
        e.user_id,
        e.app_id,
        pb.action_kind,
        jsonb_build_object(
          'playbook_id',pb.playbook_id,
          'playbook_version',pb.version,
          'event_id',e.id,
          'timeout_seconds',pb.timeout_seconds,
          'action_spec',pb.action_spec
        ) || case when e.app_id='BUKLOD_MAIN' and e.error_signature in ('SYNC_QUEUE_STUCK','AUTH_SESSION_STALE') then jsonb_build_object('target_device_ref_hash',e.device_ref_hash) else '{}'::jsonb end,
        now()+make_interval(secs=>case when e.app_id='BUKLOD_MAIN' and e.error_signature in ('SYNC_QUEUE_STUCK','AUTH_SESSION_STALE') then greatest(pb.timeout_seconds,120) else pb.timeout_seconds end)
      );

      update public.bsoc_health_events
      set lifecycle_state='REMOTE_RECOVERY_RUNNING',
          updated_at=now()
      where id=e.id;

      insert into public.bsoc_recovery_audit(
        initiator_id,
        target_user_id,
        app_id,
        route_module,
        playbook_id,
        playbook_version,
        recovery_run_id,
        event_id,
        reason,
        before_state,
        actions,
        verification_result,
        attempt_count
      )
      values(
        null,
        e.user_id,
        e.app_id,
        e.route_module,
        pb.playbook_id,
        pb.version,
        v_run_id,
        e.id,
        'automatic verified LOW-risk recovery queued',
        jsonb_build_object(
          'auth_state',e.auth_state,
          'sync_state',e.sync_state,
          'network_state',e.network_state,
          'pending_work_count',e.pending_work_count
        ),
        jsonb_build_array(jsonb_build_object('queued',pb.action_kind)),
        'PENDING',
        1
      );

      v_remote_started:=v_remote_started+1;
      continue;
    end if;

    /*
     * RESTRICTED or not-yet-verified executors never mutate automatically.
     */
    if e.lifecycle_state='RECOVERY_FAILED'
       or e.last_seen_at<=now()-interval '2 minutes' then
      v_case:=public.buklod_bsoc_system_escalate_health_event_v1(
        e.id,
        'Automatic playbook is restricted or not fully verified/executor-ready.'
      );

      if v_case is not null then
        v_escalated:=v_escalated+1;
      end if;
    else
      v_skipped:=v_skipped+1;
    end if;
  end loop;

  /*
   * A timeout from an ENABLED remote recovery is unresolved and must be
   * escalated unless incident correlation already absorbed it.
   */
  for e in
    select he.*
    from public.bsoc_health_events he
    where he.lifecycle_state='RECOVERY_FAILED'
      and he.incident_id is null
      and he.support_case_id is null
      and he.updated_at<=now()-interval '15 seconds'
    order by he.updated_at
    limit lim
    for update skip locked
  loop
    v_case:=public.buklod_bsoc_system_escalate_health_event_v1(
      e.id,
      'Verified remote recovery failed or timed out.'
    );

    if v_case is not null then
      v_escalated:=v_escalated+1;
    end if;
  end loop;

  return jsonb_build_object(
    'processed_at',now(),
    'correlation',v_corr,
    'expired_recoveries',v_expired,
    'shadow_proposals',v_shadow,
    'remote_recoveries_started',v_remote_started,
    'support_escalations',v_escalated,
    'skipped_or_waiting',v_skipped
  );
end;
$function$;
REVOKE ALL ON FUNCTION private.buklod_record_recovery_verification_r2(uuid,text,boolean,text,jsonb,text) FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION public.buklod_record_recovery_verification_v1(p_recovery_run_id uuid, p_verification_type text, p_success boolean, p_evidence_code text, p_safe_metrics jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $wrapper$
  SELECT private.buklod_record_recovery_verification_r2(p_recovery_run_id,p_verification_type,p_success,p_evidence_code,p_safe_metrics,null);
$wrapper$;
CREATE OR REPLACE FUNCTION public.buklod_record_recovery_verification_v2(p_recovery_run_id uuid,p_verification_type text,p_success boolean,p_evidence_code text,p_device_ref text,p_safe_metrics jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $wrapper$
  SELECT private.buklod_record_recovery_verification_r2(p_recovery_run_id,p_verification_type,p_success,p_evidence_code,p_safe_metrics,p_device_ref);
$wrapper$;
REVOKE ALL ON FUNCTION public.buklod_record_recovery_verification_v2(uuid,text,boolean,text,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buklod_record_recovery_verification_v2(uuid,text,boolean,text,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.buklod_poll_recovery_commands_v2(text,text,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buklod_poll_recovery_commands_v2(text,text,integer) TO authenticated;
CREATE OR REPLACE FUNCTION public.buklod_record_health_event_v1(p_client_event_id text, p_app_id text, p_app_version text, p_platform text, p_environment text, p_route_module text, p_health_category text, p_severity text, p_safe_error_code text, p_error_signature text, p_device_ref text, p_session_ref text, p_network_state text, p_auth_state text, p_sync_state text, p_local_storage_state text, p_notification_state text, p_last_successful_action text, p_pending_work_count integer, p_known_incident_hint text, p_local_self_heal_attempted boolean, p_local_self_heal_result text, p_correlation_key text, p_privacy_classification text, p_detected_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := auth.uid();
  contract public.bsoc_app_health_contracts%rowtype;
  app_key text := upper(trim(coalesce(p_app_id,'')));
  category_key text := upper(trim(coalesce(p_health_category,'')));
  severity_key text := upper(trim(coalesce(p_severity,'')));
  platform_key text := lower(trim(coalesce(p_platform,'')));
  env_key text := lower(trim(coalesce(p_environment,'')));
  err_code text := upper(trim(coalesce(p_safe_error_code,'')));
  signature text := upper(trim(coalesce(p_error_signature,'')));
  corr text := upper(trim(coalesce(p_correlation_key,'')));
  local_result text := upper(trim(coalesce(p_local_self_heal_result,'NOT_ATTEMPTED')));
  privacy_key text := upper(trim(coalesce(p_privacy_classification,'OPERATIONAL')));
  existing_id uuid;
  new_id uuid;
  deduped boolean := false;
  detected timestamptz := coalesce(p_detected_at,now());
  now_ts timestamptz := now();
begin
  if actor is null then raise exception 'Authentication required'; end if;

  if not exists(
    select 1 from public.profiles p
    where p.id=actor and coalesce(p.is_active,true)
  ) then
    raise exception 'Active BUKLOD account required';
  end if;

  select * into contract
  from public.bsoc_app_health_contracts c
  where c.app_id=app_key and c.enabled;

  if not found then raise exception 'Unknown or disabled BUKLOD health contract'; end if;
  if not (category_key = any(contract.accepted_categories)) then
    raise exception 'Unsupported health category';
  end if;
  if env_key not in ('production','staging','development') then raise exception 'Invalid environment'; end if;
  if platform_key not in ('android','ios','web','desktop','server','other') then raise exception 'Invalid platform'; end if;
  if severity_key not in ('INFO','WARNING','ERROR','CRITICAL') then raise exception 'Invalid severity'; end if;
  if local_result not in ('NOT_ATTEMPTED','SUCCESS','FAILED','INELIGIBLE','UNKNOWN') then raise exception 'Invalid local recovery result'; end if;
  if privacy_key not in ('OPERATIONAL','MINIMAL','SECURITY_REVIEW_REQUIRED') then raise exception 'Invalid privacy classification'; end if;
  if detected > now_ts + interval '5 minutes'
     or detected < now_ts - make_interval(secs => contract.max_event_age_seconds) then
    raise exception 'Health event timestamp outside accepted window';
  end if;

  if err_code !~ '^[A-Z0-9_.:-]{2,96}$'
     or signature !~ '^[A-Z0-9_.:-]{2,120}$'
     or corr !~ '^[A-Z0-9_.:-]{2,160}$' then
    raise exception 'Health codes must use privacy-safe stable identifiers';
  end if;

  if nullif(trim(coalesce(p_route_module,'')),'') is not null
     and trim(p_route_module) !~ '^[A-Za-z0-9_./:-]{1,160}$' then
    raise exception 'Route/module must be a safe identifier';
  end if;

  if nullif(trim(coalesce(p_last_successful_action,'')),'') is not null
     and upper(trim(p_last_successful_action)) !~ '^[A-Z0-9_.:-]{2,96}$' then
    raise exception 'Last successful action must be a safe code';
  end if;

  if nullif(trim(coalesce(p_known_incident_hint,'')),'') is not null
     and upper(trim(p_known_incident_hint)) !~ '^[A-Z0-9_.:-]{2,96}$' then
    raise exception 'Known incident hint must be a safe code';
  end if;

  if coalesce(p_pending_work_count,0) < 0 or coalesce(p_pending_work_count,0) > 1000000 then
    raise exception 'Invalid pending work count';
  end if;

  if nullif(trim(coalesce(p_client_event_id,'')),'') is not null then
    select e.id into existing_id
    from public.bsoc_health_events e
    where e.user_id=actor
      and e.app_id=app_key
      and e.client_event_id=left(trim(p_client_event_id),120)
    limit 1;

    if existing_id is not null then
      return jsonb_build_object('event_id',existing_id,'deduped',true,'reason','CLIENT_EVENT_ID');
    end if;
  end if;

  if app_key='BUKLOD_MAIN' and signature in ('SYNC_QUEUE_STUCK','AUTH_SESSION_STALE') then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
      concat_ws('|','BSOC_ACTIVE_CASE',actor::text,app_key,env_key,platform_key,signature),0));
  end if;

  if app_key='BUKLOD_MAIN' and signature in ('SYNC_QUEUE_STUCK','AUTH_SESSION_STALE') then
    -- Scheduler may hold the event row before the family lock. NOWAIT avoids
    -- lock-order deadlock; the client retains the event for bounded retry.
  select e.id into existing_id
  from public.bsoc_health_events e
  where e.user_id=actor
    and e.app_id=app_key
    and e.error_signature=signature
    and e.correlation_key=corr
    and (app_key<>'BUKLOD_MAIN' or signature not in ('SYNC_QUEUE_STUCK','AUTH_SESSION_STALE') or (
      e.device_ref_hash is not distinct from case when nullif(trim(coalesce(p_device_ref,'')),'') is null then null else md5(trim(p_device_ref)) end
      and e.environment=env_key and e.platform=platform_key
      and e.lifecycle_state not in ('AUTO_HEALED','REMOTE_RECOVERY_RUNNING','VERIFYING')
    ))
    and e.last_seen_at >= now_ts - make_interval(secs => contract.dedupe_window_seconds)
  order by e.last_seen_at desc
  limit 1
  for update nowait;
  else
  select e.id into existing_id
  from public.bsoc_health_events e
  where e.user_id=actor
    and e.app_id=app_key
    and e.error_signature=signature
    and e.correlation_key=corr
    and (app_key<>'BUKLOD_MAIN' or signature not in ('SYNC_QUEUE_STUCK','AUTH_SESSION_STALE') or (
      e.device_ref_hash is not distinct from case when nullif(trim(coalesce(p_device_ref,'')),'') is null then null else md5(trim(p_device_ref)) end
      and e.environment=env_key and e.platform=platform_key
      and e.lifecycle_state not in ('AUTO_HEALED','REMOTE_RECOVERY_RUNNING','VERIFYING')
    ))
    and e.last_seen_at >= now_ts - make_interval(secs => contract.dedupe_window_seconds)
  order by e.last_seen_at desc
  limit 1
  for update;
  end if;

  if existing_id is not null then
    update public.bsoc_health_events e
    set last_seen_at=greatest(e.last_seen_at,detected),
        repeat_count=e.repeat_count+1,
        severity=case
          when e.severity='CRITICAL' or severity_key='CRITICAL' then 'CRITICAL'
          when e.severity='ERROR' or severity_key='ERROR' then 'ERROR'
          when e.severity='WARNING' or severity_key='WARNING' then 'WARNING'
          else 'INFO'
        end,
        network_state=coalesce(nullif(upper(trim(coalesce(p_network_state,''))),''),e.network_state),
        auth_state=coalesce(nullif(upper(trim(coalesce(p_auth_state,''))),''),e.auth_state),
        sync_state=coalesce(nullif(upper(trim(coalesce(p_sync_state,''))),''),e.sync_state),
        local_storage_state=coalesce(nullif(upper(trim(coalesce(p_local_storage_state,''))),''),e.local_storage_state),
        notification_state=coalesce(nullif(upper(trim(coalesce(p_notification_state,''))),''),e.notification_state),
        pending_work_count=greatest(e.pending_work_count,coalesce(p_pending_work_count,0)),
        local_self_heal_attempted=e.local_self_heal_attempted or coalesce(p_local_self_heal_attempted,false),
        local_self_heal_result=case
          when local_result='SUCCESS' then 'SUCCESS'
          when local_result='FAILED' and e.local_self_heal_result<>'SUCCESS' then 'FAILED'
          else e.local_self_heal_result
        end,
        lifecycle_state=case
          when coalesce(p_local_self_heal_attempted,false) then 'LOCAL_RECOVERY_ATTEMPTED'
          else e.lifecycle_state
        end,
        updated_at=now_ts
    where e.id=existing_id;
    deduped:=true;
    new_id:=existing_id;
  else
    insert into public.bsoc_health_events(
      client_event_id,occurred_at,user_id,user_ref,device_ref_hash,session_ref_hash,
      app_id,app_version,platform,environment,route_module,health_category,severity,
      safe_error_code,error_signature,network_state,auth_state,sync_state,
      local_storage_state,notification_state,last_successful_action,pending_work_count,
      known_incident_hint,local_self_heal_attempted,local_self_heal_result,
      correlation_key,privacy_classification,first_seen_at,last_seen_at,lifecycle_state
    )
    values(
      nullif(left(trim(coalesce(p_client_event_id,'')),120),''),
      detected,
      actor,
      substr(md5(actor::text),1,16),
      case when nullif(trim(coalesce(p_device_ref,'')),'') is null then null else md5(trim(p_device_ref)) end,
      case when nullif(trim(coalesce(p_session_ref,'')),'') is null then null else md5(trim(p_session_ref)) end,
      app_key,
      nullif(left(trim(coalesce(p_app_version,'')),80),''),
      platform_key,
      env_key,
      nullif(left(trim(coalesce(p_route_module,'')),160),''),
      category_key,
      severity_key,
      err_code,
      signature,
      nullif(upper(left(trim(coalesce(p_network_state,'')),40)),''),
      nullif(upper(left(trim(coalesce(p_auth_state,'')),40)),''),
      nullif(upper(left(trim(coalesce(p_sync_state,'')),40)),''),
      nullif(upper(left(trim(coalesce(p_local_storage_state,'')),40)),''),
      nullif(upper(left(trim(coalesce(p_notification_state,'')),40)),''),
      nullif(upper(left(trim(coalesce(p_last_successful_action,'')),96)),''),
      coalesce(p_pending_work_count,0),
      nullif(upper(left(trim(coalesce(p_known_incident_hint,'')),96)),''),
      coalesce(p_local_self_heal_attempted,false),
      local_result,
      corr,
      privacy_key,
      detected,
      detected,
      case when coalesce(p_local_self_heal_attempted,false)
           then 'LOCAL_RECOVERY_ATTEMPTED' else 'DETECTED' end
    )
    returning id into new_id;
  end if;

  return jsonb_build_object(
    'event_id',new_id,
    'deduped',deduped,
    'local_self_heal_result',local_result,
    'support_case_created',false
  );
end;
$function$;
-- A completed recovery is not yet a verified support resolution. Require a
-- fresh same-device follow-up after 24h, without recurrence or human intervention.
CREATE OR REPLACE FUNCTION public.buklod_bsoc_recovery_followups_v2(p_device_ref text)
RETURNS TABLE(recovery_run_id uuid, verification_type text)
LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $followups$
  SELECT r.id,pb.verification_type
  FROM public.bsoc_recovery_runs r
  JOIN public.bsoc_recovery_playbooks pb ON pb.playbook_id=r.playbook_id AND pb.version=r.playbook_version
  JOIN public.bsoc_health_events e ON e.id=r.event_id
  JOIN public.user_feedback f ON f.id=e.support_case_id
  JOIN public.bsoc_recovery_commands c ON c.recovery_run_id=r.id
  WHERE auth.uid() IS NOT NULL AND r.target_user_id=auth.uid()
    AND r.app_id='BUKLOD_MAIN' AND r.state='AUTO_HEALED' AND r.verification_result='PASS'
    AND r.finished_at <= now()-interval '24 hours' AND r.finished_at >= now()-interval '7 days'
    AND e.error_signature IN ('SYNC_QUEUE_STUCK','AUTH_SESSION_STALE')
    AND f.status='new' AND f.assigned_to IS NULL AND f.resolution IS NULL
    AND f.diagnostics->>'source'='BSOC_CLOSED_LOOP_SELF_HEAL'
    AND NOT EXISTS (SELECT 1 FROM public.bsoc_case_messages m WHERE m.case_id=f.id)
    AND NOT EXISTS (SELECT 1 FROM public.bsoc_case_attachments a WHERE a.case_id=f.id)
    AND NOT EXISTS (SELECT 1 FROM public.bsoc_case_fix_tracking t WHERE t.case_id=f.id)
    AND e.device_ref_hash=md5(trim(p_device_ref))
    AND c.action_payload->>'target_device_ref_hash'=md5(trim(p_device_ref))
    AND length(p_device_ref) BETWEEN 12 AND 160
    AND NOT EXISTS (SELECT 1 FROM public.bsoc_recovery_verifications v WHERE v.recovery_run_id=r.id AND v.verification_type='RECOVERY_FOLLOWUP')
  ORDER BY r.finished_at LIMIT 3;
$followups$;
CREATE OR REPLACE FUNCTION public.buklod_bsoc_confirm_recovery_followup_v2(p_recovery_run_id uuid,p_device_ref text,p_healthy boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $followup$
DECLARE
  actor uuid:=auth.uid();
  r public.bsoc_recovery_runs%rowtype;
  e public.bsoc_health_events%rowtype;
  f public.user_feedback%rowtype;
  device_hash text:=md5(trim(p_device_ref));
BEGIN
  IF actor IS NULL OR p_device_ref IS NULL OR length(p_device_ref) NOT BETWEEN 12 AND 160 THEN
    RAISE EXCEPTION 'Authentication and device required';
  END IF;
  SELECT * INTO r FROM public.bsoc_recovery_runs WHERE id=p_recovery_run_id AND target_user_id=actor FOR UPDATE;
  IF NOT FOUND OR r.app_id<>'BUKLOD_MAIN' OR r.state<>'AUTO_HEALED' OR r.verification_result<>'PASS' OR r.finished_at IS NULL
     OR r.finished_at>now()-interval '24 hours' OR r.finished_at<now()-interval '7 days' THEN
    RAISE EXCEPTION 'Recovery not eligible for follow-up';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bsoc_recovery_commands c WHERE c.recovery_run_id=r.id AND c.status='ACKNOWLEDGED' AND c.action_payload->>'target_device_ref_hash'=device_hash) THEN
    RAISE EXCEPTION 'Recovery device mismatch';
  END IF;
  SELECT * INTO e FROM public.bsoc_health_events WHERE id=r.event_id;
  IF NOT FOUND OR e.user_id<>actor OR e.device_ref_hash IS DISTINCT FROM device_hash OR e.error_signature NOT IN ('SYNC_QUEUE_STUCK','AUTH_SESSION_STALE') OR e.support_case_id IS NULL THEN
    RETURN jsonb_build_object('resolved',false,'reason','CASE_NOT_ELIGIBLE');
  END IF;
  -- Do not wait on an event-row lock while holding the family lock.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(concat_ws('|','BSOC_ACTIVE_CASE',actor::text,e.app_id,e.environment,e.platform,e.error_signature),0));
  SELECT * INTO f FROM public.user_feedback WHERE id=e.support_case_id AND user_id=actor FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('resolved',false,'reason','CASE_NOT_FOUND'); END IF;
  IF EXISTS (SELECT 1 FROM public.bsoc_recovery_verifications v WHERE v.recovery_run_id=r.id AND v.verification_type='RECOVERY_FOLLOWUP') THEN
    RETURN jsonb_build_object('resolved',f.status='resolved','reason','FOLLOWUP_ALREADY_RECORDED');
  END IF;
  IF f.status<>'new' OR f.assigned_to IS NOT NULL OR f.resolution IS NOT NULL OR f.diagnostics->>'source' IS DISTINCT FROM 'BSOC_CLOSED_LOOP_SELF_HEAL'
    OR EXISTS(SELECT 1 FROM public.bsoc_case_messages WHERE case_id=f.id)
    OR EXISTS(SELECT 1 FROM public.bsoc_case_attachments WHERE case_id=f.id)
    OR EXISTS(SELECT 1 FROM public.bsoc_case_fix_tracking WHERE case_id=f.id) THEN
    RETURN jsonb_build_object('resolved',false,'reason','HUMAN_REVIEW_REQUIRED');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.bsoc_recovery_verifications v
    WHERE v.recovery_run_id=r.id AND v.reporter_user_id=actor AND v.success
      AND ((e.error_signature='SYNC_QUEUE_STUCK' AND v.evidence_code='SYNC_HANDLER_RECEIPTS_V2' AND v.safe_metrics->'server_ack'='true'::jsonb AND v.safe_metrics->'remaining_pending_count'='0'::jsonb)
        OR (e.error_signature='AUTH_SESSION_STALE' AND v.evidence_code='AUTH_SERVER_HEARTBEAT_V2' AND v.safe_metrics->'protected_route_ok'='true'::jsonb AND v.safe_metrics->'user_context_ok'='true'::jsonb))
  ) THEN RETURN jsonb_build_object('resolved',false,'reason','INITIAL_PROOF_MISSING'); END IF;
  IF coalesce(p_healthy,false)=false OR EXISTS (
    SELECT 1 FROM public.bsoc_health_events h WHERE h.user_id=actor AND h.app_id=e.app_id
     AND h.environment=e.environment AND h.platform=e.platform AND h.error_signature=e.error_signature
     AND (h.last_seen_at>r.started_at OR (h.support_case_id=f.id AND (h.device_ref_hash IS DISTINCT FROM device_hash OR h.incident_id IS NOT NULL)))
  ) THEN
    INSERT INTO public.bsoc_recovery_verifications(recovery_run_id,reporter_user_id,verification_type,success,evidence_code,safe_metrics)
      VALUES(r.id,actor,'RECOVERY_FOLLOWUP',false,'RECURRENCE_OR_UNHEALTHY','{}');
    RETURN jsonb_build_object('resolved',false,'reason','RECURRENCE_OR_UNHEALTHY');
  END IF;
  INSERT INTO public.bsoc_recovery_verifications(recovery_run_id,reporter_user_id,verification_type,success,evidence_code,safe_metrics)
    VALUES(r.id,actor,'RECOVERY_FOLLOWUP',true,'SAME_DEVICE_POST_RECOVERY_PROBE','{"current_state_ok":true}');
  UPDATE public.user_feedback SET status='resolved',resolved_at=now(),updated_at=now(),
    resolution='BSOC: initial recovery evidence and same-device follow-up passed after 24 hours; no matching recurrence observed. Reopen if issue returns.'
    WHERE id=f.id;
  INSERT INTO public.bsoc_recovery_audit(target_user_id,app_id,route_module,recovery_run_id,event_id,reason,actions,after_state,verification_result,support_case_id)
    VALUES(actor,e.app_id,e.route_module,r.id,e.id,'Automatic resolution after positive follow-up',jsonb_build_array(jsonb_build_object('action','RESOLVE_AUTO_CASE')),jsonb_build_object('case_status','resolved'),'PASS',f.id);
  RETURN jsonb_build_object('resolved',true,'reason','POSITIVE_FOLLOWUP');
END;
$followup$;
REVOKE ALL ON FUNCTION public.buklod_bsoc_recovery_followups_v2(text),public.buklod_bsoc_confirm_recovery_followup_v2(uuid,text,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.buklod_bsoc_recovery_followups_v2(text),public.buklod_bsoc_confirm_recovery_followup_v2(uuid,text,boolean) TO authenticated;

commit;
