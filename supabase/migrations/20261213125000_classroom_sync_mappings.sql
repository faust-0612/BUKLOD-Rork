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

create function public.buklod_classroom_refresh_mapped_records_v1(p_classroom_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a record; q record; n integer:=0; failures jsonb:='[]'::jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 perform 1 from public.buklod_education_classrooms c where c.id=p_classroom_id and c.faculty_user_id=auth.uid() and c.status='ACTIVE' for update;
 if not found then raise exception 'Active classroom ownership required'; end if;
 for a in select * from public.buklod_classroom_attendance_mappings where classroom_id=p_classroom_id order by event_id loop
 begin
 perform public.buklod_classroom_sync_cluster_event_v1(a.classroom_id,a.event_id,a.category_id,a.present_score,a.late_score,a.absent_score,a.excused_score);
 n:=n+1;
 exception when others then failures:=failures||jsonb_build_array(jsonb_build_object('event_id',a.event_id,'code',sqlstate)); end;
 end loop;
 for q in select * from public.buklod_classroom_quiz_mappings where classroom_id=p_classroom_id order by exam_id,section_id loop
 begin
 perform public.buklod_classroom_sync_released_quiz_v1(q.classroom_id,q.exam_id,q.section_id,q.category_id);
 n:=n+1;
 exception when others then failures:=failures||jsonb_build_array(jsonb_build_object('exam_id',q.exam_id,'section_id',q.section_id,'code',sqlstate)); end;
 end loop;
 return jsonb_build_object('synced_mappings',n,'failures',failures,'complete',jsonb_array_length(failures)=0);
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
 where l.classroom_id=p_classroom_id and coalesce(public.can_manage_buklod_attendance_event(e.id,auth.uid()),false)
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
