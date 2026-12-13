-- DEV: retain explicitly authorized mappings for repeat reconciliation.
-- Refresh runs as the actual authenticated faculty, never impersonates an owner.
create table public.buklod_classroom_attendance_mappings (
 classroom_id uuid not null references public.buklod_education_classrooms(id) on delete restrict,
 event_id uuid not null references public.attendance_events(id) on delete restrict,
 category_id uuid not null references public.buklod_education_grade_categories(id) on delete restrict,
 present_score numeric not null, late_score numeric not null, absent_score numeric not null, excused_score numeric,
 primary key(classroom_id,event_id)
);
create table public.buklod_classroom_quiz_mappings (
 classroom_id uuid not null references public.buklod_education_classrooms(id) on delete restrict,
 exam_id uuid not null references public.buklod_quiz_exams(id) on delete restrict,
 section_id uuid not null references public.buklod_quiz_sections(id) on delete restrict,
 category_id uuid not null references public.buklod_education_grade_categories(id) on delete restrict,
 primary key(classroom_id,exam_id,section_id)
);
alter table public.buklod_classroom_attendance_mappings enable row level security;
alter table public.buklod_classroom_quiz_mappings enable row level security;
revoke all on public.buklod_classroom_attendance_mappings,public.buklod_classroom_quiz_mappings from public,anon,authenticated;

create function public.buklod_classroom_register_attendance_mapping_v1(
 p_classroom_id uuid,p_event_id uuid,p_category_id uuid,p_present numeric,p_late numeric,p_absent numeric,p_excused numeric default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 result:=public.buklod_classroom_sync_cluster_event_v1(p_classroom_id,p_event_id,p_category_id,p_present,p_late,p_absent,p_excused);
 insert into public.buklod_classroom_attendance_mappings values(p_classroom_id,p_event_id,p_category_id,p_present,p_late,p_absent,p_excused)
 on conflict(classroom_id,event_id) do update set present_score=excluded.present_score,late_score=excluded.late_score,absent_score=excluded.absent_score,excused_score=excluded.excused_score;
 return result;
end; $$;

create function public.buklod_classroom_register_quiz_mapping_v1(p_classroom_id uuid,p_exam_id uuid,p_section_id uuid,p_category_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 result:=public.buklod_classroom_sync_released_quiz_v1(p_classroom_id,p_exam_id,p_section_id,p_category_id);
 insert into public.buklod_classroom_quiz_mappings values(p_classroom_id,p_exam_id,p_section_id,p_category_id)
 on conflict(classroom_id,exam_id,section_id) do nothing;
 return result;
end; $$;

create function private.buklod_classroom_refresh_mapped_records_v1(actor uuid,p_classroom_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a record; q record; n integer:=0; failures jsonb:='[]'::jsonb;
begin
 if actor is null then raise exception 'Authentication required'; end if;
 perform 1 from public.buklod_education_classrooms c where c.id=p_classroom_id and c.faculty_user_id=actor and c.status='ACTIVE' for update;
 if not found then raise exception 'Active classroom ownership required'; end if;
 -- A faculty opt-in applies a single default to all eligible closed events.
 -- Explicit event mappings always take precedence.
 insert into public.buklod_classroom_attendance_mappings
 select d.classroom_id,e.id,d.category_id,d.present_score,d.late_score,d.absent_score,d.excused_score
 from public.buklod_classroom_attendance_defaults d
 join public.buklod_classroom_cluster_links l using(classroom_id)
 join public.attendance_events e on e.scope_id=l.scope_id
 where d.classroom_id=p_classroom_id and greatest(e.attendance_close_at,e.ends_at)<=now()
 and private.buklod_classroom_event_allowed_v1(actor,p_classroom_id,e.id)
 on conflict do nothing;
 for a in select * from public.buklod_classroom_attendance_mappings where classroom_id=p_classroom_id order by event_id loop
 begin
 perform private.buklod_classroom_sync_cluster_event_v1(actor,a.classroom_id,a.event_id,a.category_id,a.present_score,a.late_score,a.absent_score,a.excused_score);
 n:=n+1;
 exception when others then failures:=failures||jsonb_build_array(jsonb_build_object('event_id',a.event_id,'code',sqlstate)); end;
 end loop;
 for q in select * from public.buklod_classroom_quiz_mappings where classroom_id=p_classroom_id order by exam_id,section_id loop
 begin
 perform private.buklod_classroom_sync_released_quiz_v1(actor,q.classroom_id,q.exam_id,q.section_id,q.category_id);
 n:=n+1;
 exception when others then failures:=failures||jsonb_build_array(jsonb_build_object('exam_id',q.exam_id,'section_id',q.section_id,'code',sqlstate)); end;
 end loop;
 return jsonb_build_object('synced_mappings',n,'failures',failures,'complete',jsonb_array_length(failures)=0);
end; $$;
revoke all on function private.buklod_classroom_refresh_mapped_records_v1(uuid,uuid) from public,anon,authenticated,service_role;
create function public.buklod_classroom_refresh_mapped_records_v1(p_classroom_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 return private.buklod_classroom_refresh_mapped_records_v1(auth.uid(),p_classroom_id);
end; $$;
revoke all on function public.buklod_classroom_register_attendance_mapping_v1(uuid,uuid,uuid,numeric,numeric,numeric,numeric),public.buklod_classroom_register_quiz_mapping_v1(uuid,uuid,uuid,uuid),public.buklod_classroom_refresh_mapped_records_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_classroom_register_attendance_mapping_v1(uuid,uuid,uuid,numeric,numeric,numeric,numeric),public.buklod_classroom_register_quiz_mapping_v1(uuid,uuid,uuid,uuid),public.buklod_classroom_refresh_mapped_records_v1(uuid) to authenticated;

-- Faculty-visible source catalog, bounded and scoped; no student data returned.
create function public.buklod_classroom_source_catalog_v1(p_classroom_id uuid,p_search text default '')
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a jsonb; q jsonb; needle text:=left(coalesce(p_search,''),100);
begin
 if auth.uid() is null or not exists(select 1 from public.buklod_education_classrooms c where c.id=p_classroom_id and c.faculty_user_id=auth.uid() and c.status='ACTIVE') then
 raise exception 'Active classroom ownership required'; end if;
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) into a from (
 select e.id,e.title,e.starts_at, m.category_id,m.present_score,m.late_score,m.absent_score,m.excused_score
 from public.attendance_events e join public.buklod_classroom_cluster_links l on l.scope_id=e.scope_id
 left join public.buklod_classroom_attendance_mappings m on m.classroom_id=l.classroom_id and m.event_id=e.id
 where l.classroom_id=p_classroom_id and private.buklod_classroom_event_allowed_v1(auth.uid(),p_classroom_id,e.id)
 and coalesce(e.attendance_close_at,e.ends_at) is not null and greatest(e.attendance_close_at,e.ends_at)<=now()
 and strpos(lower(coalesce(e.title,'')),lower(needle))>0
 order by e.starts_at desc,e.id limit 100) x;
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) into q from (
 select e.id as exam_id,e.title,s.id as section_id,s.name as section_name,m.category_id
 from public.buklod_quiz_exams e join public.buklod_quiz_sections s on s.exam_id=e.id
 left join public.buklod_classroom_quiz_mappings m on m.classroom_id=p_classroom_id and m.exam_id=e.id and m.section_id=s.id
 where e.owner_user_id=auth.uid() and coalesce(public.buklod_quiz_is_examiner(auth.uid()),false)
 and strpos(lower(coalesce(e.title,'')||' '||coalesce(s.name,'')),lower(needle))>0
 order by e.title,s.name,s.id limit 100) x;
 return jsonb_build_object('attendance',a,'quiz',q);
end; $$;
revoke all on function public.buklod_classroom_source_catalog_v1(uuid,text) from public,anon,authenticated;
grant execute on function public.buklod_classroom_source_catalog_v1(uuid,text) to authenticated;

create table public.buklod_classroom_attendance_defaults (
 classroom_id uuid primary key references public.buklod_classroom_cluster_links(classroom_id),
 category_id uuid not null references public.buklod_education_grade_categories(id),
 present_score numeric not null, late_score numeric not null, absent_score numeric not null, excused_score numeric,
 check (100>=present_score and present_score>=late_score and late_score>=absent_score and absent_score>=0),
 check (excused_score between 0 and 100)
);
alter table public.buklod_classroom_attendance_defaults enable row level security;
revoke all on public.buklod_classroom_attendance_defaults from public,anon,authenticated;

create function public.buklod_classroom_auto_attendance_v1(p_classroom_id uuid,p_category_id uuid,
 p_present numeric,p_late numeric,p_absent numeric,p_excused numeric)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.buklod_education_classrooms c join public.buklod_classroom_cluster_links l on l.classroom_id=c.id
 join public.buklod_scope_role_assignments r on r.scope_id=l.scope_id and r.user_id=c.faculty_user_id
 where c.id=p_classroom_id and c.status='ACTIVE' and c.faculty_user_id=auth.uid()
 and r.role_key='ADMIN' and r.status='ACTIVE' and r.revoked_at is null for update of c;
 if not found then raise exception 'Active linked classroom and Cluster admin required'; end if;
 if p_category_id is null then
   delete from public.buklod_classroom_attendance_defaults where classroom_id=p_classroom_id;
   return jsonb_build_object('enabled',false);
 end if;
 if not exists(select from public.buklod_education_grade_categories where classroom_id=p_classroom_id
 and id=p_category_id and category_type='ATTENDANCE') then raise exception 'Attendance category required'; end if;
 insert into public.buklod_classroom_attendance_defaults values(p_classroom_id,p_category_id,p_present,p_late,p_absent,p_excused)
 on conflict(classroom_id) do update set category_id=excluded.category_id,present_score=excluded.present_score,
 late_score=excluded.late_score,absent_score=excluded.absent_score,excused_score=excluded.excused_score;
 return public.buklod_classroom_refresh_mapped_records_v1(p_classroom_id);
end; $$;
revoke all on function public.buklod_classroom_auto_attendance_v1(uuid,uuid,numeric,numeric,numeric,numeric) from public,anon;
grant execute on function public.buklod_classroom_auto_attendance_v1(uuid,uuid,numeric,numeric,numeric,numeric) to authenticated;

-- Recheck ownership and permissions on every pass, including time-only event closures.
create function private.buklod_classroom_tick_v1() returns void language plpgsql set search_path='' as $$
declare c record; result jsonb;
begin
 for c in select id,faculty_user_id from public.buklod_education_classrooms where status='ACTIVE' and id in (
 select classroom_id from public.buklod_classroom_attendance_defaults union
 select classroom_id from public.buklod_classroom_attendance_mappings union
 select classroom_id from public.buklod_classroom_quiz_mappings) order by id loop
 begin
   if not exists(select from public.buklod_education_classrooms where id=c.id for update skip locked) then continue; end if;
   result:=private.buklod_classroom_refresh_mapped_records_v1(c.faculty_user_id,c.id);
   if result->>'complete'<>'true' then raise warning 'Classroom % has unresolved mappings',c.id; end if;
 exception when others then raise warning 'Classroom % sync failed (%)',c.id,sqlstate;
 end;
 end loop;
end; $$;
revoke all on function private.buklod_classroom_tick_v1() from public,anon,authenticated,service_role;
select cron.schedule('buklod-classroom-sync-v1','*/5 * * * *','select private.buklod_classroom_tick_v1()');
