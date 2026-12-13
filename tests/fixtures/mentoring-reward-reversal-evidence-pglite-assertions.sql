-- Synthetic ledger linkage checks; none of these changes reach production.
begin;
do $test$
declare k text; other_k text; ev record;
begin
  select r.source_key into strict k from private.buklod_mentoring_reward_review_v1 r where r.source_kind='daily_bible';
  select o.source_key into other_k from private.buklod_timed_reward_outbox_v1 o where o.state='credited' order by o.source_key limit 1;
  select * into strict ev from private.buklod_mentoring_reward_reversal_evidence_v1(k);
  if ev.evidence_state is distinct from 'CLOSED_PERIOD_REVIEW' or ev.bp<>2 or ev.qmp<>2 then
    raise exception 'CLOSED_REVERSAL_EVIDENCE_MISMATCH: %',ev;
  end if;
  if (select evidence_state from private.buklod_mentoring_reward_reversal_evidence_v1(other_k)) is distinct from 'NOT_QUEUED' then
    raise exception 'UNQUEUED_RECEIPT_MUST_STAY_OUT_OF_REVIEW';
  end if;
  update private.buklod_community_settlement_periods p set status='OPEN' where p.id=ev.period_id;
  if (select evidence_state from private.buklod_mentoring_reward_reversal_evidence_v1(k)) is distinct from 'OPEN_PERIOD_RECEIPT_VERIFIED' then
    raise exception 'OPEN_REVERSAL_EVIDENCE_MISMATCH';
  end if;
  update private.buklod_community_qmp_events q set source_event_key='fixture-mismatched-key' where q.id=ev.qmp_event_id;
  if (select evidence_state from private.buklod_mentoring_reward_reversal_evidence_v1(k)) is distinct from 'LEDGER_MISMATCH' then
    raise exception 'MISMATCHED_REWARD_RECEIPT_ACCEPTED';
  end if;
  insert into private.buklod_mentoring_reward_review_v1(source_key,source_kind,reason) values
    ('fixture-no-receipt','timed_session','INTEGRITY_CASE_SOURCE_REVIEW'),
    (other_k,'timed_session','INTEGRITY_CASE_SOURCE_REVIEW')
  on conflict do nothing;
  if (select evidence_state from private.buklod_mentoring_reward_reversal_evidence_v1('fixture-no-receipt')) is distinct from 'MISSING_OR_AMBIGUOUS_RECEIPT'
  or (select evidence_state from private.buklod_mentoring_reward_reversal_evidence_v1(other_k)) is distinct from 'OPEN_PERIOD_RECEIPT_VERIFIED' then
    raise exception 'TIMED_OR_MISSING_RECEIPT_WRONG';
  end if;
  if has_function_privilege('anon','private.buklod_mentoring_reward_reversal_evidence_v1(text)','execute')
  or has_function_privilege('authenticated','private.buklod_mentoring_reward_reversal_evidence_v1(text)','execute')
  or has_function_privilege('service_role','private.buklod_mentoring_reward_reversal_evidence_v1(text)','execute') then
    raise exception 'REVERSAL_EVIDENCE_ACL_BYPASS';
  end if;
end $test$;
rollback;
