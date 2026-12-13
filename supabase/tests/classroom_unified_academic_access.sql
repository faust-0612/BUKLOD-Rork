begin;
set local statement_timeout='15s';
do $$
declare sig text;
begin
 foreach sig in array array[
 'public.buklod_classroom_link_cluster_v1(uuid,uuid)',
 'public.buklod_classroom_sync_cluster_event_v1(uuid,uuid,uuid,numeric,numeric,numeric,numeric)',
 'public.buklod_classroom_sync_released_quiz_v1(uuid,uuid,uuid,uuid)',
 'public.buklod_classroom_prepare_academic_snapshot_v1(uuid)',
 'public.buklod_classroom_read_academic_snapshot_v1(uuid)'] loop
 if has_function_privilege('anon',sig,'EXECUTE') or not has_function_privilege('authenticated',sig,'EXECUTE') then
 raise exception 'Incorrect RPC privilege: %',sig; end if;
 end loop;
 if has_table_privilege('authenticated','public.buklod_classroom_retirement_snapshots','SELECT') or
 has_table_privilege('authenticated','public.buklod_classroom_retirement_snapshots','UPDATE') or
 has_table_privilege('authenticated','public.buklod_classroom_cluster_links','INSERT') then
 raise exception 'Direct academic snapshot/link access exposed'; end if;
end $$;
-- The owner is supplied only by trusted callers, never by a client RPC.
-- Run without a JWT, just like the scheduler. Existing linked rows are read
-- only. An isolated fixture with two organizers exercises the positive case.
do $$
declare
 sig constant text:='private.buklod_classroom_event_allowed_v1(uuid,uuid,uuid)';
 sample record;
begin
 if auth.uid() is not null then raise exception 'Expected a background session'; end if;
 if has_function_privilege('anon',sig,'EXECUTE')
 or has_function_privilege('authenticated',sig,'EXECUTE')
 or has_function_privilege('service_role',sig,'EXECUTE') then
   raise exception 'Owner parameter exposed';
 end if;
 if private.buklod_classroom_event_allowed_v1(null,gen_random_uuid(),gen_random_uuid()) then
   raise exception 'Missing owner accepted';
 end if;
 select c.faculty_user_id as owner_id,c.id as classroom_id,e.id as event_id,e.created_by
 into sample
 from public.buklod_classroom_cluster_links l
 join public.buklod_education_classrooms c on c.id=l.classroom_id and c.status='ACTIVE'
 join public.buklod_scopes s on s.id=l.scope_id and s.scope_type='CLUSTER' and s.status='ACTIVE'
 join public.buklod_scope_memberships m on m.scope_id=s.id and m.user_id=c.faculty_user_id
 join public.buklod_scope_role_assignments r on r.scope_id=s.id and r.user_id=m.user_id
 join public.attendance_events e on e.scope_id=s.id and e.created_by<>c.faculty_user_id
 where m.membership_status='ACTIVE' and m.left_at is null and r.role_key='ADMIN'
 and r.status='ACTIVE' and r.revoked_at is null limit 1;
 if found then
   if not private.buklod_classroom_event_allowed_v1(sample.owner_id,sample.classroom_id,sample.event_id)
   or private.buklod_classroom_event_allowed_v1(sample.created_by,sample.classroom_id,sample.event_id) then
     raise exception 'Cross-organizer owner boundary failed';
   end if;
 else
   raise notice 'No cross-organizer fixture available for positive check';
 end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000099',true);
do $$
declare missing uuid:='00000000-0000-4000-8000-000000000098';
begin
 begin
 perform public.buklod_classroom_read_academic_snapshot_v1(missing);
 raise exception 'Unexpected success';
 exception when insufficient_privilege then null; end;
 begin
 perform public.buklod_classroom_prepare_academic_snapshot_v1(missing);
 raise exception 'Unexpected success';
 exception when raise_exception then
 if sqlerrm <> 'Active classroom ownership required' then raise; end if;
 end;
 begin
 perform public.buklod_classroom_link_cluster_v1(missing,missing);
 raise exception 'Unexpected success';
 exception when raise_exception then
 if sqlerrm <> 'Active classroom ownership required' then raise; end if;
 end;
end $$;
reset role;
do $$
declare sig text;
begin
 foreach sig in array array[
 'private.buklod_classroom_tick_v1()',
 'private.buklod_academic_records(uuid)',
 'private.buklod_classroom_refresh_mapped_records_v1(uuid,uuid)',
 'public.buklod_classroom_commit_archive_v1(uuid,uuid,text)'] loop
 if has_function_privilege('anon',sig,'execute') or has_function_privilege('authenticated',sig,'execute')
 then raise exception 'Privileged operation exposed %',sig; end if;
 end loop;
 if not has_function_privilege('service_role','public.buklod_classroom_commit_archive_v1(uuid,uuid,text)','execute')
 or has_table_privilege('authenticated','private.buklod_classroom_archives','SELECT')
 then raise exception 'Archive privilege boundary invalid'; end if;
 if exists(select from pg_class c join pg_attribute a on a.attrelid=c.oid
 where c.relnamespace='public'::regnamespace and c.relkind='r' and c.relname ~ '^buklod_education_'
 and a.attname='classroom_id' and not exists(select from pg_trigger where tgrelid=c.oid
 and tgname='classroom_read_only' and tgenabled='O')) then raise exception 'Missing archive guard'; end if;
end $$;
-- Exercise the real guard without touching any deployed classroom.
create temporary table archive_test (like public.buklod_education_classrooms);
create trigger archive_test_guard before insert or update or delete on archive_test
for each row execute function private.buklod_guard_classroom();
do $$
begin
 begin
 insert into archive_test(id,status) values(gen_random_uuid(),'ARCHIVED');
 raise exception 'Direct archive accepted';
 exception when insufficient_privilege then null; end;
end $$;
rollback;
