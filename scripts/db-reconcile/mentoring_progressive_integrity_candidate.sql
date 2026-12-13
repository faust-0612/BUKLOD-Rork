-- Approved Genesis progressive mentoring integrity policy. Scope: new timed mentoring.
-- Human-confirmed, evidence-linked case records; no automatic punishment from AI flags.
-- Review/appeal and reward gating do not alter any previously credited balance.
begin;
create table private.buklod_mentoring_integrity_cases_v1(
 id uuid primary key default gen_random_uuid(),
 session_id uuid not null references private.buklod_mentor_timed_sessions_v1(id),
 subject_id uuid not null references auth.users(id),
 mentor_id uuid not null references auth.users(id),
 state text not null default 'review' check(state in ('review','dismissed','confirmed','overturned')),
 finding text check(finding in ('warning','invalid_evidence','cheating','collusion','systematic_fraud')),
 opened_by uuid not null references auth.users(id),
 opened_at timestamptz not null default clock_timestamp(),
 evidence_note text not null check(length(evidence_note) between 10 and 500),
 decision_note text check(length(decision_note) between 10 and 500),
 decided_by uuid references auth.users(id),decided_at timestamptz,
 suspension_until timestamptz,requires_requalification boolean not null default false,
 requalified_at timestamptz,requalified_by uuid references auth.users(id),requalification_note text,
 appeal_note text check(length(appeal_note) between 10 and 1000),appealed_at timestamptz,
 appeal_result text check(appeal_result in ('upheld','overturned')),
 appeal_reviewed_by uuid references auth.users(id),appeal_reviewed_at timestamptz,appeal_review_note text,
 unique(session_id,subject_id),
 check((state='review' and decided_at is null and finding is null) or (state<>'review' and decided_at is not null and decided_by is not null)),
 check(state not in ('confirmed','overturned') or finding is not null)
);
alter table private.buklod_mentoring_integrity_cases_v1 enable row level security;
revoke all on private.buklod_mentoring_integrity_cases_v1 from public,anon,authenticated,service_role;
create index buklod_mentoring_integrity_subject_v1 on private.buklod_mentoring_integrity_cases_v1(subject_id,decided_at) where state='confirmed';
create function private.buklod_mentoring_integrity_suspension_v1(p_subject uuid,p_at timestamptz)
returns boolean language sql stable set search_path='' as $fn$
 select exists(select 1 from private.buklod_mentoring_integrity_cases_v1 c
 where c.subject_id=p_subject and c.state='confirmed'
 and c.finding in ('cheating','collusion','systematic_fraud') and p_at>=c.decided_at
 and (c.finding='systematic_fraud' or p_at<c.suspension_until or (c.requires_requalification and (c.requalified_at is null or p_at<c.requalified_at))));
$fn$;
revoke all on function private.buklod_mentoring_integrity_suspension_v1(uuid,timestamptz) from public,anon,authenticated,service_role;
create function private.buklod_mentoring_integrity_case_blocks_v1(p_session uuid,p_subject uuid)
returns boolean language sql stable set search_path='' as $fn$
 select exists(select 1 from private.buklod_mentoring_integrity_cases_v1 c where c.session_id=p_session and c.subject_id=p_subject
 and (c.state='review' or (c.state='confirmed' and c.finding<>'warning')));
$fn$;
revoke all on function private.buklod_mentoring_integrity_case_blocks_v1(uuid,uuid) from public,anon,authenticated,service_role;
create function private.buklod_mentoring_integrity_timed_reason_v1(p_session uuid,p_mentee uuid)
returns text language plpgsql stable set search_path='' as $fn$
declare s private.buklod_mentor_timed_sessions_v1; 
begin
 select * into s from private.buklod_mentor_timed_sessions_v1 where id=p_session;
 if not found then return 'SESSION_OR_EVIDENCE_INVALID';end if;
 if private.buklod_mentoring_integrity_case_blocks_v1(s.id,s.mentor_id) or
 (p_mentee is not null and private.buklod_mentoring_integrity_case_blocks_v1(s.id,p_mentee)) or
 (p_mentee is null and exists(select 1 from private.buklod_timed_verified_mentee_v1 v where v.session_id=s.id)
 and not exists(select 1 from private.buklod_timed_verified_mentee_v1 v where v.session_id=s.id and not private.buklod_mentoring_integrity_case_blocks_v1(s.id,v.user_id))) then
  if exists(select 1 from private.buklod_mentoring_integrity_cases_v1 c where c.session_id=s.id and c.state='review'
   and (c.subject_id=s.mentor_id or p_mentee is null or c.subject_id=p_mentee)) then return 'INTEGRITY_CASE_REVIEW';end if;
  return 'INTEGRITY_REWARD_DISQUALIFIED';
 end if;
 if private.buklod_mentoring_integrity_suspension_v1(s.mentor_id,s.started_at) then return 'INTEGRITY_REWARD_SUSPENDED';end if;
 return null;
end; $fn$;
revoke all on function private.buklod_mentoring_integrity_timed_reason_v1(uuid,uuid) from public,anon,authenticated,service_role;
-- Only previously credited receipts actually affected by a case are queued, including a dependent initial achievement.
create function private.buklod_mentoring_integrity_queue_review_v1(p_session uuid)
returns void language sql set search_path='' as $fn$
 insert into private.buklod_mentoring_reward_review_v1(source_key,source_kind,reason)
 select q.source_key,'timed_session','INTEGRITY_CASE_SOURCE_REVIEW' from private.buklod_timed_reward_outbox_v1 q
 where q.session_id=p_session and q.state='credited' and private.buklod_mentoring_integrity_timed_reason_v1(q.session_id,q.mentee_id) in ('INTEGRITY_CASE_REVIEW','INTEGRITY_REWARD_DISQUALIFIED')
 union all select f.source_key,'faithful_mentor','INTEGRITY_CASE_SOURCE_REVIEW'
 from private.buklod_mentoring_faithful_initial_v1 f where p_session=any(f.qualifying_sessions)
 and private.buklod_mentoring_integrity_timed_reason_v1(p_session,null) in ('INTEGRITY_CASE_REVIEW','INTEGRITY_REWARD_DISQUALIFIED')
 on conflict(source_key) do update set last_seen_at=clock_timestamp();
$fn$;
revoke all on function private.buklod_mentoring_integrity_queue_review_v1(uuid) from public,anon,authenticated,service_role;
create function public.buklod_admin_open_mentoring_integrity_v1(p_session uuid,p_subject uuid,p_evidence_note text)
returns uuid language plpgsql security definer set search_path='' as $fn$
declare actor uuid:=auth.uid(); mentor uuid; result uuid;
begin
 if actor is null or not coalesce(public.buklod_is_system_admin(),false) then raise exception 'System Admin required' using errcode='42501';end if;
 if length(trim(coalesce(p_evidence_note,''))) not between 10 and 500 or p_subject is null or p_subject=actor then raise exception 'Specific evidence and subject required';end if;
 select s.mentor_id into mentor from private.buklod_mentor_timed_sessions_v1 s where s.id=p_session;
 if not found or (p_subject<>mentor and not exists(select 1 from private.buklod_mentor_timed_attendees_v1 a where a.session_id=p_session and a.user_id=p_subject)) then raise exception 'Not a participant of the canonical session';end if;
 perform pg_advisory_xact_lock(hashtextextended('buklod:mentor-reward:'||mentor::text,0));
 insert into private.buklod_mentoring_integrity_cases_v1(session_id,subject_id,mentor_id,opened_by,evidence_note)
 values(p_session,p_subject,mentor,actor,trim(p_evidence_note)) on conflict(session_id,subject_id) do nothing returning id into result;
 if result is null then select id into result from private.buklod_mentoring_integrity_cases_v1 where session_id=p_session and subject_id=p_subject;end if;
 perform private.buklod_mentoring_integrity_queue_review_v1(p_session);
 return result;
end; $fn$;
create function public.buklod_admin_decide_mentoring_integrity_v1(p_case uuid,p_finding text,p_note text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare actor uuid:=auth.uid(); c private.buklod_mentoring_integrity_cases_v1; prior int; days int; ts timestamptz:=clock_timestamp(); until_at timestamptz; requal bool:=false;
begin
 if actor is null or not coalesce(public.buklod_is_system_admin(),false) then raise exception 'System Admin required' using errcode='42501';end if;
 if p_finding is null or p_finding not in ('dismissed','warning','invalid_evidence','cheating','collusion','systematic_fraud') or length(trim(coalesce(p_note,''))) not between 10 and 500 then raise exception 'Documented finding required';end if;
 select * into c from private.buklod_mentoring_integrity_cases_v1 where id=p_case;
 if not found or c.subject_id=actor then raise exception 'Case unavailable';end if;
 perform pg_advisory_xact_lock(hashtextextended('buklod:mentor-reward:'||c.mentor_id::text,0));
 perform pg_advisory_xact_lock(hashtextextended('buklod:mentor-integrity-subject:'||c.subject_id::text,0));
 select * into c from private.buklod_mentoring_integrity_cases_v1 where id=p_case for update;
 if c.state<>'review' then return jsonb_build_object('state',c.state,'finding',c.finding,'suspension_until',c.suspension_until,'requires_requalification',c.requires_requalification);end if;
 if p_finding in ('cheating','collusion') then
  select count(*) into prior from private.buklod_mentoring_integrity_cases_v1 where subject_id=c.subject_id and state='confirmed' and finding in ('cheating','collusion','systematic_fraud');
  days:=case when prior=0 then 7 when prior=1 then 30 else 90 end;
  until_at:=ts+make_interval(days=>days);requal:=prior>=2;
 end if;
 update private.buklod_mentoring_integrity_cases_v1 set state=case when p_finding='dismissed' then 'dismissed' else 'confirmed' end,
 finding=nullif(p_finding,'dismissed'),decision_note=trim(p_note),decided_by=actor,decided_at=ts,suspension_until=until_at,requires_requalification=requal
 where id=p_case returning * into c;
 perform private.buklod_mentoring_integrity_queue_review_v1(c.session_id);
 return jsonb_build_object('state',c.state,'finding',c.finding,'suspension_until',c.suspension_until,'requires_requalification',c.requires_requalification,'revoked',coalesce(c.finding='systematic_fraud',false));
end; $fn$;
create function public.buklod_appeal_mentoring_integrity_v1(p_case uuid,p_note text)
returns boolean language plpgsql security definer set search_path='' as $fn$
begin
 if auth.uid() is null or length(trim(coalesce(p_note,''))) not between 10 and 1000 then raise exception 'Sign in and provide appeal reason' using errcode='42501';end if;
 update private.buklod_mentoring_integrity_cases_v1 set appeal_note=trim(p_note),appealed_at=clock_timestamp()
 where id=p_case and subject_id=auth.uid() and state='confirmed' and appealed_at is null;
 return found;
end; $fn$;
create function public.buklod_admin_resolve_mentoring_integrity_appeal_v1(p_case uuid,p_overturn boolean,p_note text)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare actor uuid:=auth.uid(); c private.buklod_mentoring_integrity_cases_v1;
begin
 if actor is null or not coalesce(public.buklod_is_system_admin(),false) then raise exception 'System Admin required' using errcode='42501';end if;
 if p_overturn is null or length(trim(coalesce(p_note,''))) not between 10 and 500 then raise exception 'Documented appeal decision required';end if;
 select * into c from private.buklod_mentoring_integrity_cases_v1 where id=p_case;
 if not found or c.subject_id=actor then return false;end if;
 perform pg_advisory_xact_lock(hashtextextended('buklod:mentor-reward:'||c.mentor_id::text,0));
 perform pg_advisory_xact_lock(hashtextextended('buklod:mentor-integrity-subject:'||c.subject_id::text,0));
 update private.buklod_mentoring_integrity_cases_v1 set appeal_result=case when p_overturn then 'overturned' else 'upheld' end,
 state=case when p_overturn then 'overturned' else 'confirmed' end,appeal_reviewed_at=clock_timestamp(),appeal_reviewed_by=actor,appeal_review_note=trim(p_note)
 where id=p_case and state='confirmed' and appealed_at is not null and appeal_result is null;
 return found;
end; $fn$;
create function public.buklod_admin_requalify_mentoring_integrity_v1(p_case uuid,p_note text)
returns boolean language plpgsql security definer set search_path='' as $fn$
begin
 if auth.uid() is null or not coalesce(public.buklod_is_system_admin(),false) or length(trim(coalesce(p_note,''))) not between 10 and 500 then raise exception 'System Admin and verified requalification reason required' using errcode='42501';end if;
 update private.buklod_mentoring_integrity_cases_v1 set requalified_at=clock_timestamp(),requalified_by=auth.uid(),requalification_note=trim(p_note)
 where id=p_case and state='confirmed' and requires_requalification and suspension_until<=clock_timestamp() and requalified_at is null and subject_id<>auth.uid();
 return found;
end; $fn$;
create function public.buklod_my_mentoring_integrity_v1()
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare actor uuid:=auth.uid();
begin
 if actor is null then raise exception 'Sign in required' using errcode='42501';end if;
 return jsonb_build_object('reward_suspended',private.buklod_mentoring_integrity_suspension_v1(actor,now()),'cases',coalesce((
 select jsonb_agg(jsonb_build_object('id',c.id,'session_id',c.session_id,'state',c.state,'finding',c.finding,'decision_note',c.decision_note,'decided_at',c.decided_at,'suspension_until',c.suspension_until,'requires_requalification',c.requires_requalification,'requalified_at',c.requalified_at,'appealed_at',c.appealed_at,'appeal_result',c.appeal_result,'appeal_review_note',c.appeal_review_note) order by c.opened_at desc)
 from (select * from private.buklod_mentoring_integrity_cases_v1 where subject_id=actor order by opened_at desc limit 50) c),'[]'::jsonb));
end; $fn$;
revoke all on function public.buklod_admin_open_mentoring_integrity_v1(uuid,uuid,text),public.buklod_admin_decide_mentoring_integrity_v1(uuid,text,text),public.buklod_appeal_mentoring_integrity_v1(uuid,text),public.buklod_admin_resolve_mentoring_integrity_appeal_v1(uuid,boolean,text),public.buklod_admin_requalify_mentoring_integrity_v1(uuid,text),public.buklod_my_mentoring_integrity_v1() from public,anon,authenticated,service_role;
grant execute on function public.buklod_admin_open_mentoring_integrity_v1(uuid,uuid,text),public.buklod_admin_decide_mentoring_integrity_v1(uuid,text,text),public.buklod_appeal_mentoring_integrity_v1(uuid,text),public.buklod_admin_resolve_mentoring_integrity_appeal_v1(uuid,boolean,text),public.buklod_admin_requalify_mentoring_integrity_v1(uuid,text),public.buklod_my_mentoring_integrity_v1() to authenticated;
create or replace function public.buklod_credit_verified_mentoring_reward_v1(p_source_key text)
returns jsonb language plpgsql security definer set search_path='' as $credit$
declare q private.buklod_timed_reward_outbox_v1;
 s private.buklod_mentor_timed_sessions_v1;
 cutover private.buklod_timed_reward_cutover_v1;
 period private.buklod_community_settlement_periods;
 rule private.buklod_community_qmp_rule_versions;
 integrity_reason text; pid uuid; bp_id uuid; qmp_id uuid; inserted_event uuid; expected_type text; expected_bp int; expected_qmp int;
begin
 select * into cutover from private.buklod_timed_reward_cutover_v1 where singleton=true for share;
 if not found or not cutover.enabled or cutover.activated_at is null then return jsonb_build_object('state','disabled'); end if;
 select * into q from private.buklod_timed_reward_outbox_v1 where source_key=p_source_key;
 if not found then return jsonb_build_object('state','unavailable'); end if;

 -- Lock session before outbox: finalization holds the same session before inserting receipts.
 select * into s from private.buklod_mentor_timed_sessions_v1 where id=q.session_id for share;
 if not found then return jsonb_build_object('state','unavailable'); end if;
 select * into q from private.buklod_timed_reward_outbox_v1 where source_key=p_source_key and session_id=s.id for update;
 if not found then return jsonb_build_object('state','unavailable'); end if;
 perform pg_advisory_xact_lock(hashtextextended('buklod:mentor-reward:'||q.mentor_id::text,0));
 integrity_reason:=private.buklod_mentoring_integrity_timed_reason_v1(s.id,q.mentee_id);
 if integrity_reason is not null then return jsonb_build_object('state','held','reason',integrity_reason);end if;
 if q.state='credited' then return jsonb_build_object('state','credited','bp_ledger_id',q.bp_ledger_id,'qmp_event_id',q.qmp_event_id); end if;
 if q.created_at+interval '48 hours'>now() then return jsonb_build_object('state','held','reason','REWARD_INTEGRITY_HOLD','eligible_at',q.created_at+interval '48 hours');end if;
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
 if period.id is null or period.status<>'OPEN' or q.created_at+interval '48 hours'<period.starts_at or q.created_at+interval '48 hours'>=period.ends_at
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

CREATE OR REPLACE FUNCTION private.buklod_credit_mentoring_extended_v1(p_key text, p_mentor uuid, p_kind text, p_source uuid, p_time timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
 if private.buklod_mentoring_integrity_suspension_v1(p_mentor,p_time) then return jsonb_build_object('state','held','reason','INTEGRITY_REWARD_SUSPENDED');end if;
 select * into old from private.buklod_mentoring_extended_receipts_v1 where source_key=p_key;
 if found then
  if old.mentor_id<>p_mentor or old.source_kind<>p_kind or old.source_id<>p_source then raise exception 'Mentoring source receipt conflict'; end if;
  return jsonb_build_object('state','credited','bp_ledger_id',old.bp_ledger_id,'qmp_event_id',old.qmp_event_id);
 end if;
 if p_time+interval '48 hours'>now() then return jsonb_build_object('state','held','reason','REWARD_INTEGRITY_HOLD','eligible_at',p_time+interval '48 hours'); end if;
 period:=private.buklod_community_qmp_ensure_period_v1();pid:=period.id;
 select * into period from private.buklod_community_settlement_periods where id=pid for share;
 if not found or period.status<>'OPEN' or p_time+interval '48 hours'<period.starts_at or p_time+interval '48 hours'>=period.ends_at then return jsonb_build_object('state','held','reason','SETTLEMENT_RECONCILIATION_REQUIRED'); end if;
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
end; $function$;

CREATE OR REPLACE FUNCTION public.buklod_credit_faithful_mentor_initial_v1(p_mentor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
 and private.buklod_mentoring_integrity_timed_reason_v1(s.id,null) is null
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
end; $function$;

CREATE OR REPLACE FUNCTION public.buklod_start_timed_mentoring_v1(p_scope_id uuid, p_kind text, p_lesson_id uuid, p_roster uuid[], p_venue text, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); roster uuid[]; u uuid; s private.buklod_mentor_timed_sessions_v1;
 version text; stage integer; track uuid; lesson_no integer; ts timestamptz; next_start timestamptz;
begin
 if not exists(select 1 from private.buklod_mentoring_entry_cutover_v1 where singleton and enabled) then
  raise exception 'New mentoring sessions are not yet enabled' using errcode='55000';
 end if;
 if actor is null or p_request_id is null or p_lesson_id is null or p_kind is null or p_kind not in ('canonical','release') then
  raise exception 'Invalid request' using errcode='22023';
 end if;
 if not exists(select 1 from public.buklod_scopes sc where sc.id=p_scope_id and sc.scope_type='CLUSTER' and sc.status='ACTIVE')
 or not public.buklod_user_is_active_scope_member(p_scope_id,actor)
 or not coalesce(public.has_capability(actor,'mentor'),false)
 or not exists(select 1 from public.buklod_scope_role_assignments ra where ra.scope_id=p_scope_id and ra.user_id=actor and ra.status='ACTIVE' and ra.role_key in ('ADMIN','CLUSTER_ADMIN'))
 or public.buklod_is_system_admin()
 or exists(select 1 from public.buklod_foundation_protected_principals pp where pp.user_id=actor and pp.protected)
 then raise exception 'Authorized active Cluster mentor required' using errcode='42501'; end if;
 if not exists(select 1 from private.buklod_mentoring_commitment_v1 c where c.user_id=actor and c.scope_id=p_scope_id and c.agreement_version='20261202.v1')
 then raise exception 'Accept commitment first' using errcode='42501'; end if;
 if coalesce(cardinality(p_roster),0)=0 or actor=any(p_roster) or array_position(p_roster,null) is not null or length(trim(coalesce(p_venue,''))) not between 4 and 200
 then raise exception 'Valid roster and venue required' using errcode='22023'; end if;
 select array_agg(distinct x order by x) into roster from unnest(p_roster) x;
 if cardinality(roster)<>cardinality(p_roster) then raise exception 'Duplicate roster entry'; end if;
 perform private.buklod_timed_lock_users_v1(array_append(roster,actor));
 select * into s from private.buklod_mentor_timed_sessions_v1 where mentor_id=actor and request_id=p_request_id;
 if found then
  if s.scope_id<>p_scope_id or s.lesson_kind<>p_kind or s.lesson_id<>p_lesson_id or s.venue<>trim(p_venue)
  or roster is distinct from (select array_agg(a.user_id order by a.user_id) from private.buklod_mentor_timed_attendees_v1 a where a.session_id=s.id)
  then raise exception 'Request ID reused with different details'; end if;
  return jsonb_build_object('session_id',s.id,'join_code',s.join_code,'started_at',s.started_at,'state',s.state);
 end if;
 if exists(select 1 from private.buklod_mentoring_integrity_cases_v1 c where c.subject_id=actor and c.state='confirmed' and (c.finding='systematic_fraud' or (c.requires_requalification and c.requalified_at is null))) then raise exception 'Mentoring privileges require requalification or integrity appeal' using errcode='42501';end if;
 if exists(select 1 from private.buklod_mentor_timed_sessions_v1 q where q.state='active' and
 (q.mentor_id=any(array_append(roster,actor)) or exists(select 1 from private.buklod_mentor_timed_attendees_v1 a where a.session_id=q.id and a.user_id=any(array_append(roster,actor)))))
 then raise exception 'Overlapping active mentoring session'; end if;
 if p_kind='canonical' then
  select private.buklod_timed_lesson_version_v1('canonical',l.id),t.stage_code::integer,l.track_id,l.lesson_number into version,stage,track,lesson_no
  from public.learning_lessons l join public.learning_tracks t on t.id=l.track_id where l.id=p_lesson_id and t.status='published' and l.content_ready=true and t.stage_code::text in ('101','102','103','104','105');
  if version is null or not exists(select 1 from public.member_lesson_attempts a where a.user_id=actor and a.lesson_id=p_lesson_id and a.review_status='approved' and a.is_active_attempt=true and a.reset_at is null)
  then raise exception 'Mentor must have passed the exact official lesson'; end if;
 else
  select private.buklod_timed_lesson_version_v1('release',r.id),r.stage_code into version,stage from public.mentoring_lesson_releases r where r.id=p_lesson_id and r.status='published' and r.stage_code in (106,107) and r.release_date<=(now() at time zone 'Asia/Manila')::date;
  if version is null or not exists(select 1 from public.mentoring_release_submissions a where a.user_id=actor and a.release_id=p_lesson_id and a.status='approved')
  then raise exception 'Mentor must have passed the exact official release'; end if;
 end if;
 ts:=clock_timestamp();
 foreach u in array roster loop
  if not public.buklod_user_is_active_scope_member(p_scope_id,u)
  or not exists(select 1 from public.profiles p where p.id=u and p.is_active=true)
  or not exists(select 1 from public.mentor_assignments ma where ma.mentor_id=actor and ma.disciple_id=u and ma.is_active)
  or not exists(select 1 from private.buklod_mentoring_commitment_v1 c where c.user_id=u and c.scope_id=p_scope_id and c.agreement_version='20261202.v1')
  or not coalesce((public.buklod_formation_evaluate_stage_access(u,stage)->>'access_allowed')::boolean,false)
  then raise exception 'One or more learners are not eligible assigned Cluster members' using errcode='42501'; end if;
  if p_kind='canonical' then
   if exists(select 1 from public.member_lesson_attempts a where a.user_id=u and a.lesson_id=p_lesson_id and a.review_status='approved' and a.is_active_attempt=true and a.reset_at is null)
   or exists(select 1 from public.learning_lessons l where l.track_id=track and l.is_required=true and l.lesson_number<lesson_no and not exists(select 1 from public.member_lesson_attempts a where a.lesson_id=l.id and a.user_id=u and a.review_status='approved' and a.is_active_attempt=true and a.reset_at is null))
   then raise exception 'Learner has passed this lesson or must finish prerequisites'; end if;
  else
   if not exists(select 1 from public.mentoring_release_recipients rr where rr.user_id=u and rr.release_id=p_lesson_id)
   or exists(select 1 from public.mentoring_release_submissions a where a.user_id=u and a.release_id=p_lesson_id and a.status='approved')
   then raise exception 'Learner not eligible for this release'; end if;
  end if;
  next_start:=private.buklod_timed_next_start_v1(u);
  if next_start is not null and ts<next_start then raise exception 'A learner must complete the required lesson interval' using detail=next_start::text; end if;
 end loop;
 insert into private.buklod_mentor_timed_sessions_v1(mentor_id,scope_id,lesson_kind,lesson_id,lesson_version,request_id,venue,started_at)
 values(actor,p_scope_id,p_kind,p_lesson_id,version,p_request_id,trim(p_venue),ts) returning * into s;
 insert into private.buklod_mentor_timed_attendees_v1(session_id,user_id) select s.id,x from unnest(roster) x;
 return jsonb_build_object('session_id',s.id,'join_code',s.join_code,'started_at',s.started_at,'state',s.state);
end; $function$;

CREATE OR REPLACE FUNCTION public.buklod_dispatch_mentoring_rewards_v1(p_limit integer DEFAULT 25)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r record; result jsonb; outcome text; why text; attempt_no integer; n int:=0; credited int:=0; review_count int:=0; l int:=greatest(1,least(coalesce(p_limit,25),25));
begin
 if not exists(select 1 from private.buklod_mentoring_dispatch_cutover_v1 where singleton and enabled)
 or not exists(select 1 from private.buklod_mentoring_assessment_cutover_v1 where singleton and enabled)
 or not exists(select 1 from private.buklod_mentoring_worker_cutover_v1 where singleton and enabled)
 or not exists(select 1 from private.buklod_mentor_accountability_cutover_v1 where singleton and enabled)
 or not exists(select 1 from private.buklod_timed_reward_cutover_v1 where singleton and enabled)
 or not exists(select 1 from private.buklod_mentoring_share_cutover_v1 where singleton and enabled)
 or not exists(select 1 from private.buklod_mentoring_extended_reward_cutover_v1 where singleton and enabled)
 then return jsonb_build_object('status','disabled'); end if;
 if not pg_try_advisory_xact_lock(hashtextextended('buklod:mentoring-reward-dispatch:v1',0)) then return jsonb_build_object('status','busy'); end if;
 for r in
 with candidates as (
  select q.source_key k,'session'::text lane,q.created_at event_at,q.mentor_id, null::text activity,null::uuid mentee_id,null::text item
  from private.buklod_timed_reward_outbox_v1 q where q.state='pending_integration'
  union all
  select 'mentor_activity_share:'||a.activity||':'||a.mentee_id::text||':'||a.canonical_item,'share',a.observed_at,a.mentor_id,a.activity,a.mentee_id,a.canonical_item
  from private.buklod_mentoring_activity_attribution_v1 a where a.attribution_state='attributed'
  and not exists(select 1 from private.buklod_mentoring_extended_receipts_v1 e where e.source_key='mentor_activity_share:'||a.activity||':'||a.mentee_id::text||':'||a.canonical_item)
  union all
  select 'faithful_mentor:'||q.mentor_id::text||':initial','achievement',min(q.credited_at),q.mentor_id,null,null,null
  from private.buklod_timed_reward_outbox_v1 q where q.mentee_id is null and q.state='credited'
  and not exists(select 1 from private.buklod_mentoring_faithful_initial_v1 f where f.mentor_id=q.mentor_id)
  group by q.mentor_id having count(distinct q.session_id)>=3
 ), due as (
  select c.*,coalesce(a.attempts,0) attempts,row_number() over(partition by c.lane order by coalesce(a.next_attempt_at,c.event_at),c.k) rn
  from candidates c left join private.buklod_mentoring_dispatch_attempts_v1 a on a.source_key=c.k
  where (a.state is null or a.state='pending') and (a.next_attempt_at is null or a.next_attempt_at<=now())
  and (c.lane='achievement' or c.event_at+interval '48 hours'<=now())
 )
 select * from due where rn<=l order by case lane when 'session' then 0 when 'share' then 1 else 2 end,rn
 loop
  n:=n+1;attempt_no:=r.attempts+1;result:=null;outcome:='pending';why:='RETRY';
  begin
   case r.lane
    when 'session' then result:=public.buklod_credit_verified_mentoring_reward_v1(r.k);
    when 'share' then result:=public.buklod_credit_mentoring_activity_share_v1(r.activity,r.mentee_id,r.item);
    when 'achievement' then result:=public.buklod_credit_faithful_mentor_initial_v1(r.mentor_id);
   end case;
   if result->>'state' in ('credited','already_credited') then outcome:='credited';why:='CREDITED';credited:=credited+1;
   elsif result->>'reason'='INTEGRITY_CASE_REVIEW' then why:='INTEGRITY_CASE_REVIEW';attempt_no:=r.attempts;
   elsif result->>'reason' in ('INTEGRITY_REWARD_DISQUALIFIED','INTEGRITY_REWARD_SUSPENDED') then outcome:='review';why:=result->>'reason';
   elsif result->>'reason'='REWARD_INTEGRITY_HOLD' then why:='REWARD_INTEGRITY_HOLD';attempt_no:=r.attempts;
   elsif result->>'reason' in ('SETTLEMENT_RECONCILIATION_REQUIRED','SOURCE_INVALIDATED_OR_REPLACED','INVALID_SOURCE_OR_PRINCIPAL','SESSION_OR_EVIDENCE_INVALID','LEARNER_NOT_VERIFIED','NO_VERIFIED_LEARNER','ATTRIBUTION_NOT_ELIGIBLE') then outcome:='review';why:=result->>'reason';
   elsif result->>'reason' in ('ACCOUNTABILITY_NOT_VERIFIED','SOURCE_RECONCILIATION_REQUIRED','QMP_RECORDING_DISABLED','THREE_VERIFIED_SESSIONS_REQUIRED','MENTOR_INELIGIBLE','PROTECTED_OR_INACTIVE_PRINCIPAL') then why:=result->>'reason';
   end if;
  exception when others then
   -- Per-item subtransaction rolls back any partial ledger write. No sensitive error text.
   why:='CONSUMER_ERROR';outcome:='pending';
  end;
  if outcome='pending' and why not in ('REWARD_INTEGRITY_HOLD','INTEGRITY_CASE_REVIEW') and attempt_no>=24 then outcome:='review';end if;
  if outcome='review' then review_count:=review_count+1;end if;
  insert into private.buklod_mentoring_dispatch_attempts_v1(source_key,lane,attempts,next_attempt_at,last_attempt_at,state,reason)
  values(r.k,r.lane,attempt_no,case when why='INTEGRITY_CASE_REVIEW' then clock_timestamp()+interval '6 hours' when why='REWARD_INTEGRITY_HOLD' then greatest(clock_timestamp()+interval '5 minutes',(result->>'eligible_at')::timestamptz) else clock_timestamp()+make_interval(secs=>least(21600,300*attempt_no)) end,clock_timestamp(),outcome,why)
  on conflict(source_key) do update set attempts=excluded.attempts,next_attempt_at=excluded.next_attempt_at,last_attempt_at=excluded.last_attempt_at,state=excluded.state,reason=excluded.reason;
 end loop;
 return jsonb_build_object('status','processed','attempted',n,'credited',credited,'needs_review',review_count);
end; $function$;
commit;
