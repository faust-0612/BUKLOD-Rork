-- DEV candidate. The explicit single-award action is disabled by default.
begin;
create table private.buklod_mentoring_finance_operator_cutover_v1 (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
insert into private.buklod_mentoring_finance_operator_cutover_v1 values(true,false);
alter table private.buklod_mentoring_finance_operator_cutover_v1 enable row level security;
revoke all on private.buklod_mentoring_finance_operator_cutover_v1 from public,anon,authenticated,service_role;

create function public.buklod_admin_mentoring_case_awards_v1(p_case uuid)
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
 from private.buklod_timed_reward_outbox_v1 a
 join private.buklod_mentoring_reward_review_v1 r on r.source_key=a.source_key
 left join private.buklod_mentoring_reward_reversals_v1 x on x.source_key=a.source_key
 left join private.buklod_mentoring_reversal_finance_holds_v1 h on h.source_key=a.source_key
 where a.session_id=c.session_id and a.mentor_id=c.mentor_id and a.state='credited' and a.bp_ledger_id is not null
  and (c.subject_id=a.mentor_id or c.subject_id=a.mentee_id)
  and private.buklod_mentoring_integrity_timed_reason_v1(a.session_id,a.mentee_id)='INTEGRITY_REWARD_DISQUALIFIED';
 return jsonb_build_object('operator_enabled',exists(select 1 from private.buklod_mentoring_finance_operator_cutover_v1 where singleton and enabled),'awards',awards);
end; $read$;

create function public.buklod_admin_apply_mentoring_case_award_v1(p_case uuid,p_award uuid,p_confirmed boolean)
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
 if not found then return 'CASE_NOT_LINKED';end if;
 -- The private transaction locks the original award and rechecks case, appeal,
 -- BP claim state, open period and exact matching QMP before any adjustment.
 return private.buklod_apply_timed_mentoring_reversal_v1(canonical_source,p_case);
end; $apply$;
revoke all on function public.buklod_admin_mentoring_case_awards_v1(uuid),public.buklod_admin_apply_mentoring_case_award_v1(uuid,uuid,boolean)
 from public,anon,authenticated,service_role;
grant execute on function public.buklod_admin_mentoring_case_awards_v1(uuid),public.buklod_admin_apply_mentoring_case_award_v1(uuid,uuid,boolean)
 to authenticated;
commit;
