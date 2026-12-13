-- Reconcile existing attendance records without rewriting records or issuing points.
-- Keep official event records authoritative for explicit operator status; approved
-- Home Check In Today is an attendance record only when no official record exists.
create or replace function private.buklod_reconciled_attendance_rows_v1(p_event_id uuid)
returns table(user_id uuid, full_name text, status text, method text, checked_in_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
with raw_rows as (
 select r.user_id as logical_id, 'buklod:'||r.user_id::text as logical_key,
 coalesce(p.full_name,'BUKLOD Member')::text as attendee_name, r.status::text as attendee_status,
 r.method::text as attendance_method, r.checked_in_at as check_time, 1 as priority
 from public.attendance_records r left join public.profiles p on p.id=r.user_id
 where r.event_id=p_event_id
 union all
 select coalesce(ap.buklod_user_id,pr.person_id),
 case when ap.buklod_user_id is not null then 'buklod:'||ap.buklod_user_id::text else 'person:'||pr.person_id::text end,
 ap.full_name::text,pr.status::text,pr.method::text,pr.checked_in_at,1
 from public.attendance_person_records pr join public.attendance_people ap on ap.id=pr.person_id
 where pr.event_id=p_event_id
 union all
 select c.user_id,'buklod:'||c.user_id::text,coalesce(p.full_name,'BUKLOD Member')::text,
 case when e.late_after is not null and c.checked_in_at>e.late_after then 'late' else 'present' end,
 'home_checkin',c.checked_in_at,2
 from public.buklod_home_event_checkins_r3 c
 join public.attendance_events e on e.id=c.event_id and e.scope_id=c.scope_id
 left join public.profiles p on p.id=c.user_id
 where c.event_id=p_event_id and c.status='approved'
), ranked as (
 select raw_rows.*,row_number() over(partition by logical_key order by priority,check_time asc nulls last,attendance_method,attendee_status) rn
 from raw_rows
)
select logical_id,attendee_name,attendee_status,attendance_method,check_time from ranked where rn=1
order by check_time asc;
$$;
revoke all on function private.buklod_reconciled_attendance_rows_v1(uuid) from public,anon,authenticated;

create or replace function public.get_buklod_attendance_event_report(p_event_id uuid)
returns table(user_id uuid,full_name text,status text,method text,checked_in_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
 if (select auth.uid()) is null or not coalesce(public.can_manage_buklod_attendance_event(p_event_id,(select auth.uid())),false) then
  raise exception 'Attendance report access denied' using errcode='42501';
 end if;
 return query select r.* from private.buklod_reconciled_attendance_rows_v1(p_event_id) r;
end;
$$;
revoke all on function public.get_buklod_attendance_event_report(uuid) from public,anon;
grant execute on function public.get_buklod_attendance_event_report(uuid) to authenticated;

create or replace function public.buklod_cluster_attendance_snapshot_v1(p_scope_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare result jsonb;
begin
 if (select auth.uid()) is null or not coalesce(public.buklod_cluster_home_can_access(p_scope_id),false) or
 not exists(select 1 from public.buklod_scopes s where s.id=p_scope_id and s.scope_type='CLUSTER') then
  raise exception 'Cluster attendance access denied' using errcode='42501';
 end if;
 with today_events as (
 select e.id from public.attendance_events e where e.scope_id=p_scope_id
 and (e.starts_at at time zone 'Asia/Manila')::date=(now() at time zone 'Asia/Manila')::date
 ), verified as (
 select distinct r.user_id from today_events e cross join lateral private.buklod_reconciled_attendance_rows_v1(e.id) r
 where lower(r.status) in ('present','late')
 ), roster as (
 select distinct m.user_id from public.buklod_scope_memberships m
 where m.scope_id=p_scope_id and m.membership_status='ACTIVE' and m.left_at is null
 )
 select jsonb_build_object('checked_in',(select count(*) from verified),
 'members',(select count(*) from roster),
 'pending',(select count(distinct c.user_id) from public.buklod_home_event_checkins_r3 c
 join today_events e on e.id=c.event_id where c.scope_id=p_scope_id and c.status='pending'
 and not exists(select 1 from verified v where v.user_id=c.user_id)),
 'event_count',(select count(*) from today_events)) into result;
 return result;
end;
$$;
revoke all on function public.buklod_cluster_attendance_snapshot_v1(uuid) from public,anon;
grant execute on function public.buklod_cluster_attendance_snapshot_v1(uuid) to authenticated;
