begin;
do $test$
declare
 admin_id uuid:='00000000-0000-4000-8000-000000000004';
 o private.buklod_timed_reward_outbox_v1;
 wrong_id uuid; cid uuid; period uuid; page jsonb; outcome text;
begin
 if has_function_privilege('anon','public.buklod_admin_apply_mentoring_case_award_v1(uuid,uuid,boolean)','execute')
 or has_function_privilege('service_role','public.buklod_admin_apply_mentoring_case_award_v1(uuid,uuid,boolean)','execute')
 or has_table_privilege('authenticated','private.buklod_mentoring_finance_operator_cutover_v1','update')
 then raise exception 'OPERATOR_ACL_MISMATCH';end if;
 select * into strict o from private.buklod_timed_reward_outbox_v1 x where x.state='credited' and x.mentee_id is null order by x.source_key limit 1;
 select x.bp_ledger_id into strict wrong_id from private.buklod_timed_reward_outbox_v1 x where x.state='credited' and x.session_id<>o.session_id order by x.source_key limit 1;
 select q.settlement_period_id into strict period from private.buklod_community_qmp_events q where q.id=o.qmp_event_id;
 perform set_config('request.jwt.claim.sub',admin_id::text,false);
 cid:=public.buklod_admin_open_mentoring_integrity_v1(o.session_id,o.mentor_id,'Synthetic operator test proof');
 perform set_config('request.jwt.claim.sub',o.mentor_id::text,false);
 begin perform public.buklod_admin_apply_mentoring_case_award_v1(cid,o.bp_ledger_id,true);
  raise exception 'MEMBER_COULD_APPLY' using errcode='XX000';exception when insufficient_privilege then null;end;
 begin perform public.buklod_admin_mentoring_case_awards_v1(cid);
  raise exception 'MEMBER_COULD_PREVIEW' using errcode='XX000';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',admin_id::text,false);
 if public.buklod_admin_apply_mentoring_case_award_v1(cid,o.bp_ledger_id,true)<>'DISABLED'
 or public.buklod_admin_apply_mentoring_case_award_v1(cid,o.bp_ledger_id,false)<>'CONFIRMATION_REQUIRED'
 or jsonb_array_length(public.buklod_admin_mentoring_case_awards_v1(cid)->'awards')<>0
 then raise exception 'DEFAULT_DISABLED_OR_CONFIRMATION_GUARD';end if;
 update private.buklod_mentoring_finance_operator_cutover_v1 set enabled=true where singleton;
 if public.buklod_admin_apply_mentoring_case_award_v1(cid,wrong_id,true)<>'CASE_NOT_LINKED'
 then raise exception 'CROSS_CASE_AWARD_ACCEPTED';end if;
 update private.buklod_mentoring_integrity_cases_v1 set notice_sent_at=now()-interval '25 hours' where id=cid;
 perform public.buklod_admin_decide_mentoring_integrity_v1(cid,'cheating','Synthetic documented finding');
 perform set_config('request.jwt.claim.sub',o.mentor_id::text,false);
 if not public.buklod_appeal_mentoring_integrity_v1(cid,'Synthetic appeal statement') then raise exception 'FIXTURE_APPEAL_UNAVAILABLE';end if;
 perform set_config('request.jwt.claim.sub',admin_id::text,false);
 if not public.buklod_admin_resolve_mentoring_integrity_appeal_v1(cid,false,'Synthetic upheld finding') then raise exception 'FIXTURE_APPEAL_NOT_UPHELD';end if;
 page:=public.buklod_admin_mentoring_case_awards_v1(cid);
 if (page->>'operator_enabled') is distinct from 'true'
 or not exists(select 1 from jsonb_array_elements(page->'awards') a where a->>'award_id'=o.bp_ledger_id::text and a->>'status'='QUEUED')
 or exists(select 1 from jsonb_array_elements(page->'awards') a where a->>'award_id'=wrong_id::text)
 then raise exception 'OPERATOR_AWARD_PREVIEW_MISMATCH';end if;
 update private.buklod_community_settlement_periods set status='OPEN' where id=period;
 update public.buklod_points_ledger set claim_state='pending' where id=o.bp_ledger_id;
 outcome:=public.buklod_admin_apply_mentoring_case_award_v1(cid,o.bp_ledger_id,true);
 if outcome is distinct from 'REVERSED'
 or not exists(select 1 from public.buklod_points_ledger where id=o.bp_ledger_id and claim_state='voided')
 or public.buklod_admin_apply_mentoring_case_award_v1(cid,o.bp_ledger_id,true)<>'ALREADY_REVERSED'
 then raise exception 'OPERATOR_ENTRY_RESULT %',outcome;end if;
end $test$;
rollback;
