-- Only the authenticated export worker can deposit an actual workbook.
create table private.buklod_classroom_archives (
 classroom_id uuid primary key references public.buklod_education_classrooms(id),
 snapshot_id uuid unique not null references public.buklod_classroom_retirement_snapshots(id),
 workbook bytea not null check (octet_length(workbook)>100 and substring(workbook,1,4)=decode('504b0304','hex')),
 archived_at timestamptz not null default now()
);
revoke all on private.buklod_classroom_archives from public,anon,authenticated,service_role;

create function private.buklod_guard_classroom() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op<>'INSERT' and (old.status='ARCHIVED' or old.archived_at is not null) then
   raise exception 'Read-only classroom' using errcode='42501';
 end if;
 if tg_op='DELETE' or (tg_op='UPDATE' and old.id<>new.id) then
   raise exception 'Retire classroom through verified export' using errcode='42501';
 end if;
 if (new.status='ARCHIVED' or new.archived_at is not null or new.archived_by is not null
     or (tg_op='UPDATE' and old.status='ACTIVE' and (new.status='CLOSED' or new.closed_at is not null)))
 and not exists(select from private.buklod_classroom_archives where classroom_id=new.id) then
   raise exception 'Verified workbook required' using errcode='42501';
 end if;
 return new;
end; $$;
create trigger classroom_archive_guard before insert or update or delete on public.buklod_education_classrooms
for each row execute function private.buklod_guard_classroom();

-- Serialize writes against retirement, including moves out of an archived class.
create function private.buklod_guard_academic_row() returns trigger
language plpgsql security definer set search_path='' as $$
declare row_data jsonb; cid uuid; frozen boolean;
begin
 foreach row_data in array array[to_jsonb(old),to_jsonb(new)] loop
   if row_data is null then continue; end if;
   if tg_nargs=0 then cid:=(row_data->>'classroom_id')::uuid;
   else
     execute format('select classroom_id from public.%I where id=$1',tg_argv[0])
       into cid using (row_data->>tg_argv[1])::uuid;
   end if;
   if cid is null then continue; end if;
   select status='ARCHIVED' or archived_at is not null into frozen
     from public.buklod_education_classrooms where id=cid for share;
   if frozen then raise exception 'Read-only classroom' using errcode='42501'; end if;
 end loop;
 if tg_op='DELETE' then return old; end if;
 return new;
end; $$;
revoke all on function private.buklod_guard_academic_row(),private.buklod_guard_classroom() from public,anon,authenticated;

do $$
declare t text; rel record;
begin
 for t in select c.relname from pg_class c join pg_attribute a on a.attrelid=c.oid
 where c.relnamespace='public'::regnamespace and c.relkind='r' and a.attname='classroom_id'
 and (c.relname ~ '^buklod_education_' or c.relname in ('buklod_classroom_cluster_links',
 'buklod_classroom_attendance_defaults','buklod_classroom_attendance_mappings','buklod_classroom_quiz_mappings')) loop
 execute format('create trigger classroom_read_only before insert or update or delete on public.%I
 for each row execute function private.buklod_guard_academic_row()',t);
 end loop;
 for rel in select * from (values
 ('attendance_log','attendance_sessions','session_id'),('grade_audit','grades','grade_id'),
 ('final_grade_audit','final_grades','final_grade_id'),('assessment_responses','assessment_attempts','attempt_id'),
 ('exam_events','assessment_attempts','attempt_id'),('grade_scan_pages','grade_scan_jobs','job_id'),
 ('notice_acknowledgments','notices','notice_id'),('classroom_breakout_members','classroom_breakout_rooms','room_id'),
 ('classroom_live_state','classroom_live_sessions','session_id')) as r(child,parent,key) loop
 execute format('create trigger classroom_read_only before insert or update or delete on public.%I
 for each row execute function private.buklod_guard_academic_row(%L,%L)',
 'buklod_education_'||rel.child,'buklod_education_'||rel.parent,rel.key);
 end loop;
end $$;

create function public.buklod_classroom_commit_archive_v1(p_snapshot_id uuid,p_owner uuid,p_workbook text)
returns uuid language plpgsql security definer set search_path='' as $$
declare s public.buklod_classroom_retirement_snapshots; result jsonb;
begin
 select snap.* into strict s from public.buklod_classroom_retirement_snapshots snap
 join public.buklod_education_classrooms c on c.id=snap.classroom_id
 where snap.id=p_snapshot_id and snap.created_by=p_owner and c.faculty_user_id=p_owner
 and c.status='ACTIVE' for update of c;
 result:=private.buklod_classroom_refresh_mapped_records_v1(p_owner,s.classroom_id);
 if result->>'complete' is distinct from 'true' or
 private.buklod_academic_records(s.classroom_id) is distinct from s.academic_records then
   raise exception 'Records changed. Export again.';
 end if;
 insert into private.buklod_classroom_archives(classroom_id,snapshot_id,workbook)
 values(s.classroom_id,s.id,decode(p_workbook,'base64'));
 update public.buklod_education_classrooms set status='ARCHIVED',closed_at=now(),archived_at=now(),archived_by=p_owner
 where id=s.classroom_id;
 return s.id;
end; $$;
revoke all on function public.buklod_classroom_commit_archive_v1(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.buklod_classroom_commit_archive_v1(uuid,uuid,text) to service_role;

create function public.buklod_classroom_archive_v1(p_classroom_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('snapshot_id',a.snapshot_id,'workbook',encode(a.workbook,'base64'))
 from private.buklod_classroom_archives a join public.buklod_education_classrooms c on c.id=a.classroom_id
 where c.id=p_classroom_id and c.faculty_user_id=auth.uid()
$$;
revoke all on function public.buklod_classroom_archive_v1(uuid) from public,anon;
grant execute on function public.buklod_classroom_archive_v1(uuid) to authenticated;
