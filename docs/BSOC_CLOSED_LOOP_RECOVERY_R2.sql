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

CREATE OR REPLACE FUNCTION public.buklod_record_recovery_verification_v1(p_recovery_run_id uuid, p_verification_type text, p_success boolean, p_evidence_code text, p_safe_metrics jsonb DEFAULT '{}'::jsonb)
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
begin
  if actor is null then raise exception 'Authentication required'; end if;

  select * into r
  from public.bsoc_recovery_runs
  where id=p_recovery_run_id
  for update;
  if not found then raise exception 'Recovery run not found'; end if;
  if r.target_user_id<>actor then raise exception 'Recovery run belongs to another user'; end if;
  if r.mode<>'ENABLED' then raise exception 'Shadow runs cannot be marked AUTO_HEALED'; end if;
  if r.state not in ('REMOTE_RECOVERY_RUNNING','VERIFYING') then
    raise exception 'Recovery run is not awaiting verification';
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

  if coalesce(p_success,false) and upper(pb.verification_type)='SYNC_ACK' then
    if p_evidence_code is distinct from 'SYNC_HANDLER_RECEIPTS_V2'
       or metrics->'server_ack' is distinct from 'true'::jsonb
       or metrics->'remaining_pending_count' is distinct from '0'::jsonb
       or jsonb_typeof(metrics->'pending_work_count') is distinct from 'number' then
      p_success:=false; p_evidence_code:='SYNC_EVIDENCE_INSUFFICIENT';
    elsif (metrics->>'pending_work_count')::numeric<=0 then
      p_success:=false; p_evidence_code:='SYNC_EVIDENCE_INSUFFICIENT';
    end if;
  elsif coalesce(p_success,false) and upper(pb.verification_type)='AUTH_HEARTBEAT' then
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
    and r.mode='ENABLED';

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
    ),
    now()+make_interval(secs=>pb.timeout_seconds)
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
commit;
