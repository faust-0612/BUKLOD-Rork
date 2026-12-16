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

create function private.buklod_academic_records(p_classroom_id uuid)
returns jsonb language plpgsql stable set search_path='' as $$
begin
 return (
 -- One SQL statement ensures a single MVCC snapshot for the included records.
 select jsonb_build_object(
 'coverage','academic_snapshot_candidate_not_retirement_certificate',
 'classroom', (select to_jsonb(c) from public.buklod_education_classrooms c where c.id=p_classroom_id),
 'summary',(select coalesce(jsonb_agg(jsonb_build_object('student_user_id',e.student_user_id,'roster_member_id',e.roster_member_id,
 'student',coalesce(e.official_name,r.official_name,p.full_name),'enrollment',e.status,'computed_grade',f.computed_grade,
 'raw_percentage',f.raw_percentage,'transmuted_grade',f.transmuted_grade,'final_status',f.status) order by e.id,f.id),'[]'::jsonb)
 from public.buklod_education_enrollments e left join public.profiles p on p.id=e.student_user_id
 left join public.buklod_education_roster_members r on r.id=e.roster_member_id and r.classroom_id=e.classroom_id
 left join public.buklod_education_final_grades f on f.classroom_id=e.classroom_id and
 (f.student_user_id=e.student_user_id or (e.student_user_id is null and e.roster_member_id=f.roster_member_id))
 where e.classroom_id=p_classroom_id),
 'enrollments',(select coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]'::jsonb) from public.buklod_education_enrollments e where e.classroom_id=p_classroom_id),
 'attendance_sessions',(select coalesce(jsonb_agg((to_jsonb(s)-'latitude'-'longitude') order by s.id),'[]'::jsonb) from public.buklod_education_attendance_sessions s where s.classroom_id=p_classroom_id),
 'attendance_logs',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'session_id',a.session_id,'student_user_id',a.student_user_id,'roster_member_id',a.roster_member_id,'time_in',a.time_in,'time_out',a.time_out,'status',a.status) order by a.id),'[]'::jsonb) from public.buklod_education_attendance_log a join public.buklod_education_attendance_sessions s on s.id=a.session_id where s.classroom_id=p_classroom_id),
 'grade_items',(select coalesce(jsonb_agg(to_jsonb(i) order by i.id),'[]'::jsonb) from public.buklod_education_grade_items i where i.classroom_id=p_classroom_id),
 'grades',(select coalesce(jsonb_agg(to_jsonb(g) order by g.grade_item_id,g.student_user_id,g.id),'[]'::jsonb) from public.buklod_education_grades g where g.classroom_id=p_classroom_id),
 'categories',(select coalesce(jsonb_agg(to_jsonb(g) order by g.id),'[]'::jsonb) from public.buklod_education_grade_categories g where g.classroom_id=p_classroom_id),
 'final_grades',(select coalesce(jsonb_agg(to_jsonb(f) order by f.student_user_id,f.id),'[]'::jsonb) from public.buklod_education_final_grades f where f.classroom_id=p_classroom_id),
 'roster_members',(select coalesce(jsonb_agg(to_jsonb(x)-'official_email'-'candidate_user_id'-'normalized_name'-'canonical_key' order by x.id),'[]'::jsonb) from public.buklod_education_roster_members x where x.classroom_id=p_classroom_id),
 'grade_adjustments',(select coalesce(jsonb_agg(to_jsonb(x)-'evidence' order by x.id),'[]'::jsonb) from public.buklod_education_grade_adjustments x where x.classroom_id=p_classroom_id),
 'registrar_submissions',(select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]'::jsonb) from public.buklod_education_registrar_submissions x where x.classroom_id=p_classroom_id),
 'grading_schemes',(select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]'::jsonb) from public.buklod_education_grading_schemes x where x.classroom_id=p_classroom_id),
 'assessments',(select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]'::jsonb) from public.buklod_education_assessments x where x.classroom_id=p_classroom_id),
 'assessment_attempts',(select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]'::jsonb) from public.buklod_education_assessment_attempts x where x.classroom_id=p_classroom_id),
 'classroom_assignments',(select coalesce(jsonb_agg(to_jsonb(x)-'auto_grading_config' order by x.id),'[]'::jsonb) from public.buklod_education_classroom_assignments x where x.classroom_id=p_classroom_id),
 'classroom_submissions',(select coalesce(jsonb_agg(to_jsonb(x)-'text_response'-'link_url'-'ai_suggested_feedback' order by x.id),'[]'::jsonb) from public.buklod_education_classroom_submissions x where x.classroom_id=p_classroom_id),
 'classroom_performance',(select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]'::jsonb) from public.buklod_education_classroom_performance x where x.classroom_id=p_classroom_id),
 'group_activities',(select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]'::jsonb) from public.buklod_education_group_activities x where x.classroom_id=p_classroom_id),
 'group_activity_scores',(select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]'::jsonb) from public.buklod_education_group_activity_scores x where x.classroom_id=p_classroom_id),
 'competency_records',(select coalesce(jsonb_agg(to_jsonb(x)-'evidence' order by x.id),'[]'::jsonb) from public.buklod_education_competency_records x where x.classroom_id=p_classroom_id),
 'competencies',(select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]'::jsonb) from public.buklod_education_competencies x where x.classroom_id=p_classroom_id),
 'rle_hours',(select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]'::jsonb) from public.buklod_education_rle_hours x where x.classroom_id=p_classroom_id),
 'module_progress',(select coalesce(jsonb_agg(to_jsonb(x) order by x.module_id,x.student_user_id),'[]'::jsonb) from public.buklod_education_module_progress x where x.classroom_id=p_classroom_id),
 'journals',(select coalesce(jsonb_agg(to_jsonb(x)-'body'-'attachments'-'ai_feedback'-'ai_suggested_score' order by x.id),'[]'::jsonb) from public.buklod_education_journals x where x.classroom_id=p_classroom_id),
 'grade_audit',(select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]'::jsonb) from public.buklod_education_grade_audit x where x.grade_id in (select id from public.buklod_education_grades where classroom_id=p_classroom_id)),
 'final_grade_audit',(select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]'::jsonb) from public.buklod_education_final_grade_audit x where x.final_grade_id in (select id from public.buklod_education_final_grades where classroom_id=p_classroom_id)),
 'attendance_mappings',(select coalesce(jsonb_agg(to_jsonb(x) order by x.event_id),'[]'::jsonb) from public.buklod_classroom_attendance_mappings x where x.classroom_id=p_classroom_id),
 'attendance_defaults',(select coalesce(jsonb_agg(to_jsonb(x) order by x.classroom_id),'[]'::jsonb) from public.buklod_classroom_attendance_defaults x where x.classroom_id=p_classroom_id),
 'quiz_mappings',(select coalesce(jsonb_agg(to_jsonb(x) order by x.section_id),'[]'::jsonb) from public.buklod_classroom_quiz_mappings x where x.classroom_id=p_classroom_id),
 'quiz_results',(select coalesce(jsonb_agg(jsonb_build_object('attempt_id',x.id,'student_user_id',x.student_user_id,'exam_id',x.exam_id,'section_id',x.section_id,'score',x.total_score,'max_score',x.max_score,'released_at',x.released_at) order by x.id),'[]'::jsonb) from public.buklod_quiz_attempts x where x.status='RELEASED' and x.released_at is not null and exists(select from public.buklod_classroom_quiz_mappings m join public.buklod_education_enrollments e using(classroom_id) where m.classroom_id=p_classroom_id and m.exam_id=x.exam_id and m.section_id=x.section_id and e.student_user_id=x.student_user_id)),
 'cluster_attendance',(select coalesce(jsonb_agg(jsonb_build_object('event_id',v.id,'title',v.title,'starts_at',v.starts_at,'student_user_id',r.user_id,'status',r.status,'method',r.method,'checked_in_at',r.checked_in_at) order by v.id,r.user_id),'[]'::jsonb)
 from public.buklod_classroom_attendance_mappings m join public.attendance_events v on v.id=m.event_id
 cross join lateral private.buklod_reconciled_attendance_rows_v1(v.id) r
 join public.buklod_education_enrollments e on e.student_user_id=r.user_id and e.classroom_id=m.classroom_id
 where m.classroom_id=p_classroom_id and exists(select from public.buklod_scope_memberships h where h.user_id=r.user_id and h.scope_id=v.scope_id and h.joined_at<=v.starts_at and (h.left_at is null or h.left_at>v.starts_at))),
 'cluster_link',(select to_jsonb(l) from public.buklod_classroom_cluster_links l where l.classroom_id=p_classroom_id)
 )
);
end; $$;
revoke all on function private.buklod_academic_records(uuid) from public,anon,authenticated,service_role;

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
 v_records:=private.buklod_academic_records(p_classroom_id);
 insert into public.buklod_classroom_retirement_snapshots(classroom_id,created_by,academic_records)
 values(p_classroom_id,auth.uid(),v_records) returning id,created_at into v_id,v_at;
 return jsonb_build_object('snapshot_id',v_id,'created_at',v_at,'retirement_allowed',false);
end; $$;
revoke all on function public.buklod_classroom_prepare_academic_snapshot_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_classroom_prepare_academic_snapshot_v1(uuid) to authenticated;
