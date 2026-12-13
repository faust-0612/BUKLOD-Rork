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
declare admin_id uuid:='00000000-0000-4000-8000-000000000004'; e private.buklod_mentoring_extended_receipts_v1; f private.buklod_mentoring_faithful_initial_v1; cid uuid; period uuid; verdict text; qb bigint; rb bigint; n bigint; other uuid;
begin
 select * into strict e from private.buklod_mentoring_extended_receipts_v1 where source_kind='faithful_mentor';
 select * into strict f from private.buklod_mentoring_faithful_initial_v1 where source_key=e.source_key;
 select q.settlement_period_id into strict period from private.buklod_community_qmp_events q where q.id=e.qmp_event_id;
 insert into public.buklod_user_points_balances values(e.mentor_id,400,300,now());
 perform set_config('request.jwt.claim.sub',admin_id::text,false);
 cid:=public.buklod_admin_open_mentoring_integrity_v1(f.qualifying_sessions[1],e.mentor_id,'Synthetic dependent achievement case');
 if private.buklod_apply_faithful_mentoring_reversal_v1(e.source_key,cid)<>'CASE_NOT_FINAL_FOR_REVERSAL' then raise exception 'UNRESOLVED_CASE_BYPASS';end if;
 update private.buklod_mentoring_integrity_cases_v1 set notice_sent_at=now()-interval '25 hours' where id=cid;
 perform public.buklod_admin_decide_mentoring_integrity_v1(cid,'cheating','Synthetic confirmed session finding');
 perform set_config('request.jwt.claim.sub',e.mentor_id::text,false);
 if not public.buklod_appeal_mentoring_integrity_v1(cid,'Synthetic appeal') then raise exception 'APPEAL_FAILED';end if;
 begin perform private.buklod_apply_faithful_mentoring_reversal_v1(e.source_key,cid);raise exception 'NON_ADMIN_BYPASS' using errcode='XX000';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',admin_id::text,false);
 if not public.buklod_admin_resolve_mentoring_integrity_appeal_v1(cid,false,'Synthetic upheld appeal') then raise exception 'UPHOLD_FAILED';end if;
 if public.buklod_admin_apply_mentoring_case_award_v1(cid,e.bp_ledger_id,true)<>'DISABLED' then raise exception 'DISABLED_BYPASS';end if;
 update private.buklod_mentoring_finance_operator_cutover_v1 set enabled=true;
 if not exists(select 1 from jsonb_array_elements(public.buklod_admin_mentoring_case_awards_v1(cid)->'awards') a where a->>'award_id'=e.bp_ledger_id::text and a->>'status'='QUEUED') then raise exception 'ACHIEVEMENT_NOT_LISTED';end if;
 select id into other from private.buklod_mentoring_integrity_cases_v1 where mentor_id=e.mentor_id and not(session_id=any(f.qualifying_sessions)) limit 1;
 if other is null or public.buklod_admin_apply_mentoring_case_award_v1(other,e.bp_ledger_id,true)<>'CASE_NOT_LINKED' then raise exception 'WRONG_CASE_BYPASS';end if;
 begin
  verdict:=public.buklod_admin_apply_mentoring_case_award_v1(cid,e.bp_ledger_id,true);
  if verdict<>'CLOSED_PERIOD_REVIEW' then raise exception 'CLOSED_PERIOD_BYPASS %',verdict;end if;
  update private.buklod_community_settlement_periods set status='OPEN' where id=period;
  if public.buklod_admin_apply_mentoring_case_award_v1(cid,e.bp_ledger_id,true)<>'FINANCE_REVIEW_PENDING' then raise exception 'HOLD_RETRY_BYPASS';end if;
  raise exception 'fixture rollback' using errcode='P0101';
 exception when sqlstate 'P0101' then null;end;
 update private.buklod_community_settlement_periods set status='OPEN' where id=period;
 update public.buklod_points_ledger set claim_state='claimed' where id=e.bp_ledger_id;
 select qualified_qmp,reversed_qmp into qb,rb from private.buklod_community_qmp_accounts where user_id=e.mentor_id and settlement_period_id=period;
 begin
  update public.buklod_user_points_balances set available_points=199 where user_id=e.mentor_id;
  if public.buklod_admin_apply_mentoring_case_award_v1(cid,e.bp_ledger_id,true)<>'SPENT_BP_REVIEW' then raise exception 'SPENT_BP_BYPASS';end if;
  raise exception 'fixture rollback' using errcode='P0102';
 exception when sqlstate 'P0102' then null;end;
 begin
  update public.buklod_points_ledger set claim_state='pending' where id=e.bp_ledger_id;
  if public.buklod_admin_apply_mentoring_case_award_v1(cid,e.bp_ledger_id,true)<>'REVERSED' then raise exception 'PENDING_VOID_FAILED';end if;
  if not exists(select 1 from public.buklod_points_ledger where id=e.bp_ledger_id and claim_state='voided') or not exists(select 1 from public.buklod_user_points_balances where user_id=e.mentor_id and available_points=300) then raise exception 'PENDING_VOID_MUTATED_BALANCE';end if;
  raise exception 'fixture rollback' using errcode='P0103';
 exception when sqlstate 'P0103' then null;end;
 alter table private.buklod_mentoring_reward_reversals_v1 add constraint fixture_force_faithful_failure check(reversed_bp<>200);
 begin perform public.buklod_admin_apply_mentoring_case_award_v1(cid,e.bp_ledger_id,true);raise exception 'AUDIT_FAILURE_NOT_RAISED' using errcode='XX000';exception when check_violation then null;end;
 if not exists(select 1 from public.buklod_user_points_balances where user_id=e.mentor_id and available_points=300) or not exists(select 1 from private.buklod_community_qmp_events where id=e.qmp_event_id and state='QUALIFIED') then raise exception 'PARTIAL_REVERSAL';end if;
 alter table private.buklod_mentoring_reward_reversals_v1 drop constraint fixture_force_faithful_failure;
 verdict:=public.buklod_admin_apply_mentoring_case_award_v1(cid,e.bp_ledger_id,true);
 if verdict<>'REVERSED' or public.buklod_admin_apply_mentoring_case_award_v1(cid,e.bp_ledger_id,true)<>'ALREADY_REVERSED' then raise exception 'CLAIMED_REVERSAL_RETRY %',verdict;end if;
 if not exists(select 1 from public.buklod_user_points_balances where user_id=e.mentor_id and available_points=100 and lifetime_points=400)
 or not exists(select 1 from private.buklod_community_qmp_accounts where user_id=e.mentor_id and settlement_period_id=period and qualified_qmp=qb-e.qmp and reversed_qmp=rb+e.qmp)
 or not exists(select 1 from private.buklod_mentoring_reward_reversals_v1 where source_key=e.source_key and case_id=cid and reversed_bp=e.bp and reversed_qmp=e.qmp)
 then raise exception 'ACCOUNTING_MISMATCH';end if;
 if has_function_privilege('authenticated','private.buklod_apply_faithful_mentoring_reversal_v1(text,uuid)','execute') or has_function_privilege('service_role','private.buklod_apply_faithful_mentoring_reversal_v1(text,uuid)','execute') then raise exception 'PRIVATE_ACL_BYPASS';end if;
end $test$;
rollback;
