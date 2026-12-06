-- All deployed analytics overloads use the same reconciled event records.
-- Existing scope/date/member/status/method filters and pagination are retained.
CREATE OR REPLACE FUNCTION public.get_buklod_attendance_scope_log(p_scope_id uuid, p_date_from date DEFAULT ((CURRENT_DATE - '29 days'::interval))::date, p_date_to date DEFAULT CURRENT_DATE, p_member_id uuid DEFAULT NULL::uuid, p_status text DEFAULT NULL::text, p_method text DEFAULT NULL::text, p_verified boolean DEFAULT NULL::boolean, p_limit integer DEFAULT 200, p_offset integer DEFAULT 0)
 RETURNS TABLE(id text, source text, scope_id uuid, user_id uuid, full_name text, local_date date, event_id uuid, event_title text, status text, method text, verified boolean, checked_in_at timestamp with time zone, total_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_scope_type text;
  v_tz text := 'Asia/Manila';
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if p_limit < 1 or p_limit > 500 then
    raise exception 'p_limit must be between 1 and 500';
  end if;

  if p_offset < 0 then
    raise exception 'p_offset must be >= 0';
  end if;

  if p_date_from > p_date_to then
    raise exception 'p_date_from must be <= p_date_to';
  end if;

  select s.scope_type
  into v_scope_type
  from public.buklod_scopes s
  where s.id = p_scope_id;

  if v_scope_type is null then
    raise exception 'Scope not found';
  end if;

  if not public.buklod_is_scope_admin(p_scope_id) then
    raise exception 'Exact-scope admin access required';
  end if;

  return query
  with unified as (
    select
      ('event:' || e.id::text || ':' || r.user_id::text) as row_id,
      'event'::text as row_source,
      e.scope_id as row_scope_id,
      r.user_id as row_user_id,
      r.full_name as row_full_name,
      (r.checked_in_at at time zone v_tz)::date as row_local_date,
      e.id as row_event_id,
      e.title::text as row_event_title,
      r.status as row_status,
      r.method as row_method,
      (r.method in ('qr','face','device_biometric','location','home_checkin')) as row_verified,
      r.checked_in_at as row_checked_in_at
    from public.attendance_events e
    cross join lateral private.buklod_reconciled_attendance_rows_v1(e.id) r
    where e.scope_id = p_scope_id
      and (public.buklod_is_scope_admin(p_scope_id) or public.can_operate_attendance_scope(p_scope_id) or public.can_manage_buklod_attendance_event(e.id))
      and (r.checked_in_at at time zone v_tz)::date between p_date_from and p_date_to

    union all

    select
      ('cluster:' || ca.id::text) as row_id,
      'cluster_daily'::text as row_source,
      ca.scope_id as row_scope_id,
      ca.user_id as row_user_id,
      coalesce(p.full_name, 'BUKLOD Member')::text as row_full_name,
      ca.checkin_date as row_local_date,
      null::uuid as row_event_id,
      'Daily cluster check-in'::text as row_event_title,
      'present'::text as row_status,
      'cluster_self'::text as row_method,
      false as row_verified,
      ca.checked_in_at as row_checked_in_at
    from public.buklod_cluster_attendance ca
    left join public.profiles p
      on p.id = ca.user_id
    where ca.scope_id = p_scope_id
      and v_scope_type = 'CLUSTER'
      and ca.checkin_date between p_date_from and p_date_to
      and not exists (select 1 from public.attendance_events ce cross join lateral private.buklod_reconciled_attendance_rows_v1(ce.id) cr where ce.id=ca.event_id and ce.scope_id=ca.scope_id and cr.user_id=ca.user_id)
  ),
  filtered as (
    select *
    from unified u
    where (p_member_id is null or u.row_user_id = p_member_id)
      and (p_status is null or lower(u.row_status) = lower(p_status))
      and (p_method is null or lower(u.row_method) = lower(p_method))
      and (p_verified is null or u.row_verified = p_verified)
  ),
  deduped as (
    select distinct on (f.row_id)
      f.*
    from filtered f
    order by f.row_id, f.row_checked_in_at desc
  ),
  counted as (
    select count(*)::bigint as cnt
    from deduped
  )
  select
    d.row_id,
    d.row_source,
    d.row_scope_id,
    d.row_user_id,
    d.row_full_name,
    d.row_local_date,
    d.row_event_id,
    d.row_event_title,
    d.row_status,
    d.row_method,
    d.row_verified,
    d.row_checked_in_at,
    c.cnt
  from deduped d
  cross join counted c
  order by d.row_checked_in_at desc, d.row_id asc
  limit p_limit
  offset p_offset;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_buklod_attendance_scope_log(p_scope_id uuid, p_date_from date DEFAULT ((CURRENT_DATE - '29 days'::interval))::date, p_date_to date DEFAULT CURRENT_DATE, p_event_id uuid DEFAULT NULL::uuid, p_member_id uuid DEFAULT NULL::uuid, p_status text DEFAULT NULL::text, p_method text DEFAULT NULL::text, p_verified boolean DEFAULT NULL::boolean, p_limit integer DEFAULT 200, p_offset integer DEFAULT 0)
 RETURNS TABLE(id text, source text, scope_id uuid, user_id uuid, full_name text, local_date date, event_id uuid, event_title text, status text, method text, verified boolean, checked_in_at timestamp with time zone, total_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_scope_type text;
  v_tz text := 'Asia/Manila';
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if p_limit < 1 or p_limit > 500 then
    raise exception 'p_limit must be between 1 and 500';
  end if;

  if p_offset < 0 then
    raise exception 'p_offset must be >= 0';
  end if;

  if p_date_from > p_date_to then
    raise exception 'p_date_from must be <= p_date_to';
  end if;

  select s.scope_type
  into v_scope_type
  from public.buklod_scopes s
  where s.id = p_scope_id;

  if v_scope_type is null then
    raise exception 'Scope not found';
  end if;

  if not public.buklod_is_scope_admin(p_scope_id) then
    raise exception 'Exact-scope admin access required';
  end if;

  return query
  with unified as (
    select
      ('event:' || e.id::text || ':' || r.user_id::text) as row_id,
      'event'::text as row_source,
      e.scope_id as row_scope_id,
      r.user_id as row_user_id,
      r.full_name as row_full_name,
      (r.checked_in_at at time zone v_tz)::date as row_local_date,
      e.id as row_event_id,
      e.title::text as row_event_title,
      r.status as row_status,
      r.method as row_method,
      (r.method in ('qr','face','device_biometric','location','home_checkin')) as row_verified,
      r.checked_in_at as row_checked_in_at
    from public.attendance_events e
    cross join lateral private.buklod_reconciled_attendance_rows_v1(e.id) r
    where e.scope_id = p_scope_id
      and (p_event_id is null or e.id=p_event_id)
      and (public.buklod_is_scope_admin(p_scope_id) or public.can_operate_attendance_scope(p_scope_id) or public.can_manage_buklod_attendance_event(e.id))
      and (r.checked_in_at at time zone v_tz)::date between p_date_from and p_date_to

    union all

    select
      ('cluster:' || ca.id::text) as row_id,
      'cluster_daily'::text as row_source,
      ca.scope_id as row_scope_id,
      ca.user_id as row_user_id,
      coalesce(p.full_name, 'BUKLOD Member')::text as row_full_name,
      ca.checkin_date as row_local_date,
      null::uuid as row_event_id,
      'Daily cluster check-in'::text as row_event_title,
      'present'::text as row_status,
      'cluster_self'::text as row_method,
      false as row_verified,
      ca.checked_in_at as row_checked_in_at
    from public.buklod_cluster_attendance ca
    left join public.profiles p
      on p.id = ca.user_id
    where ca.scope_id = p_scope_id
      and v_scope_type = 'CLUSTER'
      and p_event_id is null
      and ca.checkin_date between p_date_from and p_date_to
      and not exists (select 1 from public.attendance_events ce cross join lateral private.buklod_reconciled_attendance_rows_v1(ce.id) cr where ce.id=ca.event_id and ce.scope_id=ca.scope_id and cr.user_id=ca.user_id)
  ),
  filtered as (
    select *
    from unified u
    where (p_member_id is null or u.row_user_id = p_member_id)
      and (p_status is null or lower(u.row_status) = lower(p_status))
      and (p_method is null or lower(u.row_method) = lower(p_method))
      and (p_verified is null or u.row_verified = p_verified)
  ),
  deduped as (
    select distinct on (f.row_id)
      f.*
    from filtered f
    order by f.row_id, f.row_checked_in_at desc
  ),
  counted as (
    select count(*)::bigint as cnt
    from deduped
  )
  select
    d.row_id,
    d.row_source,
    d.row_scope_id,
    d.row_user_id,
    d.row_full_name,
    d.row_local_date,
    d.row_event_id,
    d.row_event_title,
    d.row_status,
    d.row_method,
    d.row_verified,
    d.row_checked_in_at,
    c.cnt
  from deduped d
  cross join counted c
  order by d.row_checked_in_at desc, d.row_id asc
  limit p_limit
  offset p_offset;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_buklod_attendance_scope_log(p_scope_id uuid, p_date_from date DEFAULT ((CURRENT_DATE - '29 days'::interval))::date, p_date_to date DEFAULT CURRENT_DATE, p_event_id uuid DEFAULT NULL::uuid, p_event_title text DEFAULT NULL::text, p_member_id uuid DEFAULT NULL::uuid, p_status text DEFAULT NULL::text, p_method text DEFAULT NULL::text, p_verified boolean DEFAULT NULL::boolean, p_limit integer DEFAULT 200, p_offset integer DEFAULT 0)
 RETURNS TABLE(id text, source text, scope_id uuid, user_id uuid, full_name text, local_date date, event_id uuid, event_title text, status text, method text, verified boolean, checked_in_at timestamp with time zone, total_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_scope_type text;
  v_tz text := 'Asia/Manila';
  v_title text := nullif(btrim(coalesce(p_event_title, '')), '');
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if p_limit < 1 or p_limit > 500 then
    raise exception 'p_limit must be between 1 and 500';
  end if;

  if p_offset < 0 then
    raise exception 'p_offset must be >= 0';
  end if;

  if p_date_from > p_date_to then
    raise exception 'p_date_from must be <= p_date_to';
  end if;

  select s.scope_type
  into v_scope_type
  from public.buklod_scopes s
  where s.id = p_scope_id;

  if v_scope_type is null then
    raise exception 'Scope not found';
  end if;

  if not public.buklod_is_scope_admin(p_scope_id)
     and not public.can_operate_attendance_scope(p_scope_id)
     and not (
       p_event_id is not null
       and public.can_manage_buklod_attendance_event(p_event_id)
     )
     and not (
       v_title is not null
       and exists (
         select 1
         from public.attendance_events e
         where e.scope_id = p_scope_id
           and lower(btrim(e.title)) = lower(v_title)
           and public.can_manage_buklod_attendance_event(e.id)
       )
     ) then
    raise exception 'Attendance report access required';
  end if;

  return query
  with unified as (
    select
      ('event:' || e.id::text || ':' || r.user_id::text) as row_id,
      'event'::text as row_source,
      e.scope_id as row_scope_id,
      r.user_id as row_user_id,
      r.full_name as row_full_name,
      (r.checked_in_at at time zone v_tz)::date as row_local_date,
      e.id as row_event_id,
      e.title::text as row_event_title,
      r.status as row_status,
      r.method as row_method,
      (r.method in ('qr','face','device_biometric','location','home_checkin')) as row_verified,
      r.checked_in_at as row_checked_in_at
    from public.attendance_events e
    cross join lateral private.buklod_reconciled_attendance_rows_v1(e.id) r
    where e.scope_id = p_scope_id
      and (p_event_id is null or e.id=p_event_id)
      and (v_title is null or lower(btrim(e.title))=lower(v_title))
      and (public.buklod_is_scope_admin(p_scope_id) or public.can_operate_attendance_scope(p_scope_id) or public.can_manage_buklod_attendance_event(e.id))
      and (r.checked_in_at at time zone v_tz)::date between p_date_from and p_date_to

    union all

    select
      ('cluster:' || ca.id::text) as row_id,
      'cluster_daily'::text as row_source,
      ca.scope_id as row_scope_id,
      ca.user_id as row_user_id,
      coalesce(p.full_name, 'BUKLOD Member')::text as row_full_name,
      ca.checkin_date as row_local_date,
      null::uuid as row_event_id,
      'Daily cluster check-in'::text as row_event_title,
      'present'::text as row_status,
      'cluster_self'::text as row_method,
      false as row_verified,
      ca.checked_in_at as row_checked_in_at
    from public.buklod_cluster_attendance ca
    left join public.profiles p
      on p.id = ca.user_id
    where ca.scope_id = p_scope_id
      and v_scope_type = 'CLUSTER'
      and p_event_id is null
      and v_title is null
      and ca.checkin_date between p_date_from and p_date_to
      and not exists (select 1 from public.attendance_events ce cross join lateral private.buklod_reconciled_attendance_rows_v1(ce.id) cr where ce.id=ca.event_id and ce.scope_id=ca.scope_id and cr.user_id=ca.user_id)
  ),
  filtered as (
    select *
    from unified u
    where (p_member_id is null or u.row_user_id = p_member_id)
      and (p_status is null or lower(u.row_status) = lower(p_status))
      and (p_method is null or lower(u.row_method) = lower(p_method))
      and (p_verified is null or u.row_verified = p_verified)
  ),
  deduped as (
    select distinct on (f.row_id)
      f.*
    from filtered f
    order by f.row_id, f.row_checked_in_at desc
  ),
  counted as (
    select count(*)::bigint as cnt
    from deduped
  )
  select
    d.row_id,
    d.row_source,
    d.row_scope_id,
    d.row_user_id,
    d.row_full_name,
    d.row_local_date,
    d.row_event_id,
    d.row_event_title,
    d.row_status,
    d.row_method,
    d.row_verified,
    d.row_checked_in_at,
    c.cnt
  from deduped d
  cross join counted c
  order by d.row_checked_in_at desc, d.row_id asc
  limit p_limit
  offset p_offset;
end;
$function$;
