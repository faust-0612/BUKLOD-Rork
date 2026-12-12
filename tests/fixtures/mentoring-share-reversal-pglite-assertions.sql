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
declare admin_id uuid:='00000000-0000-4000-8000-000000000004'; e private.buklod_mentoring_extended_receipts_v1; learner public.buklod_points_ledger; a private.buklod_mentoring_activity_attribution_v1; period uuid; qb bigint; rb bigint; verdict text; n bigint; cursor_key text; page jsonb;
begin
 select * into strict e from private.buklod_mentoring_extended_receipts_v1 where source_kind='daily_bible';
 select * into strict learner from public.buklod_points_ledger where id=e.source_id;
 select * into strict a from private.buklod_mentoring_activity_attribution_v1 x where x.activity=e.source_kind and x.mentee_id=learner.user_id and x.mentor_id=e.mentor_id;
 select settlement_period_id into strict period from private.buklod_community_qmp_events where id=e.qmp_event_id;
 insert into public.buklod_user_points_balances values(e.mentor_id,400,100,now());
 perform set_config('request.jwt.claim.sub',e.mentor_id::text,false);
 begin perform public.buklod_admin_apply_mentoring_share_reversal_v1(e.bp_ledger_id,'Synthetic documented source review',true);raise exception 'NON_ADMIN_BYPASS' using errcode='XX000';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',admin_id::text,false);
 if public.buklod_admin_apply_mentoring_share_reversal_v1(e.bp_ledger_id,'Synthetic documented source review',true)<>'DISABLED' then raise exception 'DISABLED_BYPASS';end if;
 update private.buklod_mentoring_finance_operator_cutover_v1 set enabled=true;
 page:=public.buklod_admin_mentoring_share_reversal_page_v1(null,1);
 cursor_key:=page->>'next_cursor';
 if cursor_key is null or jsonb_array_length(page->'awards')<>1 then raise exception 'CURSOR_MISSING';end if;
 if exists(select 1 from jsonb_array_elements(public.buklod_admin_mentoring_share_reversal_page_v1(cursor_key,1)->'awards') v where v->>'source_key'<=cursor_key) then raise exception 'CURSOR_REPLAY';end if;
 if private.buklod_mentoring_share_reversal_source_v1(e.source_key)<>'INVALID' then raise exception 'REJECTED_DAILY_NOT_DETECTED';end if;
 update public.daily_bible_submissions set status='approved' where id=a.source_id;
 if public.buklod_admin_apply_mentoring_share_reversal_v1(e.bp_ledger_id,'Synthetic documented source review',true)<>'SOURCE_NOT_CONFIRMED_INVALID' then raise exception 'RESTORED_SOURCE_REVERSED';end if;
 update public.daily_bible_submissions set status='rejected' where id=a.source_id;
 begin
  if public.buklod_admin_apply_mentoring_share_reversal_v1(e.bp_ledger_id,'Synthetic documented source review',true)<>'CLOSED_PERIOD_REVIEW' then raise exception 'CLOSED_PERIOD_BYPASS';end if;
  update private.buklod_community_settlement_periods set status='OPEN' where id=period;
  if public.buklod_admin_apply_mentoring_share_reversal_v1(e.bp_ledger_id,'Synthetic documented source review',true)<>'FINANCE_REVIEW_PENDING' then raise exception 'HOLD_REPLAY';end if;
  raise exception 'fixture rollback' using errcode='P0101';
 exception when sqlstate 'P0101' then null;end;
 update private.buklod_community_settlement_periods set status='OPEN' where id=period;
 update public.buklod_points_ledger set claim_state='pending' where id=e.bp_ledger_id;
 select qualified_qmp,reversed_qmp into qb,rb from private.buklod_community_qmp_accounts where user_id=e.mentor_id and settlement_period_id=period;
 verdict:=public.buklod_admin_apply_mentoring_share_reversal_v1(e.bp_ledger_id,'Synthetic documented source review',true);
 if verdict<>'REVERSED' or public.buklod_admin_apply_mentoring_share_reversal_v1(e.bp_ledger_id,'Synthetic documented source review',true)<>'ALREADY_REVERSED' then raise exception 'DAILY_REVERSAL %',verdict;end if;
 if not exists(select 1 from public.buklod_points_ledger where id=e.bp_ledger_id and claim_state='voided')
 or not exists(select 1 from public.buklod_user_points_balances where user_id=e.mentor_id and available_points=100)
 or not exists(select 1 from public.buklod_points_ledger l where l.id=learner.id and to_jsonb(l)=to_jsonb(learner))
 or not exists(select 1 from private.buklod_community_qmp_accounts where user_id=e.mentor_id and settlement_period_id=period and qualified_qmp=qb-e.qmp and reversed_qmp=rb+e.qmp)
 then raise exception 'PENDING_ACCOUNTING_MISMATCH';end if;
 for e in select * from private.buklod_mentoring_extended_receipts_v1 where source_kind in ('devotional','abc_growth_lesson') order by source_kind loop
  select * into strict learner from public.buklod_points_ledger where id=e.source_id;
  select * into strict a from private.buklod_mentoring_activity_attribution_v1 x where x.activity=e.source_kind and x.mentee_id=learner.user_id and x.mentor_id=e.mentor_id;
  if private.buklod_mentoring_share_reversal_source_v1(e.source_key)<>'VALID' then raise exception 'VALID_SOURCE_MISMATCH';end if;
  if a.activity='devotional' then update public.devotional_reward_submissions set status='rejected' where id=a.source_id;
  else update public.buklod_abc_growth_progress set completed_at=null where user_id=a.mentee_id and lesson_id=a.canonical_item;end if;
  update public.buklod_points_ledger set claim_state='claimed' where id=e.bp_ledger_id;
  begin
   update public.buklod_user_points_balances set available_points=0 where user_id=e.mentor_id;
   if public.buklod_admin_apply_mentoring_share_reversal_v1(e.bp_ledger_id,'Synthetic documented source review',true)<>'SPENT_BP_REVIEW' then raise exception 'SPENT_BP_BYPASS';end if;
   raise exception 'fixture rollback' using errcode='P0102';
  exception when sqlstate 'P0102' then null;end;
  alter table private.buklod_mentoring_share_reversal_receipts_v1 add constraint force_share_audit_failure check(disposition<>'CLAIMED_DEBIT') not valid;
  begin perform public.buklod_admin_apply_mentoring_share_reversal_v1(e.bp_ledger_id,'Synthetic documented source review',true);raise exception 'AUDIT_FAILURE_NOT_RAISED' using errcode='XX000';exception when check_violation then null;end;
  if exists(select 1 from public.buklod_points_ledger where source_key='mentor_reversal:'||e.bp_ledger_id::text) or not exists(select 1 from private.buklod_community_qmp_events where id=e.qmp_event_id and state='QUALIFIED') then raise exception 'PARTIAL_REVERSAL';end if;
  alter table private.buklod_mentoring_share_reversal_receipts_v1 drop constraint force_share_audit_failure;
  verdict:=public.buklod_admin_apply_mentoring_share_reversal_v1(e.bp_ledger_id,'Synthetic documented source review',true);
  if verdict<>'REVERSED' then raise exception 'SHARE_REVERSAL_FAILED %',verdict;end if;
  if not exists(select 1 from public.buklod_points_ledger l where l.id=learner.id and to_jsonb(l)=to_jsonb(learner)) then raise exception 'LEARNER_LEDGER_MUTATED';end if;
 end loop;
 if not exists(select 1 from public.buklod_user_points_balances where available_points=93 and lifetime_points=400) or (select count(*) from private.buklod_mentoring_share_reversal_receipts_v1)<>3 then raise exception 'FINAL_ACCOUNTING_MISMATCH';end if;
 if has_table_privilege('authenticated','private.buklod_mentoring_share_reversal_receipts_v1','select') or has_function_privilege('anon','public.buklod_admin_apply_mentoring_share_reversal_v1(uuid,text,boolean)','execute') or has_function_privilege('service_role','public.buklod_admin_apply_mentoring_share_reversal_v1(uuid,text,boolean)','execute') then raise exception 'ACL_BYPASS';end if;
end $test$;
rollback;
