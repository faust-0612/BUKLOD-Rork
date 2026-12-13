-- Approved 48-hour pre-credit integrity hold for new timed and extended mentoring rewards.
-- Existing claim, learner reward, rate, and closed-period behavior is unchanged.
-- QMP is recognized in the period containing maturity, not a closed pre-hold period.
-- Apply only after isolated verification and exact production baseline/ACL reconciliation.
begin;
CREATE OR REPLACE FUNCTION public.buklod_credit_verified_mentoring_reward_v1(p_source_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare q private.buklod_timed_reward_outbox_v1;
 s private.buklod_mentor_timed_sessions_v1;
 cutover private.buklod_timed_reward_cutover_v1;
 period private.buklod_community_settlement_periods;
 rule private.buklod_community_qmp_rule_versions;
 bp_id uuid; qmp_id uuid; inserted_event uuid; expected_type text; expected_bp int; expected_qmp int;
begin
 select * into cutover from private.buklod_timed_reward_cutover_v1 where singleton=true for share;
 if not found or not cutover.enabled or cutover.activated_at is null then return jsonb_build_object('state','disabled'); end if;
 select * into q from private.buklod_timed_reward_outbox_v1 where source_key=p_source_key for update;
 if not found then return jsonb_build_object('state','unavailable'); end if;
 if q.state='credited' then return jsonb_build_object('state','credited','bp_ledger_id',q.bp_ledger_id,'qmp_event_id',q.qmp_event_id); end if;
 select * into s from private.buklod_mentor_timed_sessions_v1 where id=q.session_id for share;
 if q.created_at+interval '48 hours'>now() then return jsonb_build_object('state','held','reason','REWARD_INTEGRITY_HOLD','eligible_at',q.created_at+interval '48 hours'); end if;
 if not found or s.state<>'ended_pending_evidence' or s.started_at<cutover.activated_at or q.mentor_id<>s.mentor_id
 or not exists(select 1 from private.buklod_timed_evidence_validation_v1 e where e.session_id=s.id and e.evidence_path=s.evidence_path)
 then return jsonb_build_object('state','held','reason','SESSION_OR_EVIDENCE_INVALID'); end if;
 -- Exclude inactive/protected principals and ensure current authorization.
 if not exists(select 1 from public.profiles p where p.id=s.mentor_id and p.is_active=true and p.user_deactivated_at is null and p.role::text<>'system_admin')
 or exists(select 1 from public.user_roles r where r.user_id=s.mentor_id and r.role='system_admin' and r.is_active)
 or exists(select 1 from public.buklod_foundation_protected_principals p where p.user_id=s.mentor_id and p.protected)
 or private.buklod_is_platform_official_v1(s.mentor_id)
 or not public.buklod_user_is_active_scope_member(s.scope_id,s.mentor_id)
 or not coalesce(public.has_capability(s.mentor_id,'mentor'),false)
 then return jsonb_build_object('state','held','reason','MENTOR_INELIGIBLE'); end if;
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
 period:=private.buklod_community_qmp_ensure_period_v1();
 select * into period from private.buklod_community_settlement_periods p where p.id=period.id for share;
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
end; $function$;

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
   elsif result->>'reason'='REWARD_INTEGRITY_HOLD' then why:='REWARD_INTEGRITY_HOLD';attempt_no:=r.attempts;
   elsif result->>'reason' in ('SETTLEMENT_RECONCILIATION_REQUIRED','SOURCE_INVALIDATED_OR_REPLACED','INVALID_SOURCE_OR_PRINCIPAL','SESSION_OR_EVIDENCE_INVALID','LEARNER_NOT_VERIFIED','NO_VERIFIED_LEARNER','ATTRIBUTION_NOT_ELIGIBLE') then outcome:='review';why:=result->>'reason';
   elsif result->>'reason' in ('ACCOUNTABILITY_NOT_VERIFIED','SOURCE_RECONCILIATION_REQUIRED','QMP_RECORDING_DISABLED','THREE_VERIFIED_SESSIONS_REQUIRED','MENTOR_INELIGIBLE','PROTECTED_OR_INACTIVE_PRINCIPAL') then why:=result->>'reason';
   end if;
  exception when others then
   -- Per-item subtransaction rolls back any partial ledger write. No sensitive error text.
   why:='CONSUMER_ERROR';outcome:='pending';
  end;
  if outcome='pending' and why<>'REWARD_INTEGRITY_HOLD' and attempt_no>=24 then outcome:='review';end if;
  if outcome='review' then review_count:=review_count+1;end if;
  insert into private.buklod_mentoring_dispatch_attempts_v1(source_key,lane,attempts,next_attempt_at,last_attempt_at,state,reason)
  values(r.k,r.lane,attempt_no,case when why='REWARD_INTEGRITY_HOLD' then greatest(clock_timestamp()+interval '5 minutes',(result->>'eligible_at')::timestamptz) else clock_timestamp()+make_interval(secs=>least(21600,300*attempt_no)) end,clock_timestamp(),outcome,why)
  on conflict(source_key) do update set attempts=excluded.attempts,next_attempt_at=excluded.next_attempt_at,last_attempt_at=excluded.last_attempt_at,state=excluded.state,reason=excluded.reason;
 end loop;
 return jsonb_build_object('status','processed','attempted',n,'credited',credited,'needs_review',review_count);
end; $function$;
revoke all on function public.buklod_credit_verified_mentoring_reward_v1(text),public.buklod_dispatch_mentoring_rewards_v1(integer) from public,anon,authenticated;
revoke all on function private.buklod_credit_mentoring_extended_v1(text,uuid,text,uuid,timestamp with time zone) from public,anon,authenticated,service_role;
commit;
