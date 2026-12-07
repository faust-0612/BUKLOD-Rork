-- Synthetic isolated PG fixture. Production metadata (column types, defaults, non-FK constraints) only; no production records, auth users, grants or secrets. External dependencies mocked.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE SCHEMA auth;
CREATE SCHEMA private;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TYPE public.feedback_category AS ENUM ('bug','usability','content','privacy','feature_request','other');
CREATE TYPE public.feedback_status AS ENUM ('new','triaged','in_progress','resolved','closed');
CREATE FUNCTION public.buklod_bsoc_can(text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid()='00000000-0000-4000-8000-000000000001'::uuid $$;
CREATE FUNCTION public.buklod_bsoc_correlate_health_incidents_system_v1(integer,integer) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
CREATE TABLE public.bsoc_app_health_contracts (
  "app_id" text NOT NULL,
  "contract_version" integer DEFAULT 1 NOT NULL,
  "display_name" text NOT NULL,
  "enabled" boolean DEFAULT true NOT NULL,
  "accepted_categories" text[] DEFAULT ARRAY['AUTH'::text, 'SESSION'::text, 'NETWORK'::text, 'SYNC'::text, 'ROUTE'::text, 'LOADING'::text, 'LOCAL_STORAGE'::text, 'SUBMISSION'::text, 'NOTIFICATION'::text, 'PERMISSION'::text, 'API'::text, 'CACHE'::text, 'ENTITLEMENT'::text, 'ORG_CONTEXT'::text, 'DEVICE_CONFLICT'::text, 'SERVICE_DEPENDENCY'::text, 'UNKNOWN'::text] NOT NULL,
  "privacy_policy" text DEFAULT 'OPERATIONAL_METADATA_ONLY'::text NOT NULL,
  "max_event_age_seconds" integer DEFAULT 86400 NOT NULL,
  "dedupe_window_seconds" integer DEFAULT 300 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_by" uuid,
  CONSTRAINT "bsoc_app_health_contracts_contract_version_check" CHECK ((contract_version > 0)),
  CONSTRAINT "bsoc_app_health_contracts_dedupe_window_seconds_check" CHECK (((dedupe_window_seconds >= 10) AND (dedupe_window_seconds <= 3600))),
  CONSTRAINT "bsoc_app_health_contracts_max_event_age_seconds_check" CHECK (((max_event_age_seconds >= 60) AND (max_event_age_seconds <= 604800))),
  CONSTRAINT "bsoc_app_health_contracts_pkey" PRIMARY KEY (app_id)
);
ALTER TABLE public.bsoc_app_health_contracts ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.bsoc_health_events (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "client_event_id" text,
  "occurred_at" timestamp with time zone NOT NULL,
  "received_at" timestamp with time zone DEFAULT now() NOT NULL,
  "user_id" uuid NOT NULL,
  "user_ref" text NOT NULL,
  "device_ref_hash" text,
  "session_ref_hash" text,
  "app_id" text NOT NULL,
  "app_version" text,
  "platform" text NOT NULL,
  "environment" text NOT NULL,
  "route_module" text,
  "health_category" text NOT NULL,
  "severity" text NOT NULL,
  "safe_error_code" text NOT NULL,
  "error_signature" text NOT NULL,
  "network_state" text,
  "auth_state" text,
  "sync_state" text,
  "local_storage_state" text,
  "notification_state" text,
  "last_successful_action" text,
  "pending_work_count" integer DEFAULT 0 NOT NULL,
  "known_incident_hint" text,
  "local_self_heal_attempted" boolean DEFAULT false NOT NULL,
  "local_self_heal_result" text,
  "correlation_key" text NOT NULL,
  "privacy_classification" text DEFAULT 'OPERATIONAL'::text NOT NULL,
  "first_seen_at" timestamp with time zone NOT NULL,
  "last_seen_at" timestamp with time zone NOT NULL,
  "repeat_count" integer DEFAULT 1 NOT NULL,
  "lifecycle_state" text DEFAULT 'DETECTED'::text NOT NULL,
  "support_case_id" uuid,
  "incident_id" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "bsoc_health_events_category_chk" CHECK ((health_category = ANY (ARRAY['AUTH'::text, 'SESSION'::text, 'NETWORK'::text, 'SYNC'::text, 'ROUTE'::text, 'LOADING'::text, 'LOCAL_STORAGE'::text, 'SUBMISSION'::text, 'NOTIFICATION'::text, 'PERMISSION'::text, 'API'::text, 'CACHE'::text, 'ENTITLEMENT'::text, 'ORG_CONTEXT'::text, 'DEVICE_CONFLICT'::text, 'SERVICE_DEPENDENCY'::text, 'UNKNOWN'::text]))),
  CONSTRAINT "bsoc_health_events_env_chk" CHECK ((environment = ANY (ARRAY['production'::text, 'staging'::text, 'development'::text]))),
  CONSTRAINT "bsoc_health_events_lifecycle_state_check" CHECK ((lifecycle_state = ANY (ARRAY['DETECTED'::text, 'DIAGNOSING'::text, 'LOCAL_RECOVERY_ATTEMPTED'::text, 'REMOTE_RECOVERY_ELIGIBLE'::text, 'REMOTE_RECOVERY_RUNNING'::text, 'VERIFYING'::text, 'AUTO_HEALED'::text, 'RECOVERY_FAILED'::text, 'ESCALATED'::text, 'LINKED_TO_INCIDENT'::text]))),
  CONSTRAINT "bsoc_health_events_local_result_chk" CHECK (((local_self_heal_result IS NULL) OR (local_self_heal_result = ANY (ARRAY['NOT_ATTEMPTED'::text, 'SUCCESS'::text, 'FAILED'::text, 'INELIGIBLE'::text, 'UNKNOWN'::text])))),
  CONSTRAINT "bsoc_health_events_pending_work_count_check" CHECK (((pending_work_count >= 0) AND (pending_work_count <= 1000000))),
  CONSTRAINT "bsoc_health_events_pkey" PRIMARY KEY (id),
  CONSTRAINT "bsoc_health_events_platform_chk" CHECK ((platform = ANY (ARRAY['android'::text, 'ios'::text, 'web'::text, 'desktop'::text, 'server'::text, 'other'::text]))),
  CONSTRAINT "bsoc_health_events_privacy_chk" CHECK ((privacy_classification = ANY (ARRAY['OPERATIONAL'::text, 'MINIMAL'::text, 'SECURITY_REVIEW_REQUIRED'::text]))),
  CONSTRAINT "bsoc_health_events_repeat_count_check" CHECK ((repeat_count >= 1)),
  CONSTRAINT "bsoc_health_events_severity_chk" CHECK ((severity = ANY (ARRAY['INFO'::text, 'WARNING'::text, 'ERROR'::text, 'CRITICAL'::text])))
);
ALTER TABLE public.bsoc_health_events ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.bsoc_recovery_audit (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "initiator_id" uuid,
  "target_user_id" uuid,
  "app_id" text NOT NULL,
  "route_module" text,
  "playbook_id" text,
  "playbook_version" integer,
  "recovery_run_id" uuid,
  "event_id" uuid,
  "reason" text NOT NULL,
  "before_state" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "actions" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "after_state" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "verification_result" text,
  "duration_ms" integer,
  "attempt_count" integer DEFAULT 0 NOT NULL,
  "incident_id" uuid,
  "support_case_id" uuid,
  "occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "bsoc_recovery_audit_pkey" PRIMARY KEY (id)
);
ALTER TABLE public.bsoc_recovery_audit ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.bsoc_recovery_commands (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "recovery_run_id" uuid NOT NULL,
  "target_user_id" uuid NOT NULL,
  "app_id" text NOT NULL,
  "action_kind" text NOT NULL,
  "action_payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "status" text DEFAULT 'PENDING'::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "delivered_at" timestamp with time zone,
  "acknowledged_at" timestamp with time zone,
  "expires_at" timestamp with time zone NOT NULL,
  CONSTRAINT "bsoc_recovery_commands_pkey" PRIMARY KEY (id),
  CONSTRAINT "bsoc_recovery_commands_recovery_run_id_action_kind_key" UNIQUE (recovery_run_id, action_kind),
  CONSTRAINT "bsoc_recovery_commands_status_check" CHECK ((status = ANY (ARRAY['PENDING'::text, 'DELIVERED'::text, 'ACKNOWLEDGED'::text, 'EXPIRED'::text, 'CANCELLED'::text])))
);
ALTER TABLE public.bsoc_recovery_commands ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.bsoc_recovery_playbooks (
  "playbook_id" text NOT NULL,
  "version" integer NOT NULL,
  "app_id" text,
  "module_pattern" text,
  "health_category" text NOT NULL,
  "error_signature" text NOT NULL,
  "risk_level" text NOT NULL,
  "action_kind" text NOT NULL,
  "action_spec" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "max_attempts" integer DEFAULT 1 NOT NULL,
  "timeout_seconds" integer DEFAULT 30 NOT NULL,
  "cooldown_seconds" integer DEFAULT 300 NOT NULL,
  "verification_type" text NOT NULL,
  "verification_criteria" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "safe_stop_behavior" text NOT NULL,
  "escalation_target" text NOT NULL,
  "audit_required" boolean DEFAULT true NOT NULL,
  "mode" text DEFAULT 'SHADOW'::text NOT NULL,
  "kill_switch" boolean DEFAULT false NOT NULL,
  "enabled_at" timestamp with time zone,
  "enabled_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "qa_verified_at" timestamp with time zone,
  "qa_verified_by" uuid,
  "executor_ready" boolean DEFAULT false NOT NULL,
  CONSTRAINT "bsoc_recovery_playbooks_cooldown_seconds_check" CHECK (((cooldown_seconds >= 0) AND (cooldown_seconds <= 86400))),
  CONSTRAINT "bsoc_recovery_playbooks_max_attempts_check" CHECK (((max_attempts >= 1) AND (max_attempts <= 5))),
  CONSTRAINT "bsoc_recovery_playbooks_mode_check" CHECK ((mode = ANY (ARRAY['DISABLED'::text, 'SHADOW'::text, 'ENABLED'::text, 'RESTRICTED'::text]))),
  CONSTRAINT "bsoc_recovery_playbooks_pkey" PRIMARY KEY (playbook_id, version),
  CONSTRAINT "bsoc_recovery_playbooks_risk_level_check" CHECK ((risk_level = ANY (ARRAY['LOW'::text, 'MEDIUM'::text, 'HIGH'::text, 'PROHIBITED'::text]))),
  CONSTRAINT "bsoc_recovery_playbooks_timeout_seconds_check" CHECK (((timeout_seconds >= 1) AND (timeout_seconds <= 300))),
  CONSTRAINT "bsoc_recovery_playbooks_version_check" CHECK ((version > 0))
);
ALTER TABLE public.bsoc_recovery_playbooks ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.bsoc_recovery_runs (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "event_id" uuid NOT NULL,
  "playbook_id" text NOT NULL,
  "playbook_version" integer NOT NULL,
  "mode" text NOT NULL,
  "state" text NOT NULL,
  "initiated_by" uuid,
  "target_user_id" uuid NOT NULL,
  "app_id" text NOT NULL,
  "route_module" text,
  "attempt_count" integer DEFAULT 0 NOT NULL,
  "before_state" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "proposed_actions" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "after_state" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "verification_result" text,
  "failure_reason" text,
  "incident_id" uuid,
  "support_case_id" uuid,
  "started_at" timestamp with time zone DEFAULT now() NOT NULL,
  "finished_at" timestamp with time zone,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "bsoc_recovery_runs_attempt_count_check" CHECK ((attempt_count >= 0)),
  CONSTRAINT "bsoc_recovery_runs_mode_check" CHECK ((mode = ANY (ARRAY['SHADOW'::text, 'ENABLED'::text]))),
  CONSTRAINT "bsoc_recovery_runs_pkey" PRIMARY KEY (id),
  CONSTRAINT "bsoc_recovery_runs_state_chk" CHECK ((state = ANY (ARRAY['DIAGNOSING'::text, 'REMOTE_RECOVERY_ELIGIBLE'::text, 'SHADOW_PROPOSED'::text, 'REMOTE_RECOVERY_RUNNING'::text, 'VERIFYING'::text, 'AUTO_HEALED'::text, 'RECOVERY_FAILED'::text, 'ESCALATED'::text, 'LINKED_TO_INCIDENT'::text]))),
  CONSTRAINT "bsoc_recovery_runs_verify_chk" CHECK (((verification_result IS NULL) OR (verification_result = ANY (ARRAY['PASS'::text, 'FAIL'::text, 'PENDING'::text, 'NOT_RUN'::text]))))
);
ALTER TABLE public.bsoc_recovery_runs ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.bsoc_recovery_verifications (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "recovery_run_id" uuid NOT NULL,
  "reporter_user_id" uuid NOT NULL,
  "verification_type" text NOT NULL,
  "success" boolean NOT NULL,
  "evidence_code" text NOT NULL,
  "safe_metrics" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "verified_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "bsoc_recovery_verifications_pkey" PRIMARY KEY (id)
);
ALTER TABLE public.bsoc_recovery_verifications ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.user_feedback (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid,
  "church_id" uuid,
  "group_id" uuid,
  "category" feedback_category NOT NULL,
  "title" text NOT NULL,
  "message" text NOT NULL,
  "status" feedback_status DEFAULT 'new'::feedback_status NOT NULL,
  "app_version" text,
  "app_environment" text,
  "diagnostics" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "assigned_to" uuid,
  "resolution" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "resolved_at" timestamp with time zone,
  CONSTRAINT "user_feedback_pkey" PRIMARY KEY (id)
);
ALTER TABLE public.user_feedback ENABLE ROW LEVEL SECURITY;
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

  select count(*) into recent_count
  from public.bsoc_recovery_runs r
  where r.target_user_id=e.user_id
    and r.playbook_id=pb.playbook_id
    and r.app_id=e.app_id
    and r.started_at >= now() - make_interval(secs=>pb.cooldown_seconds)
    and r.state not in ('RECOVERY_FAILED','ESCALATED');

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
          and c.status in ('PENDING','DELIVERED')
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
        ),
        now()+make_interval(secs=>pb.timeout_seconds)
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

REVOKE EXECUTE ON FUNCTION public.buklod_bsoc_system_escalate_health_event_v1(uuid,text),public.buklod_bsoc_process_closed_loop_v1(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.buklod_bsoc_system_escalate_health_event_v1(uuid,text),public.buklod_bsoc_process_closed_loop_v1(integer) TO service_role;
REVOKE EXECUTE ON FUNCTION public.buklod_record_recovery_verification_v1(uuid,text,boolean,text,jsonb), public.buklod_poll_recovery_commands_v1(text,integer),public.buklod_bsoc_escalate_health_event_v1(uuid,text),public.buklod_bsoc_orchestrate_recovery_v1(uuid,boolean,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.buklod_record_recovery_verification_v1(uuid,text,boolean,text,jsonb), public.buklod_poll_recovery_commands_v1(text,integer),public.buklod_bsoc_escalate_health_event_v1(uuid,text),public.buklod_bsoc_orchestrate_recovery_v1(uuid,boolean,text) TO authenticated;

CREATE TABLE public.profiles(id uuid PRIMARY KEY,is_active boolean DEFAULT true);
CREATE TABLE public.bsoc_case_messages(case_id uuid NOT NULL);
CREATE TABLE public.bsoc_case_attachments(case_id uuid NOT NULL);
CREATE TABLE public.bsoc_case_fix_tracking(case_id uuid PRIMARY KEY);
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

  select e.id into existing_id
  from public.bsoc_health_events e
  where e.user_id=actor
    and e.app_id=app_key
    and e.error_signature=signature
    and e.correlation_key=corr
    and e.last_seen_at >= now_ts - make_interval(secs => contract.dedupe_window_seconds)
  order by e.last_seen_at desc
  limit 1
  for update;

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
