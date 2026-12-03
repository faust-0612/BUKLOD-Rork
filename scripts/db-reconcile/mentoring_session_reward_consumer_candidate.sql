-- DEV-only financial integration candidate. Install after timed verification candidate.
-- Disabled by default. Never enable until trusted verification, accountability, reversal,
-- existing reward policy, isolated DB transaction tests and compatible RC are verified.
begin;
create table private.buklod_timed_reward_cutover_v1(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 activated_at timestamptz,
 check(not enabled or activated_at is not null)
);
insert into private.buklod_timed_reward_cutover_v1(singleton,enabled) values(true,false);
alter table private.buklod_timed_reward_cutover_v1 enable row level security;
revoke all on private.buklod_timed_reward_cutover_v1 from public,anon,authenticated,service_role;
alter table private.buklod_timed_reward_outbox_v1 drop constraint buklod_timed_reward_outbox_v1_state_check;
alter table private.buklod_timed_reward_outbox_v1 add constraint buklod_timed_reward_outbox_v1_state_check check(state in ('pending_integration','credited'));
alter table private.buklod_timed_reward_outbox_v1 add column credited_at timestamptz,
 add column bp_ledger_id uuid references public.buklod_points_ledger(id),
 add column qmp_event_id uuid references private.buklod_community_qmp_events(id),
 add constraint buklod_timed_reward_receipt_consistent_v1 check(
 (state='pending_integration' and credited_at is null and bp_ledger_id is null and qmp_event_id is null)
 or (state='credited' and credited_at is not null and bp_ledger_id is not null and qmp_event_id is not null)
 );
-- Separate, constrained worker: only canonical verified mentoring outbox is a source.
-- No amount, account, contribution type, settlement period, or credit flag from a client.
-- Community QMP velocity/bonus rules remain intact for all unrelated activity.
create function public.buklod_credit_verified_mentoring_reward_v1(p_source_key text)
returns jsonb language plpgsql security definer set search_path='' as $credit$
declare q private.buklod_timed_reward_outbox_v1;
 s private.buklod_mentor_timed_sessions_v1;
 cutover private.buklod_timed_reward_cutover_v1;
 period private.buklod_community_settlement_periods;
 rule private.buklod_community_qmp_rule_versions;
 pid uuid; bp_id uuid; qmp_id uuid; inserted_event uuid; expected_type text; expected_bp int; expected_qmp int;
begin
 select * into cutover from private.buklod_timed_reward_cutover_v1 where singleton=true for share;
 if not found or not cutover.enabled or cutover.activated_at is null then return jsonb_build_object('state','disabled'); end if;
 select * into q from private.buklod_timed_reward_outbox_v1 where source_key=p_source_key;
 if not found then return jsonb_build_object('state','unavailable'); end if;
 if q.state='credited' then return jsonb_build_object('state','credited','bp_ledger_id',q.bp_ledger_id,'qmp_event_id',q.qmp_event_id); end if;
 -- Lock session before outbox: finalization holds the same session before inserting receipts.
 select * into s from private.buklod_mentor_timed_sessions_v1 where id=q.session_id for share;
 if not found then return jsonb_build_object('state','unavailable'); end if;
 select * into q from private.buklod_timed_reward_outbox_v1 where source_key=p_source_key and session_id=s.id for update;
 if not found then return jsonb_build_object('state','unavailable'); end if;
 if q.state='credited' then return jsonb_build_object('state','credited','bp_ledger_id',q.bp_ledger_id,'qmp_event_id',q.qmp_event_id); end if;
 if not found or s.state<>'ended_pending_evidence' or s.started_at<cutover.activated_at or q.mentor_id<>s.mentor_id
 or not exists(select 1 from private.buklod_timed_evidence_validation_v1 e where e.session_id=s.id and e.evidence_path=s.evidence_path)
 then return jsonb_build_object('state','held','reason','SESSION_OR_EVIDENCE_INVALID'); end if;
 -- Exclude inactive/protected principals and ensure current authorization.
 if not exists(select 1 from public.profiles p where p.id=s.mentor_id and p.is_active=true and p.user_deactivated_at is null and p.role::text<>'system_admin')
 or exists(select 1 from public.user_roles r where r.user_id=s.mentor_id and r.role='system_admin' and r.is_active)
 or exists(select 1 from public.buklod_foundation_protected_principals p where p.user_id=s.mentor_id and p.protected)
 or coalesce(private.buklod_is_platform_official_v1(s.mentor_id),true)
 or exists(select 1 from public.buklod_scope_role_assignments r join public.buklod_scopes sc on sc.id=r.scope_id where r.user_id=s.mentor_id and r.status='ACTIVE' and r.role_key='SYSTEM_ADMIN' and sc.scope_type='SYSTEM' and sc.status='ACTIVE')
 or not exists(select 1 from public.buklod_scope_role_assignments r where r.user_id=s.mentor_id and r.scope_id=s.scope_id and r.status='ACTIVE' and r.role_key in ('ADMIN','CLUSTER_ADMIN'))
 or not coalesce(public.buklod_user_is_active_scope_member(s.scope_id,s.mentor_id),false)
 or not coalesce(public.has_capability(s.mentor_id,'mentor'),false)
 then return jsonb_build_object('state','held','reason','MENTOR_INELIGIBLE'); end if;
 -- Recovery is recorded by the verified-learner trigger before the outbox is consumed.
 if not exists(select 1 from private.buklod_mentor_accountability_cutover_v1 c where c.singleton and c.enabled)
 or not exists(select 1 from private.buklod_mentor_accountability_v1 a where a.mentor_id=s.mentor_id and a.observed_at>=now()-interval '2 hours' and not a.hold_regular_reward)
 then return jsonb_build_object('state','held','reason','ACCOUNTABILITY_NOT_VERIFIED'); end if;
 if q.mentee_id is null then
  expected_bp:=50;expected_qmp:=12;expected_type:='VERIFIED_MENTOR_SESSION';
  if q.source_key<>'mentor_session:'||s.id::text or not exists(select 1 from private.buklod_timed_verified_mentee_v1 v where v.session_id=s.id) then return jsonb_build_object('state','held','reason','NO_VERIFIED_LEARNER'); end if;
 else
  expected_bp:=5;expected_qmp:=1;expected_type:='VERIFIED_MENTOR_MENTEE';
  if q.source_key<>'mentor_session_mentee:'||s.id::text||':'||q.mentee_id::text
  or q.mentee_id=s.mentor_id or not exists(select 1 from private.buklod_timed_verified_mentee_v1 v where v.session_id=s.id and v.user_id=q.mentee_id)
  then return jsonb_build_object('state','held','reason','LEARNER_NOT_VERIFIED'); end if;
 end if;
 if q.bp<>expected_bp or q.qmp<>expected_qmp then raise exception 'Unexpected mentoring reward rate'; end if;
 -- Serialize credits for this mentor. No changes to other financial functions.
 perform pg_advisory_xact_lock(hashtextextended('buklod:mentor-reward:'||q.mentor_id::text,0));
 period:=private.buklod_community_qmp_ensure_period_v1();pid:=period.id;
 select * into period from private.buklod_community_settlement_periods p where p.id=pid for share;
 if period.id is null or period.status<>'OPEN' or q.created_at<period.starts_at or q.created_at>=period.ends_at
 then return jsonb_build_object('state','held','reason','SETTLEMENT_RECONCILIATION_REQUIRED'); end if;
 select * into rule from private.buklod_community_qmp_rule_versions r where r.rule_version=period.rule_version;
 if not coalesce((rule.config#>>'{activation,event_recording_enabled}')::boolean,false) then return jsonb_build_object('state','held','reason','QMP_RECORDING_DISABLED'); end if;
 -- Atomic BP and QMP credit in the existing canonical ledgers. Verified mentoring is
 -- a separate base contribution, not a community content bonus or cash withdrawal.
 -- The default-disabled cutover must not be enabled until source reversal integration exists.
 perform public.buklod_award_verification_points_v1(q.mentor_id,q.bp,lower(expected_type),q.source_key,s.id,'Verified mentoring reward',null);
 select l.id into bp_id from public.buklod_points_ledger l
 where l.user_id=q.mentor_id and l.source_key=q.source_key and l.direction='credit' and l.points=q.bp and l.source_id=s.id and l.activity_type=lower(expected_type);
 if bp_id is null then raise exception 'BP ledger receipt mismatch'; end if;
 insert into private.buklod_community_qmp_events(user_id,content_id,source_event_key,contribution_type,base_qmp,bonus_qmp,total_qmp,settlement_period_id,rule_version,state,qualification_state,reason_code,metadata)
 values(q.mentor_id,null,q.source_key,expected_type,q.qmp,0,q.qmp,period.id,period.rule_version,'QUALIFIED','QUALIFIED','VERIFIED_MENTORING',jsonb_build_object('session_id',s.id,'mentee_id',q.mentee_id,'source','timed_mentoring_v1'))
 on conflict(source_event_key) do nothing returning id into inserted_event;
 if inserted_event is not null then
  insert into private.buklod_community_qmp_accounts(user_id,settlement_period_id,qualified_qmp,held_qmp,reversed_qmp,updated_at)
  values(q.mentor_id,period.id,q.qmp,0,0,clock_timestamp())
  on conflict(user_id,settlement_period_id) do update set qualified_qmp=private.buklod_community_qmp_accounts.qualified_qmp+excluded.qualified_qmp,updated_at=clock_timestamp();
 end if;
 select e.id into qmp_id from private.buklod_community_qmp_events e where e.source_event_key=q.source_key and e.user_id=q.mentor_id and e.contribution_type=expected_type and e.content_id is null and e.total_qmp=q.qmp and e.base_qmp=q.qmp and e.bonus_qmp=0 and e.state='QUALIFIED' and e.qualification_state='QUALIFIED' and e.settlement_period_id=period.id;
 if qmp_id is null then raise exception 'QMP ledger receipt mismatch'; end if;
 update private.buklod_timed_reward_outbox_v1 set state='credited',credited_at=clock_timestamp(),bp_ledger_id=bp_id,qmp_event_id=qmp_id where source_key=q.source_key;
 return jsonb_build_object('state','credited','bp_ledger_id',bp_id,'qmp_event_id',qmp_id);
end; $credit$;
revoke all on function public.buklod_credit_verified_mentoring_reward_v1(text) from public,anon,authenticated;
grant execute on function public.buklod_credit_verified_mentoring_reward_v1(text) to service_role;
commit;
