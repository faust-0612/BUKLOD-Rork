-- Two synthetic finance holds with the same timestamp exercise cursor tie handling.
begin;
do $assert$
declare
 admin_id uuid:='00000000-0000-4000-8000-000000000004';
 o private.buklod_timed_reward_outbox_v1;
 cid uuid;
 period uuid;
 page jsonb;
 next_page jsonb;
 cursor_id uuid;
begin
 if has_function_privilege('anon','public.buklod_admin_mentoring_finance_holds_v1(uuid,int)','execute')
 or has_function_privilege('service_role','public.buklod_admin_mentoring_finance_holds_v1(uuid,int)','execute')
 or not has_function_privilege('authenticated','public.buklod_admin_mentoring_finance_holds_v1(uuid,int)','execute')
 or has_table_privilege('authenticated','private.buklod_mentoring_reversal_finance_holds_v1','select')
 then raise exception 'FINANCE_QUEUE_PRIVILEGE_MISMATCH';end if;
 perform set_config('request.jwt.claim.sub',admin_id::text,false);
 page:=public.buklod_admin_mentoring_finance_holds_v1(null,1);
 if page is distinct from jsonb_build_object('holds','[]'::jsonb,'next_cursor',null) then
  raise exception 'EMPTY_FINANCE_QUEUE_MISMATCH';end if;
 for o in select * from private.buklod_timed_reward_outbox_v1 x where x.state='credited' order by x.source_key limit 2 loop
  insert into private.buklod_mentoring_integrity_cases_v1(session_id,subject_id,mentor_id,opened_by,evidence_note)
   values(o.session_id,coalesce(o.mentee_id,o.mentor_id),o.mentor_id,admin_id,'Synthetic finance queue note')
   on conflict(session_id,subject_id) do nothing;
  select c.id into strict cid from private.buklod_mentoring_integrity_cases_v1 c
   where c.session_id=o.session_id and c.subject_id=coalesce(o.mentee_id,o.mentor_id);
  select q.settlement_period_id into strict period from private.buklod_community_qmp_events q where q.id=o.qmp_event_id;
  insert into private.buklod_mentoring_reward_review_v1(source_key,source_kind,reason)
   values(o.source_key,'timed_session','INTEGRITY_CASE_SOURCE_REVIEW') on conflict do nothing;
  insert into private.buklod_mentoring_reversal_finance_holds_v1
   (source_key,case_id,observed_by,original_bp_ledger_id,qmp_event_id,settlement_period_id,reason,queued_at)
   values(o.source_key,cid,admin_id,o.bp_ledger_id,o.qmp_event_id,period,'CLOSED_PERIOD_REVIEW',transaction_timestamp());
 end loop;
 perform set_config('request.jwt.claim.sub',o.mentor_id::text,false);
 begin
  perform public.buklod_admin_mentoring_finance_holds_v1(null,1);
  raise exception 'NON_ADMIN_FINANCE_QUEUE_READ' using errcode='XX000';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',admin_id::text,false);
 page:=public.buklod_admin_mentoring_finance_holds_v1(null,1);
 cursor_id:=(page->>'next_cursor')::uuid;
 if jsonb_array_length(page->'holds')<>1 or cursor_id is null
 or page->'holds'->0->>'entry_id' is distinct from cursor_id::text
 or page->'holds'->0 ?| array['source_key','observed_by','subject_id','mentor_id','evidence_note']
 or page->'holds'->0->>'period_status' is distinct from 'FINALIZED'
 then raise exception 'FINANCE_QUEUE_FIRST_PAGE_MISMATCH %',page;end if;
 next_page:=public.buklod_admin_mentoring_finance_holds_v1(cursor_id,1);
 if jsonb_array_length(next_page->'holds')<>1
 or next_page->'holds'->0->>'entry_id'=cursor_id::text
 or next_page->>'next_cursor' is not null
 then raise exception 'FINANCE_QUEUE_SECOND_PAGE_MISMATCH %',next_page;end if;
 begin
  perform public.buklod_admin_mentoring_finance_holds_v1(gen_random_uuid(),1);
  raise exception 'INVALID_FINANCE_CURSOR_ACCEPTED' using errcode='XX000';
 exception when invalid_parameter_value then null;end;
end $assert$;
rollback;
