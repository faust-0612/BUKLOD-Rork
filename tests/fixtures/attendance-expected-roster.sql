-- Run with psql -X -v ON_ERROR_STOP=1 -f against a fresh disposable DB.
\ir genesis-attendance-fixture.sql
create role service_role nologin;
alter table public.attendance_events add column created_by uuid, add column attendance_open_at timestamptz;
\ir ../../scripts/dev-candidates/attendance_expected_roster.sql
begin;
create function pg_temp.fixture_id(n int) returns uuid language sql immutable as
$$ select lpad(n::text,32,'0')::uuid $$;
create function pg_temp.expect_result(event_num int,scope_num int,ids int[],expected text)
returns void language plpgsql as $$
declare actual text := '00000';
begin
  begin
    perform private.confirm_attendance_expected_roster(pg_temp.fixture_id(event_num),
      pg_temp.fixture_id(scope_num),array(select pg_temp.fixture_id(i) from unnest(ids) i));
  exception when others then actual := sqlstate;
  end;
  if actual <> expected then raise exception 'Event %, scope %, expected %, got %',event_num,scope_num,expected,actual; end if;
end;
$$;
insert into public.attendance_events(id,scope_id,starts_at,created_by)
select pg_temp.fixture_id(i),pg_temp.fixture_id(10),now()+interval '1 day',pg_temp.fixture_id(90)
from generate_series(1,5) i;
update public.attendance_events set created_by=pg_temp.fixture_id(91) where id=pg_temp.fixture_id(2);
update public.attendance_events set starts_at=now()-interval '1 day' where id=pg_temp.fixture_id(3);
update public.attendance_events set attendance_open_at=now() where id=pg_temp.fixture_id(4);
insert into private.fixture_admins values (pg_temp.fixture_id(10),pg_temp.fixture_id(90));
insert into public.buklod_scope_memberships values
(pg_temp.fixture_id(10),pg_temp.fixture_id(51),'ACTIVE',null),
(pg_temp.fixture_id(10),pg_temp.fixture_id(52),'ACTIVE',null),
(pg_temp.fixture_id(11),pg_temp.fixture_id(53),'ACTIVE',null),
(pg_temp.fixture_id(10),pg_temp.fixture_id(54),'ACTIVE',now()),
(pg_temp.fixture_id(10),pg_temp.fixture_id(55),'PENDING',null);
select set_config('request.jwt.claim.sub',pg_temp.fixture_id(90)::text,true);
select pg_temp.expect_result(1,10,array[51],'55000');
insert into private.attendance_roster_switch values(true);
select pg_temp.expect_result(1,11,array[51],'42501');
select pg_temp.expect_result(2,10,array[51],'42501');
select pg_temp.expect_result(3,10,array[51],'22023');
select pg_temp.expect_result(4,10,array[51],'22023');
select pg_temp.expect_result(1,10,array[51,53],'22023');
select pg_temp.expect_result(1,10,array[54],'22023');
select pg_temp.expect_result(1,10,array[55],'22023');
select pg_temp.expect_result(1,10,array[]::int[],'22023');
select set_config('request.jwt.claim.sub',pg_temp.fixture_id(91)::text,true);
select pg_temp.expect_result(2,10,array[51],'42501');
select set_config('request.jwt.claim.sub','',true);
select pg_temp.expect_result(1,10,array[51],'42501');
select set_config('request.jwt.claim.sub',pg_temp.fixture_id(90)::text,true);
select pg_temp.expect_result(1,10,array[52,51,51],'00000');
update public.buklod_scope_memberships set left_at=now() where user_id=pg_temp.fixture_id(51);
select pg_temp.expect_result(1,10,array[51,52],'00000');
select pg_temp.expect_result(1,10,array[52],'22023');
do $$
declare role_name text;
begin
  if (select count(*) from private.attendance_expected_rosters) <> 1 or not exists (
    select from private.attendance_expected_rosters where event_id=pg_temp.fixture_id(1)
    and scope_id=pg_temp.fixture_id(10) and member_ids=array[pg_temp.fixture_id(51),pg_temp.fixture_id(52)]
  ) then raise exception 'Snapshot mismatch'; end if;
  if exists(select from public.attendance_records where event_id in (pg_temp.fixture_id(1),pg_temp.fixture_id(5)))
    or exists(select from public.attendance_person_records where event_id in (pg_temp.fixture_id(1),pg_temp.fixture_id(5)))
    or exists(select from public.buklod_home_event_checkins_r3 where event_id in (pg_temp.fixture_id(1),pg_temp.fixture_id(5)))
  then raise exception 'Unexpected attendance evidence'; end if;
  if not (select bool_and(relrowsecurity) from pg_class where oid in
    ('private.attendance_roster_switch'::regclass,'private.attendance_expected_rosters'::regclass))
  then raise exception 'Candidate tables must keep row security enabled'; end if;
  foreach role_name in array array['authenticated','anon','service_role'] loop
    if has_function_privilege(role_name,'private.confirm_attendance_expected_roster(uuid,uuid,uuid[])','execute')
      or has_table_privilege(role_name,'private.attendance_roster_switch','insert')
      or has_table_privilege(role_name,'private.attendance_expected_rosters','select')
    then raise exception 'Unexpected access for %',role_name; end if;
  end loop;
end;
$$;
rollback;
