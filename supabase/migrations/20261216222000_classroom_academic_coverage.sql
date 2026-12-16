
-- Academic coverage is opt-in on new classes. Legacy records are untouched until explicitly migrated.
alter table public.buklod_education_classrooms
 add column academic_start_date date,
 add column academic_end_date date,
 add column academic_term_cutoffs date[],
 add constraint buklod_classroom_academic_dates_shape_v1 check (
 (academic_start_date is null and academic_end_date is null and academic_term_cutoffs is null)
 or (academic_start_date is not null and academic_end_date is not null
 and academic_term_cutoffs is not null and cardinality(academic_term_cutoffs)=3
 and array_lower(academic_term_cutoffs,1)=1 and array_position(academic_term_cutoffs,null) is null
 and academic_start_date<=academic_term_cutoffs[1] and academic_term_cutoffs[1]<academic_term_cutoffs[2]
 and academic_term_cutoffs[2]<academic_term_cutoffs[3] and academic_term_cutoffs[3]<academic_end_date
 and academic_end_date-academic_start_date between 3 and 549
 and nullif(trim(school_year),'') is not null and nullif(trim(term),'') is not null
 and nullif(trim(section_name),'') is not null));
create unique index buklod_classroom_semester_identity_v1 on public.buklod_education_classrooms
 (faculty_user_id,lower(trim(coalesce(nullif(trim(subject_code),''),name))),lower(trim(section_name)),lower(trim(school_year)),lower(trim(term)),academic_start_date,academic_end_date)
 where academic_start_date is not null;

create function private.buklod_classroom_term_at_v1(p_classroom_id uuid,p_occurred_at timestamptz)
returns text language sql stable security invoker set search_path='' as $$
 select case
  when (p_occurred_at at time zone 'Asia/Manila')::date not between c.academic_start_date and c.academic_end_date then null
  when (p_occurred_at at time zone 'Asia/Manila')::date<=c.academic_term_cutoffs[1] then 'PRELIM'
  when (p_occurred_at at time zone 'Asia/Manila')::date<=c.academic_term_cutoffs[2] then 'MIDTERM'
  when (p_occurred_at at time zone 'Asia/Manila')::date<=c.academic_term_cutoffs[3] then 'SEMIFINALS'
  when (p_occurred_at at time zone 'Asia/Manila')::date<=c.academic_end_date and c.academic_start_date is not null then 'FINALS' end
 from public.buklod_education_classrooms c where c.id=p_classroom_id;
$$;
revoke all on function private.buklod_classroom_term_at_v1(uuid,timestamptz) from public,anon,authenticated,service_role;

create or replace function public.buklod_classroom_link_cluster_v1(p_classroom_id uuid,p_scope_id uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 perform 1 from public.buklod_education_classrooms c
 where c.id=p_classroom_id and c.faculty_user_id=auth.uid() and c.status='ACTIVE' for update;
 if not found then raise exception 'Active classroom ownership required'; end if;
 if not exists(select 1 from public.buklod_scopes s join public.buklod_scope_role_assignments a on a.scope_id=s.id
 join public.buklod_scope_memberships m on m.scope_id=s.id and m.user_id=a.user_id
 where s.id=p_scope_id and s.scope_type='CLUSTER' and s.status='ACTIVE'
 and a.user_id=auth.uid() and a.status='ACTIVE' and a.role_key='ADMIN' and m.membership_status='ACTIVE')
 then raise exception 'Active Cluster admin access required'; end if;
 insert into public.buklod_classroom_cluster_links(classroom_id,scope_id)
 values(p_classroom_id,p_scope_id) on conflict(classroom_id) do nothing;
 if not exists(select 1 from public.buklod_classroom_cluster_links where classroom_id=p_classroom_id and scope_id=p_scope_id)
 then raise exception 'Classroom already linked to a different Cluster'; end if;
 insert into public.buklod_education_enrollments(classroom_id,student_user_id,status)
 select p_classroom_id,m.user_id,'ACTIVE' from public.buklod_scope_memberships m
 where m.scope_id=p_scope_id and m.membership_status='ACTIVE' and m.left_at is null and m.user_id<>auth.uid()
 and exists(select 1 from public.buklod_education_classrooms c where c.id=p_classroom_id and (c.academic_end_date is null or (m.joined_at is not null and (m.joined_at at time zone 'Asia/Manila')::date<=c.academic_end_date)))
 and not exists(select 1 from public.buklod_scope_role_assignments a where a.scope_id=m.scope_id and a.user_id=m.user_id and a.status='ACTIVE' and a.role_key in ('ADMIN','ORG_ADMIN'))
 on conflict(classroom_id,student_user_id) do nothing;
 get diagnostics n=row_count;
 return n;
end; $$;

create or replace function public.buklod_classroom_cluster_enroll_v1()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.membership_status <> 'ACTIVE' or new.left_at is not null then return new; end if;
 insert into public.buklod_education_enrollments(classroom_id,student_user_id,status)
 select c.id,new.user_id,'ACTIVE' from public.buklod_classroom_cluster_links l
 join public.buklod_education_classrooms c on c.id=l.classroom_id
 join public.buklod_scopes s on s.id=l.scope_id
 where l.scope_id=new.scope_id and c.status='ACTIVE' and s.status='ACTIVE'
 and (c.academic_end_date is null or (new.joined_at is not null and (new.joined_at at time zone 'Asia/Manila')::date<=c.academic_end_date and (now() at time zone 'Asia/Manila')::date<=c.academic_end_date))
 and c.faculty_user_id<>new.user_id
 and not exists(select 1 from public.buklod_scope_role_assignments a where a.scope_id=new.scope_id and a.user_id=new.user_id and a.status='ACTIVE' and a.role_key in ('ADMIN','ORG_ADMIN'))
 on conflict(classroom_id,student_user_id) do nothing;
 return new;
end; $$;

-- The only new-class entry point used by the updated faculty client; linking and roster import are atomic.
create function public.buklod_classroom_create_dated_v1(p_name text,p_subject_code text,p_section_name text,
 p_school_year text,p_semester text,p_start_date date,p_end_date date,p_cutoffs date[],p_scope_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result_id uuid;
begin
 if actor is null then raise exception 'Authentication required'; end if;
 if nullif(trim(p_name),'') is null or nullif(trim(p_section_name),'') is null or nullif(trim(p_school_year),'') is null
 or nullif(trim(p_semester),'') is null or p_start_date is null or p_end_date is null or p_scope_id is null
 or p_cutoffs is null or cardinality(p_cutoffs)<>3 then raise exception 'Class, section, school year, coverage, dates, grading cutoffs and Cluster are required'; end if;
 result_id:=public.buklod_education_create_classroom_with_owner_v1(p_name,p_subject_code,p_section_name);
 update public.buklod_education_classrooms set school_year=trim(p_school_year),term=trim(p_semester),
 academic_start_date=p_start_date,academic_end_date=p_end_date,academic_term_cutoffs=p_cutoffs
 where id=result_id;
 perform public.buklod_classroom_link_cluster_v1(result_id,p_scope_id);
 return result_id;
end; $$;
revoke all on function public.buklod_classroom_create_dated_v1(text,text,text,text,text,date,date,date[],uuid) from public,anon,authenticated;
grant execute on function public.buklod_classroom_create_dated_v1(text,text,text,text,text,date,date,date[],uuid) to authenticated;

create or replace function private.buklod_classroom_event_allowed_v1(
 p_actor uuid, p_classroom_id uuid, p_event_id uuid
) returns boolean language sql stable security invoker set search_path='' as $$
 select exists (
   select 1 from public.buklod_education_classrooms c
   join public.buklod_classroom_cluster_links l on l.classroom_id=c.id
   join public.buklod_scopes s on s.id=l.scope_id
   join public.attendance_events e on e.scope_id=s.id and e.id=p_event_id
   join public.buklod_scope_memberships m on m.scope_id=s.id and m.user_id=c.faculty_user_id
   where c.id=p_classroom_id and c.faculty_user_id=p_actor and c.status='ACTIVE'
     and s.scope_type='CLUSTER' and s.status='ACTIVE'
     and (c.academic_start_date is null or (e.starts_at at time zone 'Asia/Manila')::date between c.academic_start_date and c.academic_end_date)
     and m.membership_status='ACTIVE' and m.left_at is null
     and (
       e.created_by=p_actor
       or exists (select 1 from public.attendance_scope_operators o
                  where o.scope_id=s.id and o.user_id=p_actor and o.is_active)
       or exists (select 1 from public.buklod_scope_role_assignments r
                  where r.scope_id=s.id and r.user_id=p_actor
                    and r.status='ACTIVE' and r.revoked_at is null
                    and (upper(r.role_key) in ('ADMIN','CLUSTER_ADMIN','CHURCH_ADMIN','ORG_ADMIN')
                         or r.role_key in ('attendance_admin','sub_org_admin')))
     )
 );
$$;

create or replace function private.buklod_classroom_sync_cluster_event_v1(actor uuid,
 p_classroom_id uuid,p_event_id uuid,p_category_id uuid,
 p_present numeric,p_late numeric,p_absent numeric,p_excused numeric default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare ev record; cat record; item_id uuid; n integer;
begin
 if actor is null then raise exception 'Authentication required'; end if;
 perform 1 from public.buklod_education_classrooms c
 where c.id=p_classroom_id and c.faculty_user_id=actor and c.status='ACTIVE' for update;
 if not found then raise exception 'Active classroom ownership required'; end if;
 select e.id,e.title,e.starts_at,e.ends_at,e.attendance_close_at,e.scope_id into ev
 from public.attendance_events e
 join public.buklod_classroom_cluster_links l on l.scope_id=e.scope_id
 where e.id=p_event_id and l.classroom_id=p_classroom_id;
 if not found or not private.buklod_classroom_event_allowed_v1(actor,p_classroom_id,p_event_id)
 then raise exception 'Linked event access required'; end if;
 if coalesce(ev.attendance_close_at,ev.ends_at) is null
 or greatest(ev.attendance_close_at,ev.ends_at)>now()
 then raise exception 'Attendance event is not closed'; end if;
 if p_present is null or p_late is null or p_absent is null
 or not (p_present between 0 and 100 and p_late between 0 and p_present and p_absent between 0 and p_late)
 or (p_excused is not null and not (p_excused between 0 and 100))
 then raise exception 'Invalid attendance scores'; end if;
 select id,term_key,name into cat from public.buklod_education_grade_categories
 where id=p_category_id and classroom_id=p_classroom_id and category_type='ATTENDANCE';
 if not found then raise exception 'Attendance category required'; end if;
 if exists(select 1 from public.buklod_education_classrooms c where c.id=p_classroom_id and c.academic_start_date is not null) and
 private.buklod_classroom_term_at_v1(p_classroom_id,ev.starts_at) is distinct from cat.term_key then
  raise exception 'Attendance event date does not match grading period'; end if;
 insert into public.buklod_education_grade_items(classroom_id,title,category,points_possible,created_by,category_id,item_type,source_system,source_ref,instructions,term_key)
 values(p_classroom_id,coalesce(ev.title,'Cluster attendance'),cat.name,100,actor,cat.id,'ATTENDANCE','BUKLOD_ATTENDANCE','cluster-event:'||p_event_id::text,'Reconciled Cluster attendance',cat.term_key)
 on conflict(classroom_id,source_system,source_ref) where source_system is not null and source_ref is not null do nothing
 returning id into item_id;
 if item_id is null then
 select id into item_id from public.buklod_education_grade_items
 where classroom_id=p_classroom_id and source_system='BUKLOD_ATTENDANCE' and source_ref='cluster-event:'||p_event_id::text
 and category_id=cat.id and term_key=cat.term_key and points_possible=100;
 if not found then raise exception 'Existing event mapping differs'; end if;
 end if;
 insert into public.buklod_education_grades(classroom_id,grade_item_id,student_user_id,score,status,feedback,updated_by,updated_at)
 select p_classroom_id,item_id,e.student_user_id,
 case lower(r.status) when 'present' then p_present when 'late' then p_late when 'absent' then p_absent when 'excused' then p_excused end,
 'RELEASED','Cluster attendance: '||lower(r.status)||'; method: '||coalesce(r.method,'unknown'),actor,now()
 from public.buklod_education_enrollments e
 join private.buklod_reconciled_attendance_rows_v1(p_event_id) r on r.user_id=e.student_user_id
 where e.classroom_id=p_classroom_id and lower(r.status) in ('present','late','absent','excused')
 and (lower(r.status)<>'excused' or p_excused is not null)
 and exists(select 1 from public.buklod_scope_memberships m where m.scope_id=ev.scope_id and m.user_id=e.student_user_id
 and m.joined_at<=ev.starts_at and (m.left_at is null or m.left_at>ev.starts_at))
 on conflict(grade_item_id,student_user_id) do update set score=excluded.score,feedback=excluded.feedback,updated_by=excluded.updated_by,updated_at=now()
 where public.buklod_education_grades.status='RELEASED'
 and public.buklod_education_grades.feedback like 'Cluster attendance: %'
 and (public.buklod_education_grades.score,public.buklod_education_grades.feedback) is distinct from (excluded.score,excluded.feedback);
 get diagnostics n=row_count;
 return jsonb_build_object('event_id',p_event_id,'grade_item_id',item_id,'changed_grades',n);
end; $$;

create or replace function private.buklod_classroom_sync_released_quiz_v1(actor uuid,
 p_classroom_id uuid,p_exam_id uuid,p_section_id uuid,p_category_id uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare cat record; item_id uuid; n integer;
begin
 if actor is null then raise exception 'Authentication required'; end if;
 perform 1 from public.buklod_education_classrooms c
 where c.id=p_classroom_id and c.faculty_user_id=actor and c.status='ACTIVE' for update;
 if not found then raise exception 'Active classroom ownership required'; end if;
 if not coalesce(public.buklod_quiz_is_examiner(actor),false) or not exists(
 select 1 from public.buklod_quiz_exams e join public.buklod_quiz_sections s on s.exam_id=e.id
 where e.id=p_exam_id and e.owner_user_id=actor and s.id=p_section_id)
 then raise exception 'Exam and section ownership required'; end if;
 select id,term_key,name into cat from public.buklod_education_grade_categories
 where id=p_category_id and classroom_id=p_classroom_id;
 if not found then raise exception 'Classroom grade category required'; end if;
 if exists(select 1 from public.buklod_education_classrooms c where c.id=p_classroom_id and c.academic_start_date is not null) then
  if not exists(select 1 from public.buklod_classroom_cluster_links l join public.buklod_scopes sc on sc.id=l.scope_id
    join public.buklod_education_classrooms c on c.id=l.classroom_id
    join public.buklod_quiz_sections qs on qs.id=p_section_id and qs.exam_id=p_exam_id
    where c.id=p_classroom_id and lower(trim(qs.name)) in (lower(trim(sc.name)),lower(trim(c.section_name))))
  then raise exception 'Quiz section does not match linked classroom roster'; end if;
  if not exists(select 1 from public.buklod_quiz_attempts a join public.buklod_education_enrollments en
      on en.classroom_id=p_classroom_id and en.student_user_id=a.student_user_id
      where a.exam_id=p_exam_id and a.section_id=p_section_id and a.status='RELEASED' and a.released_at is not null)
  then raise exception 'No released dated attempts for the linked roster'; end if;
  if exists(select 1 from public.buklod_quiz_attempts a join public.buklod_education_enrollments en
      on en.classroom_id=p_classroom_id and en.student_user_id=a.student_user_id
      where a.exam_id=p_exam_id and a.section_id=p_section_id and a.status='RELEASED'
      and private.buklod_classroom_term_at_v1(p_classroom_id,coalesce(a.started_at,a.submitted_at)) is distinct from cat.term_key)
  then raise exception 'Quiz occurrence date is missing, outside semester, or spans different grading periods'; end if;
 end if;
 -- Refuse ambiguous retakes until the faculty's attempt-selection policy is known.
 if exists(select 1 from public.buklod_quiz_attempts a
 join public.buklod_education_enrollments e on e.student_user_id=a.student_user_id and e.classroom_id=p_classroom_id
 where a.exam_id=p_exam_id and a.section_id=p_section_id and a.status='RELEASED'
 group by a.student_user_id having count(*)>1)
 then raise exception 'Multiple released attempts require an explicit grading policy'; end if;
 if exists(select 1 from public.buklod_quiz_attempts a
 where a.exam_id=p_exam_id and a.section_id=p_section_id and a.status='RELEASED'
 and (a.max_score is null or a.max_score<=0 or a.total_score is null or a.total_score<0 or a.total_score>a.max_score))
 then raise exception 'Invalid released score'; end if;
 insert into public.buklod_education_grade_items(classroom_id,title,category,points_possible,created_by,category_id,item_type,source_system,source_ref,instructions,term_key)
 values(p_classroom_id,'BUKLOD Quiz '||left(p_exam_id::text,8),cat.name,100,actor,cat.id,'QUIZ','BUKLOD_QUIZ','exam:'||p_exam_id::text||':section:'||p_section_id::text,'Released Quiz percentage; original score retained at source',cat.term_key)
 on conflict(classroom_id,source_system,source_ref) where source_system is not null and source_ref is not null do nothing returning id into item_id;
 if item_id is null then
 select id into item_id from public.buklod_education_grade_items where classroom_id=p_classroom_id and source_system='BUKLOD_QUIZ'
 and source_ref='exam:'||p_exam_id::text||':section:'||p_section_id::text and category_id=cat.id and term_key=cat.term_key and points_possible=100;
 if not found then raise exception 'Existing Quiz mapping differs'; end if;
 end if;
 -- Withdraw only previously imported released scores when the release is revoked.
 update public.buklod_education_grades g set status='DRAFT',updated_by=actor,updated_at=now()
 where g.grade_item_id=item_id and g.status='RELEASED' and g.feedback like 'Released Quiz attempt: %'
 and not exists(select from public.buklod_quiz_attempts a where a.exam_id=p_exam_id and a.section_id=p_section_id
 and a.student_user_id=g.student_user_id and a.status='RELEASED' and a.released_at is not null);
 insert into public.buklod_education_grades(classroom_id,grade_item_id,student_user_id,score,status,feedback,updated_by,updated_at)
 select p_classroom_id,item_id,a.student_user_id,round(100*a.total_score::numeric/a.max_score,2),'RELEASED',
 'Released Quiz attempt: '||a.id::text||'; raw: '||a.total_score::text||'/'||a.max_score::text,actor,now()
 from public.buklod_quiz_attempts a join public.buklod_education_enrollments e on e.student_user_id=a.student_user_id and e.classroom_id=p_classroom_id
 where a.exam_id=p_exam_id and a.section_id=p_section_id and a.status='RELEASED' and a.released_at is not null
 on conflict(grade_item_id,student_user_id) do update set status='RELEASED',score=excluded.score,feedback=excluded.feedback,updated_by=excluded.updated_by,updated_at=now()
 where public.buklod_education_grades.status in ('RELEASED','DRAFT')
 and public.buklod_education_grades.feedback like 'Released Quiz attempt: %'
 and (public.buklod_education_grades.status,public.buklod_education_grades.score,public.buklod_education_grades.feedback) is distinct from ('RELEASED',excluded.score,excluded.feedback);
 get diagnostics n=row_count;
 return jsonb_build_object('grade_item_id',item_id,'changed_grades',n);
end; $$;

create or replace function private.buklod_classroom_refresh_mapped_records_v1(actor uuid,p_classroom_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a record; q record; n integer:=0; failures jsonb:='[]'::jsonb;
begin
 if actor is null then raise exception 'Authentication required'; end if;
 perform 1 from public.buklod_education_classrooms c where c.id=p_classroom_id and c.faculty_user_id=actor and c.status='ACTIVE' for update;
 if not found then raise exception 'Active classroom ownership required'; end if;
 -- A faculty opt-in applies a single default to all eligible closed events.
 -- Explicit event mappings always take precedence.
 insert into public.buklod_classroom_attendance_mappings
 select d.classroom_id,e.id,case when c.academic_start_date is null then d.category_id else dated.category_id end,d.present_score,d.late_score,d.absent_score,d.excused_score
 from public.buklod_classroom_attendance_defaults d
 join public.buklod_classroom_cluster_links l using(classroom_id)
 join public.attendance_events e on e.scope_id=l.scope_id
 join public.buklod_education_classrooms c on c.id=d.classroom_id
 left join lateral (select (array_agg(gc.id))[1] as category_id from public.buklod_education_grade_categories gc where gc.classroom_id=d.classroom_id and gc.category_type='ATTENDANCE' and gc.term_key=private.buklod_classroom_term_at_v1(d.classroom_id,e.starts_at) having count(*)=1) dated on true
 where d.classroom_id=p_classroom_id and greatest(e.attendance_close_at,e.ends_at)<=now()
 and private.buklod_classroom_event_allowed_v1(actor,p_classroom_id,e.id)
 and (c.academic_start_date is null or dated.category_id is not null)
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
