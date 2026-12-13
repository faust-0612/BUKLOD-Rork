-- DEV candidate. Install after accountability and activity attribution candidates.
-- Disabled by default. No legacy balance changes; no unrestricted client credit RPC.
begin;
create table private.buklod_mentoring_extended_reward_cutover_v1(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 activated_at timestamptz,
 check(not enabled or activated_at is not null)
);
insert into private.buklod_mentoring_extended_reward_cutover_v1 values(true,false,null);
alter table private.buklod_mentoring_extended_reward_cutover_v1 enable row level security;
revoke all on private.buklod_mentoring_extended_reward_cutover_v1 from public,anon,authenticated,service_role;

create table private.buklod_mentoring_extended_receipts_v1(
 source_key text primary key,
 mentor_id uuid not null references auth.users(id),
 source_kind text not null check(source_kind in ('daily_bible','devotional','abc_growth_lesson','faithful_mentor')),
 source_id uuid not null,
 source_at timestamptz not null,
 bp integer not null,
 qmp integer not null,
 bp_ledger_id uuid not null unique references public.buklod_points_ledger(id),
 qmp_event_id uuid not null unique references private.buklod_community_qmp_events(id),
 credited_at timestamptz not null default clock_timestamp(),
 check((source_kind in ('daily_bible','devotional') and bp=2 and qmp=2) or
 (source_kind='abc_growth_lesson' and bp=5 and qmp=2) or
 (source_kind='faithful_mentor' and bp=200 and qmp=5))
);
create table private.buklod_mentoring_faithful_initial_v1(
 mentor_id uuid primary key references auth.users(id),
 qualifying_sessions uuid[] not null check(cardinality(qualifying_sessions)=3),
 qualified_at timestamptz not null,
 source_key text not null unique references private.buklod_mentoring_extended_receipts_v1(source_key)
);
create table private.buklod_mentoring_reward_review_v1(
 source_key text primary key,
 source_kind text not null,
 reason text not null,
 opened_at timestamptz not null default clock_timestamp(),
 last_seen_at timestamptz not null default clock_timestamp()
);
alter table private.buklod_mentoring_extended_receipts_v1 enable row level security;
alter table private.buklod_mentoring_faithful_initial_v1 enable row level security;
alter table private.buklod_mentoring_reward_review_v1 enable row level security;
revoke all on private.buklod_mentoring_extended_receipts_v1,private.buklod_mentoring_faithful_initial_v1,private.buklod_mentoring_reward_review_v1 from public,anon,authenticated,service_role;

create function private.buklod_mentoring_reward_principal_ok_v1(p_user uuid)
returns boolean language sql stable set search_path='' as $principal$
 select exists(select 1 from public.profiles p where p.id=p_user and p.is_active and p.user_deactivated_at is null and p.role::text<>'system_admin')
 and not exists(select 1 from public.user_roles r where r.user_id=p_user and r.role='system_admin' and r.is_active)
 and not exists(select 1 from public.buklod_foundation_protected_principals p where p.user_id=p_user and p.protected)
 and not coalesce(private.buklod_is_platform_official_v1(p_user),true)
 and not exists(select 1 from public.buklod_scope_role_assignments r join public.buklod_scopes s on s.id=r.scope_id where r.user_id=p_user and r.status='ACTIVE' and r.role_key='SYSTEM_ADMIN' and s.scope_type='SYSTEM' and s.status='ACTIVE');
$principal$;
revoke all on function private.buklod_mentoring_reward_principal_ok_v1(uuid) from public,anon,authenticated,service_role;

-- Internal writer only. Rate, user, and source are derived by the two wrappers.
-- It shares the canonical mentor reward lock, without changing global QMP caps.
create function private.buklod_credit_mentoring_extended_v1(p_key text,p_mentor uuid,p_kind text,p_source uuid,p_time timestamptz)
returns jsonb language plpgsql set search_path='' as $writer$
declare cfg private.buklod_mentoring_extended_reward_cutover_v1; old private.buklod_mentoring_extended_receipts_v1;
 period private.buklod_community_settlement_periods; rule private.buklod_community_qmp_rule_versions;
 bp_rate int; qmp_rate int; event_type text; bp_id uuid; qmp_id uuid; inserted_event uuid; pid uuid;
begin
 select * into cfg from private.buklod_mentoring_extended_reward_cutover_v1 where singleton for share;
 if not found or not cfg.enabled then return jsonb_build_object('state','disabled'); end if;
 if p_key is null or p_source is null or p_time is null or p_time<cfg.activated_at or not private.buklod_mentoring_reward_principal_ok_v1(p_mentor) then return jsonb_build_object('state','held','reason','INVALID_SOURCE_OR_PRINCIPAL'); end if;
 bp_rate:=case p_kind when 'daily_bible' then 2 when 'devotional' then 2 when 'abc_growth_lesson' then 5 when 'faithful_mentor' then 200 end;
 qmp_rate:=case when p_kind='faithful_mentor' then 5 else 2 end;
 event_type:=case when p_kind='faithful_mentor' then 'FAITHFUL_MENTOR' else 'MENTOR_ACTIVITY_SHARE_'||upper(p_kind) end;
 if bp_rate is null then raise exception 'Unsupported mentoring reward source'; end if;
 perform pg_advisory_xact_lock(hashtextextended('buklod:mentor-reward:'||p_mentor::text,0));
 select * into old from private.buklod_mentoring_extended_receipts_v1 where source_key=p_key;
 if found then
  if old.mentor_id<>p_mentor or old.source_kind<>p_kind or old.source_id<>p_source then raise exception 'Mentoring source receipt conflict'; end if;
  return jsonb_build_object('state','credited','bp_ledger_id',old.bp_ledger_id,'qmp_event_id',old.qmp_event_id);
 end if;
 period:=private.buklod_community_qmp_ensure_period_v1();pid:=period.id;
 select * into period from private.buklod_community_settlement_periods where id=pid for share;
 if not found or period.status<>'OPEN' or p_time<period.starts_at or p_time>=period.ends_at then return jsonb_build_object('state','held','reason','SETTLEMENT_RECONCILIATION_REQUIRED'); end if;
 select * into rule from private.buklod_community_qmp_rule_versions r where r.rule_version=period.rule_version;
 if not coalesce((rule.config#>>'{activation,event_recording_enabled}')::boolean,false) then return jsonb_build_object('state','held','reason','QMP_RECORDING_DISABLED'); end if;
 perform public.buklod_award_verification_points_v1(p_mentor,bp_rate,lower(event_type),p_key,p_source,'Verified mentoring recognition',null);
 select l.id into bp_id from public.buklod_points_ledger l where l.user_id=p_mentor and l.source_key=p_key and l.direction='credit' and l.points=bp_rate and l.activity_type=lower(event_type) and l.source_id=p_source;
 if bp_id is null then raise exception 'BP receipt mismatch'; end if;
 insert into private.buklod_community_qmp_events(user_id,content_id,source_event_key,contribution_type,base_qmp,bonus_qmp,total_qmp,settlement_period_id,rule_version,state,qualification_state,reason_code,metadata)
 values(p_mentor,null,p_key,event_type,qmp_rate,0,qmp_rate,period.id,period.rule_version,'QUALIFIED','QUALIFIED','VERIFIED_MENTORING',jsonb_build_object('source_kind',p_kind,'source_id',p_source))
 on conflict(source_event_key) do nothing returning id into inserted_event;
 if inserted_event is not null then
  insert into private.buklod_community_qmp_accounts(user_id,settlement_period_id,qualified_qmp,held_qmp,reversed_qmp,updated_at)
  values(p_mentor,period.id,qmp_rate,0,0,clock_timestamp())
  on conflict(user_id,settlement_period_id) do update set qualified_qmp=private.buklod_community_qmp_accounts.qualified_qmp+excluded.qualified_qmp,updated_at=clock_timestamp();
 end if;
 select e.id into qmp_id from private.buklod_community_qmp_events e where e.user_id=p_mentor and e.source_event_key=p_key and e.contribution_type=event_type and e.content_id is null and e.base_qmp=qmp_rate and e.total_qmp=qmp_rate and e.bonus_qmp=0 and e.settlement_period_id=period.id and e.state='QUALIFIED' and e.qualification_state='QUALIFIED';
 if qmp_id is null then raise exception 'QMP receipt mismatch'; end if;
 insert into private.buklod_mentoring_extended_receipts_v1(source_key,mentor_id,source_kind,source_id,source_at,bp,qmp,bp_ledger_id,qmp_event_id)
 values(p_key,p_mentor,p_kind,p_source,p_time,bp_rate,qmp_rate,bp_id,qmp_id);
 return jsonb_build_object('state','credited','bp_ledger_id',bp_id,'qmp_event_id',qmp_id);
end; $writer$;
revoke all on function private.buklod_credit_mentoring_extended_v1(text,uuid,text,uuid,timestamptz) from public,anon,authenticated,service_role;

-- Only exact canonical attribution can authorize a share. No learner award modification.
create function public.buklod_credit_mentoring_activity_share_v1(p_activity text,p_mentee uuid,p_item text)
returns jsonb language plpgsql security definer set search_path='' as $sharecredit$
declare a private.buklod_mentoring_activity_attribution_v1; cfg private.buklod_mentoring_extended_reward_cutover_v1; ledger uuid; k text; prior private.buklod_mentoring_extended_receipts_v1;
begin
 select * into cfg from private.buklod_mentoring_extended_reward_cutover_v1 where singleton;
 if not found or not cfg.enabled then return jsonb_build_object('state','disabled'); end if;
 select * into a from private.buklod_mentoring_activity_attribution_v1 where activity=p_activity and mentee_id=p_mentee and canonical_item=p_item for update;
 if not found or a.attribution_state<>'attributed' or a.observed_at<cfg.activated_at or a.mentor_id is null or a.mentor_id=a.mentee_id then return jsonb_build_object('state','held','reason','ATTRIBUTION_NOT_ELIGIBLE'); end if;
 k:='mentor_activity_share:'||a.activity||':'||a.mentee_id::text||':'||a.canonical_item;
 ledger:=private.buklod_mentoring_share_source_credit_v1(a.activity,a.mentee_id,a.canonical_item);
 select * into prior from private.buklod_mentoring_extended_receipts_v1 where source_key=k;
 if ledger is null or (prior.source_key is not null and prior.source_id<>ledger) then
  if prior.source_key is not null then
   insert into private.buklod_mentoring_reward_review_v1(source_key,source_kind,reason) values(k,a.activity,'SOURCE_INVALIDATED_OR_REPLACED')
   on conflict(source_key) do update set last_seen_at=clock_timestamp();
  end if;
  return jsonb_build_object('state','held','reason','SOURCE_RECONCILIATION_REQUIRED');
 end if;
 if not private.buklod_mentoring_reward_principal_ok_v1(a.mentor_id) or not private.buklod_mentoring_reward_principal_ok_v1(a.mentee_id) then return jsonb_build_object('state','held','reason','PROTECTED_OR_INACTIVE_PRINCIPAL'); end if;
 if not exists(select 1 from private.buklod_mentoring_share_cutover_v1 c where c.singleton and c.enabled and a.observed_at>=c.activated_at)
 or not exists(select 1 from private.buklod_mentor_accountability_cutover_v1 c where c.singleton and c.enabled and a.observed_at>=c.activated_at)
 or a.accountability_observed_at is null or a.accountability_observed_at>a.observed_at or a.accountability_observed_at<a.observed_at-interval '2 hours'
 or a.accountability_status not in ('active','reminder','paused') then return jsonb_build_object('state','held','reason','ACCOUNTABILITY_NOT_VERIFIED'); end if;
 return private.buklod_credit_mentoring_extended_v1(k,a.mentor_id,a.activity,ledger,a.observed_at);
end; $sharecredit$;
revoke all on function public.buklod_credit_mentoring_activity_share_v1(text,uuid,text) from public,anon,authenticated;
grant execute on function public.buklod_credit_mentoring_activity_share_v1(text,uuid,text) to service_role;

-- Initial achievement once per mentor. Future curriculum-cycle definition requires owner policy.
-- Count three DISTINCT verified sessions with credited base receipts, not three learners.
create function public.buklod_credit_faithful_mentor_initial_v1(p_mentor uuid)
returns jsonb language plpgsql security definer set search_path='' as $faithful$
declare cfg private.buklod_mentoring_extended_reward_cutover_v1; ids uuid[]; qualified timestamptz; k text; result jsonb;
begin
 select * into cfg from private.buklod_mentoring_extended_reward_cutover_v1 where singleton;
 if not found or not cfg.enabled then return jsonb_build_object('state','disabled'); end if;
 if not private.buklod_mentoring_reward_principal_ok_v1(p_mentor) then return jsonb_build_object('state','held','reason','MENTOR_INELIGIBLE'); end if;
 perform pg_advisory_xact_lock(hashtextextended('buklod:mentor-reward:'||p_mentor::text,0));
 k:='faithful_mentor:'||p_mentor::text||':initial';
 if exists(select 1 from private.buklod_mentoring_faithful_initial_v1 a where a.mentor_id=p_mentor) then return jsonb_build_object('state','already_credited'); end if;
 if not exists(select 1 from private.buklod_mentor_accountability_cutover_v1 c where c.singleton and c.enabled)
 or not exists(select 1 from private.buklod_mentor_accountability_v1 a where a.mentor_id=p_mentor and a.observed_at>=now()-interval '2 hours' and not a.hold_achievement)
 then return jsonb_build_object('state','held','reason','ACCOUNTABILITY_NOT_VERIFIED'); end if;
 select array_agg(q.id order by q.credited_at,q.id),max(q.credited_at) into ids,qualified from (
 select s.id,r.credited_at from private.buklod_mentor_timed_sessions_v1 s
 join private.buklod_timed_reward_outbox_v1 r on r.session_id=s.id and r.mentee_id is null and r.state='credited'
 join private.buklod_community_qmp_events e on e.id=r.qmp_event_id and e.state in ('QUALIFIED','FINALIZED')
 where s.mentor_id=p_mentor and s.started_at>=cfg.activated_at and s.state='ended_pending_evidence'
 and exists(select 1 from private.buklod_timed_verified_mentee_v1 v where v.session_id=s.id)
 and exists(select 1 from private.buklod_timed_evidence_validation_v1 v where v.session_id=s.id and v.evidence_path=s.evidence_path)
 order by r.credited_at,s.id limit 3) q;
 if coalesce(cardinality(ids),0)<>3 then return jsonb_build_object('state','pending','reason','THREE_VERIFIED_SESSIONS_REQUIRED'); end if;
 result:=private.buklod_credit_mentoring_extended_v1(k,p_mentor,'faithful_mentor',ids[3],qualified);
 if result->>'state'='credited' then
 insert into private.buklod_mentoring_faithful_initial_v1(mentor_id,qualifying_sessions,qualified_at,source_key)
 values(p_mentor,ids,qualified,k) on conflict(mentor_id) do nothing;
 end if;
 return result;
end; $faithful$;
revoke all on function public.buklod_credit_faithful_mentor_initial_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_credit_faithful_mentor_initial_v1(uuid) to service_role;
-- Source correction review is durable, but does NOT debit a learner or rewrite closed periods.
-- Do not enable until actual source-reversal linkage and audited finance resolution are verified.
commit;
