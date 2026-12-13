-- Test-only model of production's points debit trigger; no live balances.
begin;
create table public.buklod_user_points_balances(
 user_id uuid primary key, lifetime_points bigint not null, available_points bigint not null, updated_at timestamptz
);
create function private.fixture_apply_bp_debit() returns trigger language plpgsql as $fn$
begin
 update public.buklod_user_points_balances b set available_points=greatest(0,b.available_points-new.points),updated_at=now()
 where b.user_id=new.user_id;
 return new;
end $fn$;
create trigger fixture_apply_bp_debit after insert on public.buklod_points_ledger for each row
 when (new.direction='debit') execute function private.fixture_apply_bp_debit();
do $test$
declare admin_id uuid:='00000000-0000-4000-8000-000000000004'; o private.buklod_timed_reward_outbox_v1; pending_row private.buklod_timed_reward_outbox_v1; p uuid; cid uuid; q_before bigint; r_before bigint; verdict text; debit_before bigint; pending_before bigint;
begin
 select * into strict o from private.buklod_timed_reward_outbox_v1 x where x.state='credited' and x.mentee_id is null order by x.source_key limit 1;
 select q.settlement_period_id into strict p from private.buklod_community_qmp_events q where q.id=o.qmp_event_id;
 insert into public.buklod_user_points_balances values(o.mentor_id,150,100,now());
 perform set_config('request.jwt.claim.sub',o.mentor_id::text,false);
 begin perform private.buklod_apply_timed_mentoring_reversal_v1(o.source_key,gen_random_uuid());
  raise exception 'NON_ADMIN_BYPASS' using errcode='XX000';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',admin_id::text,false);
 cid:=public.buklod_admin_open_mentoring_integrity_v1(o.session_id,o.mentor_id,'Synthetic documented evidence');
 if private.buklod_apply_timed_mentoring_reversal_v1(o.source_key,cid) is distinct from 'CASE_NOT_FINAL_FOR_REVERSAL'
 then raise exception 'PENDING_CASE_BYPASS';end if;
 update private.buklod_mentoring_integrity_cases_v1 set notice_sent_at=now()-interval '25 hours' where id=cid;
 perform public.buklod_admin_decide_mentoring_integrity_v1(cid,'cheating','Synthetic finding after notification');
 if private.buklod_apply_timed_mentoring_reversal_v1(o.source_key,cid) is distinct from 'CASE_NOT_FINAL_FOR_REVERSAL'
 then raise exception 'CASE_WITHOUT_UPHELD_APPEAL_BYPASS';end if;
 perform set_config('request.jwt.claim.sub',o.mentor_id::text,false);
 if not public.buklod_appeal_mentoring_integrity_v1(cid,'Synthetic appeal') then raise exception 'FIXTURE_APPEAL_REJECTED';end if;
 perform set_config('request.jwt.claim.sub',admin_id::text,false);
 if not public.buklod_admin_resolve_mentoring_integrity_appeal_v1(cid,false,'Synthetic upheld appeal decision') then raise exception 'FIXTURE_UPHOLD_REJECTED';end if;
 -- Roll back each independent hold scenario to reuse the same synthetic award.
 begin
  verdict:=private.buklod_apply_timed_mentoring_reversal_v1(o.source_key,cid);
  if verdict is distinct from 'CLOSED_PERIOD_REVIEW'
  or not exists(select 1 from private.buklod_mentoring_reversal_finance_holds_v1 h where h.source_key=o.source_key and h.case_id=cid
   and h.reason='CLOSED_PERIOD_REVIEW' and h.observed_by=admin_id and h.settlement_period_id=p)
  or not exists(select 1 from private.buklod_community_settlement_periods where id=p and status='FINALIZED')
  or not exists(select 1 from private.buklod_community_qmp_events where id=o.qmp_event_id and state='QUALIFIED')
  or not exists(select 1 from public.buklod_user_points_balances where user_id=o.mentor_id and available_points=100)
  then raise exception 'CLOSED_PERIOD_HOLD_MISMATCH';end if;
  update private.buklod_community_settlement_periods s set status='OPEN' where s.id=p;
  if private.buklod_apply_timed_mentoring_reversal_v1(o.source_key,cid) is distinct from 'FINANCE_REVIEW_PENDING'
  then raise exception 'REOPENED_PERIOD_HOLD_BYPASS';end if;
  raise exception 'Rollback closed period fixture only' using errcode='P0101';
 exception when sqlstate 'P0101' then null;end;
 update private.buklod_community_settlement_periods s set status='OPEN' where s.id=p;
 update public.buklod_points_ledger set claim_state='claimed' where id=o.bp_ledger_id;
 begin
  update public.buklod_user_points_balances set available_points=49 where user_id=o.mentor_id;
  verdict:=private.buklod_apply_timed_mentoring_reversal_v1(o.source_key,cid);
  if verdict is distinct from 'SPENT_BP_REVIEW'
  or not exists(select 1 from private.buklod_mentoring_reversal_finance_holds_v1 h where h.source_key=o.source_key and h.case_id=cid and h.reason='SPENT_BP_REVIEW')
  or not exists(select 1 from public.buklod_user_points_balances where user_id=o.mentor_id and available_points=49)
  then raise exception 'INSUFFICIENT_BP_HOLD_MISMATCH';end if;
  update public.buklod_user_points_balances set available_points=130 where user_id=o.mentor_id;
  if private.buklod_apply_timed_mentoring_reversal_v1(o.source_key,cid) is distinct from 'FINANCE_REVIEW_PENDING'
  or (select count(*) from private.buklod_mentoring_reversal_finance_holds_v1 where source_key=o.source_key)<>1
  or not exists(select 1 from public.buklod_user_points_balances where user_id=o.mentor_id and available_points=130)
  or exists(select 1 from public.buklod_points_ledger where source_key='mentor_reversal:'||o.bp_ledger_id::text)
  then raise exception 'FUTURE_VALID_BP_DEBIT_OR_DUPLICATE_HOLD';end if;
  raise exception 'Rollback spent BP fixture only' using errcode='P0102';
 exception when sqlstate 'P0102' then null;end;
 select a.qualified_qmp,a.reversed_qmp into strict q_before,r_before from private.buklod_community_qmp_accounts a where a.user_id=o.mentor_id and a.settlement_period_id=p;
 -- Simulate failure after the attempted debit: the entire operation must roll back.
 alter table private.buklod_mentoring_reward_reversals_v1 add constraint fixture_force_audit_failure check(reversed_bp<>50);
 begin perform private.buklod_apply_timed_mentoring_reversal_v1(o.source_key,cid);
 raise exception 'EXPECTED_AUDIT_FAILURE_NOT_RAISED' using errcode='XX000';exception when check_violation then null;end;
 if not exists(select 1 from public.buklod_user_points_balances where user_id=o.mentor_id and available_points=100)
 or not exists(select 1 from private.buklod_community_qmp_events where id=o.qmp_event_id and state='QUALIFIED')
 or exists(select 1 from public.buklod_points_ledger where source_key='mentor_reversal:'||o.bp_ledger_id::text)
 then raise exception 'PARTIAL_REVERSAL_AFTER_FAILURE';end if;
 alter table private.buklod_mentoring_reward_reversals_v1 drop constraint fixture_force_audit_failure;
 verdict:=private.buklod_apply_timed_mentoring_reversal_v1(o.source_key,cid);
 if verdict is distinct from 'REVERSED' then raise exception 'REVERSAL_FAILED %',verdict;end if;
 if private.buklod_apply_timed_mentoring_reversal_v1(o.source_key,cid) is distinct from 'ALREADY_REVERSED'
 then raise exception 'REVERSAL_RETRY_FAILED';end if;
 if not exists(select 1 from public.buklod_user_points_balances where user_id=o.mentor_id and available_points=50 and lifetime_points=150)
 or not exists(select 1 from public.buklod_points_ledger where id=o.bp_ledger_id and direction='credit' and points=50)
 or not exists(select 1 from private.buklod_community_qmp_events where id=o.qmp_event_id and state='REVERSED' and total_qmp=o.qmp)
 or not exists(select 1 from private.buklod_community_qmp_accounts where user_id=o.mentor_id and settlement_period_id=p and qualified_qmp=q_before-o.qmp and reversed_qmp=r_before+o.qmp)
 or not exists(select 1 from private.buklod_mentoring_reward_reversals_v1 where source_key=o.source_key and case_id=cid and actor_id=admin_id and reversed_bp=o.bp and reversed_qmp=o.qmp)
 then raise exception 'AUDITED_ACCOUNTING_MISMATCH';end if;
 -- The same confirmed mentor case also invalidates that mentor's per-mentee award.
 select * into strict pending_row from private.buklod_timed_reward_outbox_v1 x
  where x.session_id=o.session_id and x.state='credited' and x.mentee_id is not null;
 update public.buklod_points_ledger set claim_state='pending' where id=pending_row.bp_ledger_id;
 select count(*) into debit_before from public.buklod_points_ledger where user_id=o.mentor_id and direction='debit';
 select sum(points) into pending_before from public.buklod_points_ledger
  where user_id=o.mentor_id and direction='credit' and claim_state='pending';
 verdict:=private.buklod_apply_timed_mentoring_reversal_v1(pending_row.source_key,cid);
 if verdict is distinct from 'REVERSED'
 or private.buklod_apply_timed_mentoring_reversal_v1(pending_row.source_key,cid) is distinct from 'ALREADY_REVERSED'
 then raise exception 'PENDING_VOID_FAILED %',verdict;end if;
 if not exists(select 1 from public.buklod_points_ledger where id=pending_row.bp_ledger_id and direction='credit' and claim_state='voided')
 or not exists(select 1 from public.buklod_user_points_balances where user_id=o.mentor_id and available_points=50 and lifetime_points=150)
 or (select count(*) from public.buklod_points_ledger where user_id=o.mentor_id and direction='debit')<>debit_before
 or (select coalesce(sum(points),0) from public.buklod_points_ledger where user_id=o.mentor_id and direction='credit' and claim_state='pending')<>pending_before-pending_row.bp
 or not exists(select 1 from private.buklod_community_qmp_accounts where user_id=o.mentor_id and settlement_period_id=p and qualified_qmp=q_before-o.qmp-pending_row.qmp and reversed_qmp=r_before+o.qmp+pending_row.qmp)
 or not exists(select 1 from private.buklod_mentoring_reward_reversals_v1 where source_key=pending_row.source_key and bp_disposition='PENDING_VOIDED' and debit_bp_ledger_id is null)
 then raise exception 'PENDING_VOID_ACCOUNTING_MISMATCH';end if;
 if has_function_privilege('authenticated','private.buklod_apply_timed_mentoring_reversal_v1(text,uuid)','execute')
 or has_function_privilege('service_role','private.buklod_apply_timed_mentoring_reversal_v1(text,uuid)','execute')
 or has_function_privilege('service_role','private.buklod_stage_mentoring_reversal_finance_hold_v1(text,uuid,uuid,uuid,uuid,uuid,text)','execute')
 or has_table_privilege('authenticated','private.buklod_mentoring_reversal_finance_holds_v1','select')
 then raise exception 'REVERSAL_CALL_EXPOSED';end if;
end $test$;
rollback;
