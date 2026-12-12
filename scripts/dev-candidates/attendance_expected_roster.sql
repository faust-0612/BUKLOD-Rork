-- Manual DEV candidate. Install only in an isolated database for review.
begin;
create table private.attendance_roster_switch (
  enabled boolean primary key check (enabled)
);
-- An empty switch table disables all confirmations. Only its owner can opt in.
create table private.attendance_expected_rosters (
  event_id uuid primary key,
  scope_id uuid not null,
  starts_at timestamptz not null,
  confirmed_at timestamptz not null check (confirmed_at < starts_at),
  confirmed_by uuid not null,
  member_ids uuid[] not null check (cardinality(member_ids) > 0)
);
alter table private.attendance_roster_switch enable row level security;
alter table private.attendance_expected_rosters enable row level security;
revoke all on private.attendance_roster_switch, private.attendance_expected_rosters
  from public, anon, authenticated, service_role;

create function private.confirm_attendance_expected_roster(
  p_event uuid, p_scope uuid, p_members uuid[]
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid := auth.uid();
  event_row public.attendance_events%rowtype;
  members uuid[];
  previous private.attendance_expected_rosters%rowtype;
  cutoff timestamptz;
  confirmed timestamptz;
begin
  if not exists (select from private.attendance_roster_switch where enabled) then
    raise exception 'Candidate disabled' using errcode='55000';
  end if;
  select * into event_row from public.attendance_events
    where id=p_event and scope_id=p_scope for update;
  if not found or actor is null or event_row.created_by is distinct from actor
    or not coalesce(public.can_manage_buklod_attendance_event(p_event, actor), false) then
    raise exception 'Event confirmation denied' using errcode='42501';
  end if;
  cutoff := least(event_row.starts_at, event_row.attendance_open_at);
  if event_row.starts_at is null or clock_timestamp() >= cutoff then
    raise exception 'Confirmation window closed' using errcode='22023';
  end if;
  select array_agg(distinct id order by id) into members from unnest(p_members) as input(id);
  if members is null or array_position(members,null) is not null then
    raise exception 'Select existing members' using errcode='22023';
  end if;
  select * into previous from private.attendance_expected_rosters where event_id=p_event;
  if found then
    if previous.scope_id=p_scope and previous.starts_at=event_row.starts_at
      and previous.confirmed_by=actor and previous.member_ids=members then return; end if;
    raise exception 'Event snapshot already confirmed' using errcode='22023';
  end if;
  if exists (
    select from unnest(members) as selected(id) where not exists (
      select from public.buklod_scope_memberships m where m.scope_id=p_scope
        and m.user_id=selected.id and m.membership_status='ACTIVE' and m.left_at is null
      for share
    )
  ) then raise exception 'Ineligible member selection' using errcode='22023'; end if;
  confirmed := clock_timestamp();
  if confirmed >= cutoff then
    raise exception 'Confirmation window closed' using errcode='22023';
  end if;
  insert into private.attendance_expected_rosters
    (event_id,scope_id,starts_at,confirmed_at,confirmed_by,member_ids)
    values (event_row.id,event_row.scope_id,event_row.starts_at,confirmed,actor,members);
end;
$$;
revoke all on function private.confirm_attendance_expected_roster(uuid,uuid,uuid[])
  from public, anon, authenticated, service_role;
commit;
