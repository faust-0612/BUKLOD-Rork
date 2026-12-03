-- DEV candidate. No callable API, activation, automatic debit, or backfill.
-- Open-period timed awards only, after a human-confirmed and upheld case.
-- Pending, already-spent, extended, and closed-period awards require separate resolution.
begin;
create table private.buklod_mentoring_reward_reversals_v1 (
  source_key text primary key references private.buklod_mentoring_reward_review_v1(source_key),
  case_id uuid not null references private.buklod_mentoring_integrity_cases_v1(id),
  actor_id uuid not null references auth.users(id),
  original_bp_ledger_id uuid not null unique references public.buklod_points_ledger(id),
  debit_bp_ledger_id uuid not null unique references public.buklod_points_ledger(id),
  qmp_event_id uuid not null unique references private.buklod_community_qmp_events(id),
  settlement_period_id uuid not null references private.buklod_community_settlement_periods(id),
  reversed_bp integer not null check(reversed_bp>0),
  reversed_qmp integer not null check(reversed_qmp>0),
  created_at timestamptz not null default clock_timestamp()
);
alter table private.buklod_mentoring_reward_reversals_v1 enable row level security;
revoke all on private.buklod_mentoring_reward_reversals_v1 from public,anon,authenticated,service_role;

create function private.buklod_apply_claimed_timed_mentoring_reversal_v1(p_source_key text,p_case_id uuid)
returns text language plpgsql volatile set search_path='' as $reverse$
declare
 actor uuid:=auth.uid();
 receipt private.buklod_timed_reward_outbox_v1;
 case_row private.buklod_mentoring_integrity_cases_v1;
 previous private.buklod_mentoring_reward_reversals_v1;
 evidence record;
 p_status text;
 bp_status text;
 before_available bigint;
 after_available bigint;
 debit_id uuid;
begin
 if actor is null or not coalesce(public.buklod_is_system_admin(),false) then
  raise exception 'System Admin required' using errcode='42501';
 end if;
 select * into receipt from private.buklod_timed_reward_outbox_v1 o
  where o.source_key=p_source_key and o.state='credited';
 if not found then return 'NOT_A_CREDITED_TIMED_AWARD';end if;
 perform pg_advisory_xact_lock(hashtextextended('buklod:mentor-reward:'||receipt.mentor_id::text,0));
 select * into case_row from private.buklod_mentoring_integrity_cases_v1 c where c.id=p_case_id for update;
 if not found or actor in (case_row.subject_id,case_row.mentor_id)
  or case_row.session_id is distinct from receipt.session_id or case_row.mentor_id is distinct from receipt.mentor_id
  or (case_row.subject_id is distinct from receipt.mentor_id and case_row.subject_id is distinct from receipt.mentee_id)
 then return 'CASE_NOT_LINKED';end if;
 select * into previous from private.buklod_mentoring_reward_reversals_v1 a where a.source_key=p_source_key;
 if found then
  if previous.case_id=p_case_id then return 'ALREADY_REVERSED';end if;
  return 'SOURCE_ALREADY_RESOLVED';
 end if;
 if case_row.state is distinct from 'confirmed' or case_row.finding not in ('cheating','collusion','systematic_fraud')
  or case_row.appeal_result is distinct from 'upheld' or case_row.appeal_reviewed_at is null
  or private.buklod_mentoring_integrity_timed_reason_v1(receipt.session_id,receipt.mentee_id) is distinct from 'INTEGRITY_REWARD_DISQUALIFIED'
 then return 'CASE_NOT_FINAL_FOR_REVERSAL';end if;
 select * into strict evidence from private.buklod_mentoring_reward_reversal_evidence_v1(p_source_key);
 if evidence.evidence_state<>'OPEN_PERIOD_RECEIPT_VERIFIED' then return evidence.evidence_state;end if;
 select p.status into p_status from private.buklod_community_settlement_periods p where p.id=evidence.period_id for update;
 if p_status is distinct from 'OPEN' then return 'CLOSED_PERIOD_REVIEW';end if;
 select l.claim_state into bp_status from public.buklod_points_ledger l where l.id=evidence.bp_ledger_id for update;
 if bp_status is distinct from 'claimed' then return 'UNCLAIMED_BP_REVIEW';end if;
 perform 1 from private.buklod_community_qmp_events q where q.id=evidence.qmp_event_id for update;
 perform 1 from private.buklod_community_qmp_accounts a where a.user_id=evidence.recipient_id and a.settlement_period_id=evidence.period_id for update;
 select b.available_points into before_available from public.buklod_user_points_balances b where b.user_id=evidence.recipient_id for update;
 if before_available is null or before_available<evidence.bp then return 'SPENT_BP_REVIEW';end if;
 select * into strict evidence from private.buklod_mentoring_reward_reversal_evidence_v1(p_source_key);
 if evidence.evidence_state<>'OPEN_PERIOD_RECEIPT_VERIFIED' then return evidence.evidence_state;end if;
 insert into public.buklod_points_ledger (user_id,direction,points,activity_type,source_key,source_id,description,awarded_by)
 values(evidence.recipient_id,'debit',evidence.bp,'mentoring_reward_reversal','mentor_reversal:'||evidence.bp_ledger_id::text,
  evidence.source_id,'Audited Mentoring award reversal',actor) returning id into debit_id;
 select b.available_points into after_available from public.buklod_user_points_balances b where b.user_id=evidence.recipient_id;
 if after_available is distinct from before_available-evidence.bp then
  raise exception 'Canonical BP debit not applied exactly';
 end if;
 update private.buklod_community_qmp_events q set state='REVERSED',qualification_state='DISQUALIFIED'
  where q.id=evidence.qmp_event_id and q.state='QUALIFIED' and q.qualification_state='QUALIFIED';
 if not found then raise exception 'QMP award changed during reversal';end if;
 update private.buklod_community_qmp_accounts a set qualified_qmp=a.qualified_qmp-evidence.qmp,
  reversed_qmp=a.reversed_qmp+evidence.qmp,updated_at=clock_timestamp()
  where a.user_id=evidence.recipient_id and a.settlement_period_id=evidence.period_id and a.qualified_qmp>=evidence.qmp;
 if not found then raise exception 'QMP account was not adjusted exactly';end if;
 insert into private.buklod_mentoring_reward_reversals_v1
  (source_key,case_id,actor_id,original_bp_ledger_id,debit_bp_ledger_id,qmp_event_id,settlement_period_id,reversed_bp,reversed_qmp)
 values(p_source_key,p_case_id,actor,evidence.bp_ledger_id,debit_id,evidence.qmp_event_id,evidence.period_id,evidence.bp,evidence.qmp);
 return 'REVERSED';
end; $reverse$;
revoke all on function private.buklod_apply_claimed_timed_mentoring_reversal_v1(text,uuid) from public,anon,authenticated,service_role;
commit;
