-- Snapshot foundation only. Does not authorize retirement or certify XLSX delivery.
-- Preserve inactive enrollments and persisted final grades, not just active roster summaries.
create table public.buklod_classroom_retirement_snapshots (
 id uuid primary key default gen_random_uuid(),
 classroom_id uuid not null references public.buklod_education_classrooms(id) on delete restrict,
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 academic_records jsonb not null
);
create index on public.buklod_classroom_retirement_snapshots(classroom_id,created_at desc);
alter table public.buklod_classroom_retirement_snapshots enable row level security;
revoke all on public.buklod_classroom_retirement_snapshots from public,anon,authenticated;

create function public.buklod_classroom_prepare_academic_snapshot_v1(p_classroom_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_records jsonb; v_at timestamptz; v_sync jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 perform 1 from public.buklod_education_classrooms c
 where c.id=p_classroom_id and c.faculty_user_id=auth.uid() and c.status='ACTIVE' for update;
 if not found then raise exception 'Active classroom ownership required'; end if;
 -- Resolve the later migration's refresh function at invocation, after all DEV migrations.
 v_sync:=public.buklod_classroom_refresh_mapped_records_v1(p_classroom_id);
 if (v_sync->>'complete') is distinct from 'true' then
 raise exception 'Academic sources have unresolved synchronization errors'; end if;
 -- One SQL statement ensures a single MVCC snapshot for the included records.
 select jsonb_build_object(
 'coverage','academic_snapshot_candidate_not_retirement_certificate',
 'classroom', (select to_jsonb(c) from public.buklod_education_classrooms c where c.id=p_classroom_id),
 'enrollments',(select coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]'::jsonb) from public.buklod_education_enrollments e where e.classroom_id=p_classroom_id),
 'attendance_sessions',(select coalesce(jsonb_agg(to_jsonb(s) order by s.id),'[]'::jsonb) from public.buklod_education_attendance_sessions s where s.classroom_id=p_classroom_id),
 'attendance_logs',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'session_id',a.session_id,'student_user_id',a.student_user_id,'time_in',a.time_in,'time_out',a.time_out,'status',a.status) order by a.id),'[]'::jsonb) from public.buklod_education_attendance_log a join public.buklod_education_attendance_sessions s on s.id=a.session_id where s.classroom_id=p_classroom_id),
 'grade_items',(select coalesce(jsonb_agg(to_jsonb(i) order by i.id),'[]'::jsonb) from public.buklod_education_grade_items i where i.classroom_id=p_classroom_id),
 'grades',(select coalesce(jsonb_agg(to_jsonb(g) order by g.grade_item_id,g.student_user_id),'[]'::jsonb) from public.buklod_education_grades g where g.classroom_id=p_classroom_id),
 'categories',(select coalesce(jsonb_agg(to_jsonb(g) order by g.id),'[]'::jsonb) from public.buklod_education_grade_categories g where g.classroom_id=p_classroom_id),
 'final_grades',(select coalesce(jsonb_agg(to_jsonb(f) order by f.student_user_id),'[]'::jsonb) from public.buklod_education_final_grades f where f.classroom_id=p_classroom_id),
 'cluster_link',(select to_jsonb(l) from public.buklod_classroom_cluster_links l where l.classroom_id=p_classroom_id)
 ) into v_records;
 insert into public.buklod_classroom_retirement_snapshots(classroom_id,created_by,academic_records)
 values(p_classroom_id,auth.uid(),v_records) returning id,created_at into v_id,v_at;
 return jsonb_build_object('snapshot_id',v_id,'created_at',v_at,'retirement_allowed',false);
end; $$;
revoke all on function public.buklod_classroom_prepare_academic_snapshot_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_classroom_prepare_academic_snapshot_v1(uuid) to authenticated;
