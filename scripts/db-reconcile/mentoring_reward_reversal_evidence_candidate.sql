-- DEV only: read-only source/ledger reconciliation for a future audited reversal.
-- Does not expose an RPC, apply a debit, alter QMP, or enable a cutover.
begin;
create function private.buklod_mentoring_reward_reversal_evidence_v1(p_source_key text)
returns table (
  evidence_state text, source_key text, recipient_id uuid, source_id uuid,
  bp int, qmp int, bp_ledger_id uuid, qmp_event_id uuid, period_id uuid
)
language sql stable set search_path='' as $evidence$
  with receipt as (
    select o.source_key,o.mentor_id,o.session_id as origin_id,o.bp,o.qmp,o.bp_ledger_id,o.qmp_event_id,
      case when o.mentee_id is null then 'VERIFIED_MENTOR_SESSION' else 'VERIFIED_MENTOR_MENTEE' end as event_type
    from private.buklod_timed_reward_outbox_v1 o
    where o.source_key=p_source_key and o.state='credited'
    union all
    select e.source_key,e.mentor_id,e.source_id,e.bp,e.qmp,e.bp_ledger_id,e.qmp_event_id,
      case when e.source_kind='faithful_mentor' then 'FAITHFUL_MENTOR' else 'MENTOR_ACTIVITY_SHARE_'||upper(e.source_kind) end
    from private.buklod_mentoring_extended_receipts_v1 e where e.source_key=p_source_key
  ), unique_receipt as (
    select r.* from receipt r where (select count(*) from receipt)=1
  )
  select case
    when review.source_key is null then 'NOT_QUEUED'
    when r.source_key is null then 'MISSING_OR_AMBIGUOUS_RECEIPT'
    when l.id is null or q.id is null or p.id is null or q.rule_version is distinct from p.rule_version then 'LEDGER_MISMATCH'
    when p.status is distinct from 'OPEN' or q.finalized_at is not null then 'CLOSED_PERIOD_REVIEW'
    when q.state is distinct from 'QUALIFIED' or q.qualification_state is distinct from 'QUALIFIED' then 'QMP_NOT_QUALIFIED'
    when a.qualified_qmp is null or a.qualified_qmp<r.qmp then 'ACCOUNT_MISMATCH'
    else 'OPEN_PERIOD_RECEIPT_VERIFIED'
  end,
  p_source_key,r.mentor_id,r.origin_id,r.bp,r.qmp,r.bp_ledger_id,r.qmp_event_id,p.id
  from (select 1) anchor
  left join private.buklod_mentoring_reward_review_v1 review on review.source_key=p_source_key
  left join unique_receipt r on true
  left join public.buklod_points_ledger l on l.id=r.bp_ledger_id and l.user_id=r.mentor_id
    and l.direction='credit' and l.source_key=r.source_key and l.source_id=r.origin_id
    and l.points=r.bp and l.activity_type=lower(r.event_type)
  left join private.buklod_community_qmp_events q on q.id=r.qmp_event_id and q.user_id=r.mentor_id
    and q.source_event_key=r.source_key and q.contribution_type=r.event_type and q.content_id is null
    and q.total_qmp=r.qmp and q.base_qmp=r.qmp and q.bonus_qmp=0
  left join private.buklod_community_settlement_periods p on p.id=q.settlement_period_id
  left join private.buklod_community_qmp_accounts a on a.settlement_period_id=p.id and a.user_id=r.mentor_id;
$evidence$;
revoke all on function private.buklod_mentoring_reward_reversal_evidence_v1(text) from public,anon,authenticated,service_role;
commit;
