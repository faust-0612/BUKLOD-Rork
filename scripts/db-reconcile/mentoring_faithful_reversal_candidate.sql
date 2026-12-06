-- REVIEW ONLY: dependent achievement reversal using the existing exact BP/QMP
-- evidence, audit and finance hold contract. No cutover or backfill.
begin;
create function private.buklod_mentoring_faithful_case_link_v1(p_source text,p_case uuid)
returns boolean language sql stable set search_path='' as $link$
 select exists(
  select 1 from private.buklod_mentoring_extended_receipts_v1 e
  join private.buklod_mentoring_faithful_initial_v1 f on f.source_key=e.source_key and f.mentor_id=e.mentor_id
  join private.buklod_mentoring_integrity_cases_v1 c on c.id=p_case and c.mentor_id=f.mentor_id and c.session_id=any(f.qualifying_sessions)
  where e.source_key=p_source and e.source_kind='faithful_mentor'
   and e.source_id=f.qualifying_sessions[3]
   and c.state='confirmed' and c.finding in ('cheating','collusion','systematic_fraud')
   and c.appeal_result='upheld' and c.appeal_reviewed_at is not null
   and (c.subject_id=c.mentor_id or (
    exists(select 1 from private.buklod_timed_verified_mentee_v1 v where v.session_id=c.session_id and v.user_id=c.subject_id)
    and not exists(select 1 from private.buklod_timed_verified_mentee_v1 v where v.session_id=c.session_id
      and not exists(select 1 from private.buklod_mentoring_integrity_cases_v1 d where d.session_id=c.session_id
       and d.mentor_id=c.mentor_id and d.subject_id=v.user_id and d.state='confirmed'
       and d.finding in ('cheating','collusion','systematic_fraud') and d.appeal_result='upheld' and d.appeal_reviewed_at is not null))))
   and private.buklod_mentoring_integrity_timed_reason_v1(c.session_id,null)='INTEGRITY_REWARD_DISQUALIFIED'
 );
$link$;
revoke all on function private.buklod_mentoring_faithful_case_link_v1(text,uuid) from public,anon,authenticated,service_role;
create function private.buklod_apply_faithful_mentoring_reversal_v1(p_source_key text,p_case_id uuid)
returns text language plpgsql volatile set search_path='' as $reverse$
declare
 actor uuid:=auth.uid();
 receipt private.buklod_mentoring_extended_receipts_v1;
 case_row private.buklod_mentoring_integrity_cases_v1;
 previous private.buklod_mentoring_reward_reversals_v1;
 evidence record;
 p_status text;
 bp_status text;
 before_available bigint;
 after_available bigint;
 debit_id uuid;
 disposition text;
begin
 if actor is null or not coalesce(public.buklod_is_system_admin(),false) then
  raise exception 'System Admin required' using errcode='42501';
 end if;
 select * into receipt from private.buklod_mentoring_extended_receipts_v1 e where e.source_key=p_source_key and e.source_kind='faithful_mentor';
 if not found then return 'NOT_A_CREDITED_FAITHFUL_AWARD';end if;
 perform pg_advisory_xact_lock(hashtextextended('buklod:mentor-reward:'||receipt.mentor_id::text,0));
 select * into case_row from private.buklod_mentoring_integrity_cases_v1 c where c.id=p_case_id for update;
 if not found or actor in (case_row.subject_id,case_row.mentor_id) or case_row.mentor_id is distinct from receipt.mentor_id
  or not exists(select 1 from private.buklod_mentoring_faithful_initial_v1 f where f.source_key=receipt.source_key and f.mentor_id=receipt.mentor_id and case_row.session_id=any(f.qualifying_sessions))
 then return 'CASE_NOT_LINKED';end if;
 select * into previous from private.buklod_mentoring_reward_reversals_v1 a where a.source_key=p_source_key;
 if found then
  if previous.case_id=p_case_id then return 'ALREADY_REVERSED';end if;
  return 'SOURCE_ALREADY_RESOLVED';
 end if;
 if not private.buklod_mentoring_faithful_case_link_v1(p_source_key,p_case_id) then return 'CASE_NOT_FINAL_FOR_REVERSAL';end if;
 if exists(select 1 from private.buklod_mentoring_reversal_finance_holds_v1 h where h.source_key=p_source_key) then
  return 'FINANCE_REVIEW_PENDING';
 end if;
 select * into strict evidence from private.buklod_mentoring_reward_reversal_evidence_v1(p_source_key);
 if evidence.evidence_state='CLOSED_PERIOD_REVIEW' then
  return private.buklod_stage_mentoring_reversal_finance_hold_v1(p_source_key,p_case_id,actor,evidence.bp_ledger_id,evidence.qmp_event_id,evidence.period_id,'CLOSED_PERIOD_REVIEW');
 end if;
 if evidence.evidence_state<>'OPEN_PERIOD_RECEIPT_VERIFIED' then return evidence.evidence_state;end if;
 select p.status into p_status from private.buklod_community_settlement_periods p where p.id=evidence.period_id for update;
 if p_status is distinct from 'OPEN' then
  return private.buklod_stage_mentoring_reversal_finance_hold_v1(p_source_key,p_case_id,actor,evidence.bp_ledger_id,evidence.qmp_event_id,evidence.period_id,'CLOSED_PERIOD_REVIEW');
 end if;
 select l.claim_state into bp_status from public.buklod_points_ledger l where l.id=evidence.bp_ledger_id for update;
 if bp_status is null or bp_status not in ('pending','claimed') then return 'BP_CLAIM_STATE_REVIEW';end if;
 perform 1 from private.buklod_community_qmp_events q where q.id=evidence.qmp_event_id for update;
 perform 1 from private.buklod_community_qmp_accounts a where a.user_id=evidence.recipient_id and a.settlement_period_id=evidence.period_id for update;
 select * into strict evidence from private.buklod_mentoring_reward_reversal_evidence_v1(p_source_key);
 if evidence.evidence_state<>'OPEN_PERIOD_RECEIPT_VERIFIED' then return evidence.evidence_state;end if;
 if bp_status='pending' then
  update public.buklod_points_ledger l set claim_state='voided'
   where l.id=evidence.bp_ledger_id and l.user_id=evidence.recipient_id and l.direction='credit' and l.claim_state='pending';
  if not found then raise exception 'Pending BP receipt changed during reversal';end if;
  disposition:='PENDING_VOIDED';
 else
  select b.available_points into before_available from public.buklod_user_points_balances b where b.user_id=evidence.recipient_id for update;
  if before_available is null or before_available<evidence.bp then
   return private.buklod_stage_mentoring_reversal_finance_hold_v1(p_source_key,p_case_id,actor,evidence.bp_ledger_id,evidence.qmp_event_id,evidence.period_id,'SPENT_BP_REVIEW');
  end if;
  insert into public.buklod_points_ledger (user_id,direction,points,activity_type,source_key,source_id,description,awarded_by)
  values(evidence.recipient_id,'debit',evidence.bp,'mentoring_reward_reversal','mentor_reversal:'||evidence.bp_ledger_id::text,
   evidence.source_id,'Audited Mentoring award reversal',actor) returning id into debit_id;
  select b.available_points into after_available from public.buklod_user_points_balances b where b.user_id=evidence.recipient_id;
  if after_available is distinct from before_available-evidence.bp then raise exception 'Canonical BP debit not applied exactly';end if;
  disposition:='CLAIMED_DEBIT';
 end if;
 update private.buklod_community_qmp_events q set state='REVERSED',qualification_state='DISQUALIFIED'
  where q.id=evidence.qmp_event_id and q.state='QUALIFIED' and q.qualification_state='QUALIFIED';
 if not found then raise exception 'QMP award changed during reversal';end if;
 update private.buklod_community_qmp_accounts a set qualified_qmp=a.qualified_qmp-evidence.qmp,
  reversed_qmp=a.reversed_qmp+evidence.qmp,updated_at=clock_timestamp()
  where a.user_id=evidence.recipient_id and a.settlement_period_id=evidence.period_id and a.qualified_qmp>=evidence.qmp;
 if not found then raise exception 'QMP account was not adjusted exactly';end if;
 insert into private.buklod_mentoring_reward_reversals_v1
  (source_key,case_id,actor_id,original_bp_ledger_id,debit_bp_ledger_id,bp_disposition,qmp_event_id,settlement_period_id,reversed_bp,reversed_qmp)
 values(p_source_key,p_case_id,actor,evidence.bp_ledger_id,debit_id,disposition,evidence.qmp_event_id,evidence.period_id,evidence.bp,evidence.qmp);
 return 'REVERSED';
end; $reverse$;
revoke all on function private.buklod_apply_faithful_mentoring_reversal_v1(text,uuid) from public,anon,authenticated,service_role;

create or replace function public.buklod_admin_mentoring_case_awards_v1(p_case uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $read$
declare actor uuid:=auth.uid(); c private.buklod_mentoring_integrity_cases_v1; awards jsonb;
begin
 if actor is null or not coalesce(public.buklod_is_system_admin(),false) then
  raise exception 'System Admin required' using errcode='42501';
 end if;
 select * into c from private.buklod_mentoring_integrity_cases_v1 where id=p_case;
 if c.id is null or actor in (c.subject_id,c.mentor_id) or c.state<>'confirmed' or c.appeal_result is distinct from 'upheld' then
  return jsonb_build_object('operator_enabled',false,'awards','[]'::jsonb);
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('award_id',a.bp_ledger_id,'bp',a.bp,'qmp',a.qmp,'status',
  case when x.source_key is not null then 'REVERSED' when h.source_key is not null then 'FINANCE_REVIEW_PENDING' else 'QUEUED' end)
  order by a.created_at,a.bp_ledger_id),'[]'::jsonb) into awards
 from (select a.source_key,a.bp_ledger_id,a.bp,a.qmp,a.created_at from private.buklod_timed_reward_outbox_v1 a
  where a.session_id=c.session_id and a.mentor_id=c.mentor_id and a.state='credited' and a.bp_ledger_id is not null
   and (c.subject_id=a.mentor_id or c.subject_id=a.mentee_id)
   and private.buklod_mentoring_integrity_timed_reason_v1(a.session_id,a.mentee_id)='INTEGRITY_REWARD_DISQUALIFIED'
  union all select e.source_key,e.bp_ledger_id,e.bp,e.qmp,e.credited_at from private.buklod_mentoring_extended_receipts_v1 e
   where e.mentor_id=c.mentor_id and e.source_kind='faithful_mentor' and private.buklod_mentoring_faithful_case_link_v1(e.source_key,c.id)) a
 join private.buklod_mentoring_reward_review_v1 r on r.source_key=a.source_key
 left join private.buklod_mentoring_reward_reversals_v1 x on x.source_key=a.source_key
 left join private.buklod_mentoring_reversal_finance_holds_v1 h on h.source_key=a.source_key
;
 return jsonb_build_object('operator_enabled',exists(select 1 from private.buklod_mentoring_finance_operator_cutover_v1 where singleton and enabled),'awards',awards);
end; $read$;

create or replace function public.buklod_admin_apply_mentoring_case_award_v1(p_case uuid,p_award uuid,p_confirmed boolean)
returns text language plpgsql volatile security definer set search_path='' as $apply$
declare actor uuid:=auth.uid(); active boolean; canonical_source text;
begin
 if actor is null or not coalesce(public.buklod_is_system_admin(),false) then
  raise exception 'System Admin required' using errcode='42501';
 end if;
 if p_confirmed is distinct from true then return 'CONFIRMATION_REQUIRED';end if;
 select enabled into active from private.buklod_mentoring_finance_operator_cutover_v1 where singleton for share;
 if active is distinct from true then return 'DISABLED';end if;
 select a.source_key into canonical_source from private.buklod_timed_reward_outbox_v1 a
 join private.buklod_mentoring_integrity_cases_v1 c on c.id=p_case and c.session_id=a.session_id and c.mentor_id=a.mentor_id
 join private.buklod_mentoring_reward_review_v1 r on r.source_key=a.source_key
 where a.bp_ledger_id=p_award and a.state='credited'
  and (c.subject_id=a.mentor_id or c.subject_id=a.mentee_id)
  and actor not in (c.subject_id,c.mentor_id);
 if not found then
  select e.source_key into canonical_source from private.buklod_mentoring_extended_receipts_v1 e
  join private.buklod_mentoring_faithful_initial_v1 f on f.source_key=e.source_key and f.mentor_id=e.mentor_id
  join private.buklod_mentoring_integrity_cases_v1 c on c.id=p_case and c.mentor_id=e.mentor_id and c.session_id=any(f.qualifying_sessions)
  join private.buklod_mentoring_reward_review_v1 r on r.source_key=e.source_key
  where e.bp_ledger_id=p_award and e.source_kind='faithful_mentor' and actor not in (c.subject_id,c.mentor_id);
  if not found then return 'CASE_NOT_LINKED';end if;
  return private.buklod_apply_faithful_mentoring_reversal_v1(canonical_source,p_case);
 end if;
 -- The private transaction locks the original award and rechecks case, appeal,
 -- BP claim state, open period and exact matching QMP before any adjustment.
 return private.buklod_apply_timed_mentoring_reversal_v1(canonical_source,p_case);
end; $apply$;
revoke all on function public.buklod_admin_mentoring_case_awards_v1(uuid),public.buklod_admin_apply_mentoring_case_award_v1(uuid,uuid,boolean)
 from public,anon,authenticated,service_role;
grant execute on function public.buklod_admin_mentoring_case_awards_v1(uuid),public.buklod_admin_apply_mentoring_case_award_v1(uuid,uuid,boolean)
 to authenticated;
commit;
