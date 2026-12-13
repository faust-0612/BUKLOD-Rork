-- DEV-only finance review read model. No settlement, ledger or balance writes.
begin;
create unique index buklod_mentoring_finance_hold_cursor_v1
 on private.buklod_mentoring_reversal_finance_holds_v1(original_bp_ledger_id);
create index buklod_mentoring_finance_hold_order_v1
 on private.buklod_mentoring_reversal_finance_holds_v1(queued_at desc, original_bp_ledger_id desc);

create function public.buklod_admin_mentoring_finance_holds_v1(p_after uuid default null,p_limit int default 20)
returns jsonb language plpgsql stable security definer set search_path='' as $queue$
declare
  lim int:=greatest(1,least(coalesce(p_limit,20),25));
  until_at timestamptz;
  result jsonb;
begin
  if auth.uid() is null or not coalesce(public.buklod_is_system_admin(),false) then
    raise exception 'System Admin required' using errcode='42501';
  end if;
  if p_after is not null then
    select h.queued_at into until_at from private.buklod_mentoring_reversal_finance_holds_v1 h
     where h.original_bp_ledger_id=p_after;
    if not found then raise exception 'Queue changed; refresh from the first page' using errcode='22023';end if;
  end if;
  with next_holds as materialized (
    select h.original_bp_ledger_id as entry_id,h.case_id,h.reason,h.queued_at,
      p.period_key,p.status as period_status,l.points as bp,q.total_qmp as qmp,c.state as case_state
    from private.buklod_mentoring_reversal_finance_holds_v1 h
    join private.buklod_mentoring_integrity_cases_v1 c on c.id=h.case_id
    join private.buklod_community_settlement_periods p on p.id=h.settlement_period_id
    join public.buklod_points_ledger l on l.id=h.original_bp_ledger_id
    join private.buklod_community_qmp_events q on q.id=h.qmp_event_id
    where p_after is null or (h.queued_at,h.original_bp_ledger_id)<(until_at,p_after)
    order by h.queued_at desc,h.original_bp_ledger_id desc limit lim+1
  ), page as (
    select * from next_holds order by queued_at desc,entry_id desc limit lim
  )
  select jsonb_build_object(
    'holds',coalesce((select jsonb_agg(to_jsonb(v) order by v.queued_at desc,v.entry_id desc) from page v),'[]'::jsonb),
    'next_cursor',case when (select count(*) from next_holds)>lim
     then (select entry_id from page order by queued_at asc,entry_id asc limit 1) else null end
  ) into result;
  return result;
end;
$queue$;
revoke all on function public.buklod_admin_mentoring_finance_holds_v1(uuid,int)
 from public,anon,authenticated,service_role;
grant execute on function public.buklod_admin_mentoring_finance_holds_v1(uuid,int) to authenticated;
commit;
