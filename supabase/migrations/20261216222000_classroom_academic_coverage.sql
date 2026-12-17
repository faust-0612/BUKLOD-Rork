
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


-- Dated recitation sessions use the existing grade item and canonical score, not a second gradebook.
alter table public.buklod_education_grade_items add column if not exists occurred_at timestamptz;
create table public.buklod_classroom_recitation_queue (
 classroom_id uuid not null references public.buklod_education_classrooms(id) on delete restrict,
 item_id uuid not null references public.buklod_education_grade_items(id) on delete restrict,
 student_user_id uuid not null references public.profiles(id) on delete restrict,
 joined_at timestamptz not null default now(),
 graded_at timestamptz,
 primary key(item_id,student_user_id)
);
create index on public.buklod_classroom_recitation_queue(classroom_id,joined_at);
alter table public.buklod_classroom_recitation_queue enable row level security;
revoke all on public.buklod_classroom_recitation_queue from public,anon,authenticated;
grant select on public.buklod_classroom_recitation_queue to authenticated;
create policy recitation_queue_read on public.buklod_classroom_recitation_queue for select to authenticated
 using (exists(select 1 from public.buklod_education_classrooms c where c.id=classroom_id
  and (c.faculty_user_id=auth.uid() or (student_user_id=auth.uid() and exists(
    select 1 from public.buklod_education_enrollments e where e.classroom_id=c.id and e.student_user_id=auth.uid() and e.status='ACTIVE')))));
-- Publish only the small queue, not private grades or profile data.
do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime')
 and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='buklod_classroom_recitation_queue') then
  alter publication supabase_realtime add table public.buklod_classroom_recitation_queue;
 end if;
end $$;

create function public.buklod_classroom_recitation_open_v1(p_classroom_id uuid,p_title text,p_max numeric,p_category_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); category record; item uuid; t text;
begin
 perform 1 from public.buklod_education_classrooms c where c.id=p_classroom_id and c.faculty_user_id=actor and c.status='ACTIVE' for update;
 if not found then raise exception 'Active classroom ownership required'; end if;
 t:=private.buklod_classroom_term_at_v1(p_classroom_id,now());
 if t is null then raise exception 'Configure academic dates or open within the semester'; end if;
 select c.id,c.name,c.term_key into category from public.buklod_education_grade_categories c
  where c.id=p_category_id and c.classroom_id=p_classroom_id and c.category_type='PARTICIPATION' and c.term_key=t;
 if not found then raise exception 'Select the Participation category for the current period'; end if;
 if p_max is null or not (p_max>0 and p_max<=10000) or nullif(trim(p_title),'') is null or length(p_title)>120 then raise exception 'Invalid recitation title or maximum'; end if;
 if exists(select 1 from public.buklod_education_grade_items i where i.classroom_id=p_classroom_id and i.source_system='BUKLOD_RECITATION' and i.rubric->>'session_status'='OPEN') then raise exception 'Close the existing recitation session first'; end if;
 insert into public.buklod_education_grade_items(classroom_id,title,category,category_id,points_possible,item_type,source_system,source_ref,created_by,term_key,occurred_at,rubric)
 values(p_classroom_id,trim(p_title),category.name,category.id,p_max,'CLASSROOM_RECITATION','BUKLOD_RECITATION','recitation:'||gen_random_uuid()::text,actor,t,now(),jsonb_build_object('session_status','OPEN'))
 returning id into item;
 return item;
end $$;

create function public.buklod_classroom_recitation_state_v1(p_classroom_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); owner boolean; item record; result jsonb;
begin
 select c.faculty_user_id=actor into owner from public.buklod_education_classrooms c where c.id=p_classroom_id and c.status='ACTIVE';
 if not found or actor is null or (not owner and not exists(select 1 from public.buklod_education_enrollments e where e.classroom_id=p_classroom_id and e.student_user_id=actor and e.status='ACTIVE')) then raise exception 'Active classroom access required'; end if;
 select i.id,i.title,i.points_possible,i.term_key,i.occurred_at into item from public.buklod_education_grade_items i where i.classroom_id=p_classroom_id and i.source_system='BUKLOD_RECITATION' and i.rubric->>'session_status'='OPEN' order by i.occurred_at desc limit 1;
 if not found then return jsonb_build_object('session',null,'queue','[]'::jsonb); end if;
 select coalesce(jsonb_agg(jsonb_build_object('student_id',q.student_user_id,'name',r.official_name,'joined_at',q.joined_at,'graded_at',q.graded_at,'score',case when g.status in ('RELEASED','LOCKED') then g.score else null end) order by q.joined_at,q.student_user_id),'[]'::jsonb) into result
 from public.buklod_classroom_recitation_queue q
 join public.buklod_education_roster_members r on r.classroom_id=q.classroom_id and r.student_user_id=q.student_user_id and r.roster_status='ACTIVE'
 left join public.buklod_education_grades g on g.grade_item_id=q.item_id and g.student_user_id=q.student_user_id
 where q.item_id=item.id and (owner or q.student_user_id=actor);
 return jsonb_build_object('session',to_jsonb(item),'queue',result);
end $$;

create function public.buklod_classroom_recitation_join_v1(p_classroom_id uuid,p_item_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or not exists(select 1 from public.buklod_education_classrooms c join public.buklod_education_enrollments e on e.classroom_id=c.id
 join public.buklod_education_roster_members r on r.classroom_id=c.id and r.student_user_id=e.student_user_id
 where c.id=p_classroom_id and c.status='ACTIVE' and e.student_user_id=actor and e.status='ACTIVE' and r.roster_status='ACTIVE' and r.link_status='LINKED')
 then raise exception 'Active linked enrollment required'; end if;
 perform 1 from public.buklod_education_grade_items i where i.id=p_item_id and i.classroom_id=p_classroom_id and i.source_system='BUKLOD_RECITATION' and i.rubric->>'session_status'='OPEN' for update;
 if not found then raise exception 'Recitation session is closed'; end if;
 insert into public.buklod_classroom_recitation_queue(classroom_id,item_id,student_user_id) values(p_classroom_id,p_item_id,actor) on conflict do nothing;
 return true;
end $$;

create function public.buklod_classroom_recitation_grade_v1(p_classroom_id uuid,p_item_id uuid,p_student_id uuid,p_score numeric)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); item record; q record; grade_id uuid;
begin
 perform 1 from public.buklod_education_classrooms c where c.id=p_classroom_id and c.faculty_user_id=actor and c.status='ACTIVE' for update;
 if not found then raise exception 'Active classroom ownership required'; end if;
 select i.id,i.title,i.points_possible into item from public.buklod_education_grade_items i where i.id=p_item_id and i.classroom_id=p_classroom_id and i.source_system='BUKLOD_RECITATION' and i.rubric->>'session_status'='OPEN' for update;
 if not found or p_score is null or not (p_score>=0 and p_score<=item.points_possible) then raise exception 'Invalid score or closed session'; end if;
 select * into q from public.buklod_classroom_recitation_queue where classroom_id=p_classroom_id and item_id=p_item_id and student_user_id=p_student_id for update;
 if not found then raise exception 'Student has not joined'; end if;
 if not exists(select 1 from public.buklod_education_enrollments e where e.classroom_id=p_classroom_id and e.student_user_id=p_student_id and e.status='ACTIVE') then raise exception 'Active student required'; end if;
 if exists(select 1 from public.buklod_education_final_grades f where f.classroom_id=p_classroom_id and f.student_user_id=p_student_id and f.status in ('RELEASED','LOCKED')) then raise exception 'Official final grade is protected'; end if;
 if q.graded_at is not null then
  select g.id into grade_id from public.buklod_education_grades g where g.grade_item_id=p_item_id and g.student_user_id=p_student_id and g.score=p_score;
  if grade_id is null then raise exception 'Recitation already graded; use audited correction'; end if;
  return grade_id;
 end if;
 insert into public.buklod_education_grades(classroom_id,grade_item_id,student_user_id,score,status,updated_by)
 values(p_classroom_id,p_item_id,p_student_id,p_score,'DRAFT',actor) returning id into grade_id;
 perform public.buklod_education_release_grade_v1(p_item_id,p_student_id,'Faculty released live recitation');
 update public.buklod_classroom_recitation_queue set graded_at=now() where item_id=p_item_id and student_user_id=p_student_id;
 insert into public.notifications(user_id,title,body,kind,data)
 values(p_student_id,'Recitation grade released',item.title||': '||p_score::text||' / '||item.points_possible::text,'classroom_grade',jsonb_build_object('classroom_id',p_classroom_id,'grade_item_id',p_item_id));
 return grade_id;
end $$;

create function public.buklod_classroom_recitation_close_v1(p_classroom_id uuid,p_item_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.buklod_education_classrooms c where c.id=p_classroom_id and c.faculty_user_id=auth.uid() and c.status='ACTIVE' for update;
 if not found then raise exception 'Active classroom ownership required'; end if;
 update public.buklod_education_grade_items i set rubric=jsonb_set(i.rubric,'{session_status}','"CLOSED"'::jsonb) where i.id=p_item_id and i.classroom_id=p_classroom_id and i.source_system='BUKLOD_RECITATION';
 if not found then raise exception 'Session not found'; end if;
 return true;
end $$;

-- Individual student item-level viewer; drafts, peer grades and source-internal data are never returned.
create function public.buklod_classroom_my_released_items_v1(p_classroom_id uuid)
returns table(item_id uuid,title text,term_key text,category text,score numeric,points_possible numeric,occurred_at timestamptz,status text)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.buklod_education_enrollments e where e.classroom_id=p_classroom_id and e.student_user_id=auth.uid() and e.status='ACTIVE') then raise exception 'Active classroom enrollment required'; end if;
 return query select i.id,i.title,i.term_key,i.category,coalesce(g.faculty_override_score,g.score),i.points_possible,i.occurred_at,g.status
 from public.buklod_education_grades g join public.buklod_education_grade_items i on i.id=g.grade_item_id and i.classroom_id=g.classroom_id
 where g.classroom_id=p_classroom_id and g.student_user_id=auth.uid() and g.status in ('RELEASED','LOCKED') order by i.occurred_at desc nulls last,i.title,i.id;
end $$;

revoke all on function public.buklod_classroom_recitation_open_v1(uuid,text,numeric,uuid),public.buklod_classroom_recitation_state_v1(uuid),public.buklod_classroom_recitation_join_v1(uuid,uuid),public.buklod_classroom_recitation_grade_v1(uuid,uuid,uuid,numeric),public.buklod_classroom_recitation_close_v1(uuid,uuid),public.buklod_classroom_my_released_items_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_classroom_recitation_open_v1(uuid,text,numeric,uuid),public.buklod_classroom_recitation_state_v1(uuid),public.buklod_classroom_recitation_join_v1(uuid,uuid),public.buklod_classroom_recitation_grade_v1(uuid,uuid,uuid,numeric),public.buklod_classroom_recitation_close_v1(uuid,uuid),public.buklod_classroom_my_released_items_v1(uuid) to authenticated;


-- Extension history is append-only, so the original deadline is never rewritten.
create table public.buklod_classroom_submission_extensions(
 id uuid primary key default gen_random_uuid(),
 classroom_id uuid not null references public.buklod_education_classrooms(id) on delete restrict,
 assignment_id uuid not null references public.buklod_education_classroom_assignments(id) on delete restrict,
 student_user_id uuid references public.profiles(id) on delete restrict,
 original_due_at timestamptz not null,
 original_closes_at timestamptz,
 extended_until timestamptz not null,
 deduction_points numeric not null default 0 check(deduction_points>=0),
 reason text not null check(length(trim(reason)) between 5 and 500),
 created_by uuid not null references public.profiles(id),
 created_at timestamptz not null default now(),
 check(extended_until>original_due_at)
);
create index on public.buklod_classroom_submission_extensions(assignment_id,student_user_id,created_at desc);
alter table public.buklod_classroom_submission_extensions enable row level security;
revoke all on public.buklod_classroom_submission_extensions from public,anon,authenticated;
grant select on public.buklod_classroom_submission_extensions to authenticated;
create policy submission_extension_read on public.buklod_classroom_submission_extensions for select to authenticated using(
 exists(select 1 from public.buklod_education_classrooms c where c.id=classroom_id and
 (c.faculty_user_id=auth.uid() or ((student_user_id is null or student_user_id=auth.uid()) and exists(
 select 1 from public.buklod_education_enrollments e where e.classroom_id=c.id and e.student_user_id=auth.uid() and e.status='ACTIVE'))))
);
alter table public.buklod_education_classroom_submissions
 add column extension_id uuid references public.buklod_classroom_submission_extensions(id),
 add column original_score numeric,
 add column deduction_points numeric not null default 0 check(deduction_points>=0);

create function public.buklod_classroom_extend_submission_v1(p_assignment_id uuid,p_student_id uuid,p_until timestamptz,p_deduction numeric,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare a record; actor uuid:=auth.uid(); result uuid; previous timestamptz;
begin
 select x.* into a from public.buklod_education_classroom_assignments x
 join public.buklod_education_classrooms c on c.id=x.classroom_id
 where x.id=p_assignment_id and c.faculty_user_id=actor and c.status='ACTIVE' and x.status in ('PUBLISHED','CLOSED') for update of x;
 if not found or a.due_at is null then raise exception 'Active owned assignment with original deadline required'; end if;
 if p_student_id is not null and not exists(select 1 from public.buklod_education_enrollments e where e.classroom_id=a.classroom_id and e.student_user_id=p_student_id and e.status='ACTIVE') then raise exception 'Active student required'; end if;
 select max(extended_until) into previous from public.buklod_classroom_submission_extensions where assignment_id=p_assignment_id and student_user_id is not distinct from p_student_id;
 if p_until is null or p_until<=greatest(a.due_at,coalesce(a.closes_at,a.due_at),coalesce(previous,a.due_at),now()) or p_deduction is null or not (p_deduction between 0 and a.points_possible) or length(trim(coalesce(p_reason,''))) not between 5 and 500 then
 raise exception 'Extension must be later than original/previous deadline, with valid deduction and reason'; end if;
 insert into public.buklod_classroom_submission_extensions(classroom_id,assignment_id,student_user_id,original_due_at,original_closes_at,extended_until,deduction_points,reason,created_by)
 values(a.classroom_id,a.id,p_student_id,a.due_at,a.closes_at,p_until,p_deduction,trim(p_reason),actor) returning id into result;
 return result;
end $$;
revoke all on function public.buklod_classroom_extend_submission_v1(uuid,uuid,timestamptz,numeric,text) from public,anon,authenticated;
grant execute on function public.buklod_classroom_extend_submission_v1(uuid,uuid,timestamptz,numeric,text) to authenticated;

-- Server timestamps determine lateness. Individual extensions take precedence while preserving class-wide policy.
create function private.buklod_classroom_submission_deadline_guard_v1()
returns trigger language plpgsql security definer set search_path='' as $$
declare a record; ext record; server_time timestamptz:=now(); active_extension boolean;
begin
 if tg_op='UPDATE' then
  if (new.assignment_id,new.classroom_id,new.student_user_id,new.submitted_at,new.extension_id)
     is distinct from (old.assignment_id,old.classroom_id,old.student_user_id,old.submitted_at,old.extension_id)
  then raise exception 'Submission identity and original timestamp cannot be changed'; end if;
  return new;
 end if;
 if new.status<>'SUBMITTED' then return new; end if;
 select x.* into a from public.buklod_education_classroom_assignments x where x.id=new.assignment_id and x.classroom_id=new.classroom_id;
 if not found or a.status not in ('PUBLISHED','CLOSED') then raise exception 'Assignment unavailable'; end if;
 if a.available_from is not null and server_time<a.available_from then raise exception 'Assignment not yet available'; end if;
 select x.* into ext from public.buklod_classroom_submission_extensions x
 where x.assignment_id=a.id and (x.student_user_id is null or x.student_user_id=new.student_user_id)
 and x.created_at<=server_time and x.extended_until>=server_time
 order by (x.student_user_id is not null) desc,x.created_at desc,x.id desc limit 1;
 active_extension:=found;
 if a.status='CLOSED' or (coalesce(a.closes_at,a.due_at) is not null and server_time>coalesce(a.closes_at,a.due_at)) then
  if not active_extension then raise exception 'Submission deadline has passed'; end if;
 end if;
 new.submitted_at:=server_time;
 new.extension_id:=case when active_extension and server_time>ext.original_due_at then ext.id else null end;
 new.original_score:=null;new.deduction_points:=0;
 return new;
end $$;
revoke all on function private.buklod_classroom_submission_deadline_guard_v1() from public,anon,authenticated;
create trigger classroom_submission_deadline_guard before insert or update of assignment_id,classroom_id,student_user_id,submitted_at,extension_id
 on public.buklod_education_classroom_submissions for each row execute function private.buklod_classroom_submission_deadline_guard_v1();

-- Faculty uses canonical v2 grading. Preserve raw and applied deduction; never double subtract on regrade.
create function public.buklod_classroom_grade_submission_extended_v1(p_submission_id uuid,p_raw_score numeric,p_feedback text,p_release boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s record; a record; ext record; result jsonb; actor uuid:=auth.uid(); deducted numeric:=0; effective numeric; grade_id uuid; old_grade public.buklod_education_grades%rowtype;
begin
 select x.* into s from public.buklod_education_classroom_submissions x
 join public.buklod_education_classrooms c on c.id=x.classroom_id where x.id=p_submission_id and c.faculty_user_id=actor and c.status='ACTIVE' for update of x;
 if not found then raise exception 'Active classroom ownership required'; end if;
 select x.* into a from public.buklod_education_classroom_assignments x where x.id=s.assignment_id and x.classroom_id=s.classroom_id for update;
 if not found or a.grade_category_id is null or p_raw_score is null or not (p_raw_score between 0 and a.points_possible) then raise exception 'Valid score and grade category required'; end if;
 if exists(select 1 from public.buklod_education_final_grades f where f.classroom_id=s.classroom_id and (f.student_user_id=s.student_user_id or (s.roster_member_id is not null and f.roster_member_id=s.roster_member_id)) and f.status in ('RELEASED','LOCKED')) then raise exception 'Official final grade is protected'; end if;
 if a.grade_item_id is not null then
  select g.* into old_grade from public.buklod_education_grades g where g.grade_item_id=a.grade_item_id and (g.student_user_id=s.student_user_id or (s.roster_member_id is not null and g.roster_member_id=s.roster_member_id)) for update;
  if found and old_grade.status='LOCKED' then raise exception 'Locked grade is protected'; end if;
 end if;
 if s.extension_id is not null then
  select * into ext from public.buklod_classroom_submission_extensions where id=s.extension_id and assignment_id=s.assignment_id;
  if not found then raise exception 'Extension history unavailable'; end if;
  deducted:=least(p_raw_score,ext.deduction_points);
 end if;
 effective:=p_raw_score-deducted;
 result:=public.buklod_classroom_grade_submission_v2(p_submission_id,effective,p_feedback,p_release);
 update public.buklod_education_classroom_submissions set original_score=p_raw_score,deduction_points=deducted where id=p_submission_id;
 grade_id:=(result->>'grade_id')::uuid;
 if grade_id is null then raise exception 'Gradebook reconciliation failed'; end if;
 insert into public.buklod_education_grade_audit(grade_id,changed_by,old_score,new_score,old_status,new_status,reason)
 values(grade_id,actor,old_grade.score,effective,old_grade.status,case when p_release then 'RELEASED' else 'DRAFT' end,'Submission grade; original score '||p_raw_score::text||'; deduction '||deducted::text);
 if p_release and s.student_user_id is not null then
  insert into public.notifications(user_id,title,body,kind,data) values(s.student_user_id,'Activity grade released',a.title||': '||effective::text||' / '||a.points_possible::text,'classroom_grade',jsonb_build_object('classroom_id',s.classroom_id,'assignment_id',a.id));
 end if;
 return result||jsonb_build_object('original_score',p_raw_score,'deduction_points',deducted,'effective_score',effective);
end $$;
revoke all on function public.buklod_classroom_grade_submission_extended_v1(uuid,numeric,text,boolean) from public,anon,authenticated;
grant execute on function public.buklod_classroom_grade_submission_extended_v1(uuid,numeric,text,boolean) to authenticated;


-- Quick Check: reconcile only released, faculty-owned batches bound to this immutable Classroom ID.
create function public.buklod_classroom_quickcheck_catalog_v1(p_classroom_id uuid)
returns table(batch_id uuid,assessment_key text,title text,question_set_id uuid,approved_rows bigint,released_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.buklod_education_classrooms c where c.id=p_classroom_id and c.faculty_user_id=auth.uid() and c.status='ACTIVE') then raise exception 'Active classroom ownership required'; end if;
 return query select b.id,g.assessment_key,coalesce(max(q.canonical_title),'Quick Check assessment'),(array_agg(distinct g.question_set_id) filter(where g.question_set_id is not null))[1],count(*),b.released_at
 from public.quickcheck_batches b join public.quickcheck_grades g on g.batch_id=b.id and g.owner_user_id=b.owner_user_id
 left join public.quickcheck_question_sets q on q.id=g.question_set_id and q.owner_user_id=b.owner_user_id
 where b.classroom_id=p_classroom_id and b.owner_user_id=auth.uid() and b.status='released' and b.released_at is not null and g.approval_status='approved'
 group by b.id,g.assessment_key,b.released_at order by b.released_at desc,b.id,g.assessment_key limit 200;
end $$;

create function public.buklod_classroom_quickcheck_reconcile_v1(p_classroom_id uuid,p_batch_id uuid,p_assessment_key text,p_category_id uuid,p_occurred_on date,p_commit boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); batch record; cat record; grade record; member record; source_item uuid; source_key text; question_sets uuid[]; question_id uuid;
 matched integer:=0; imported integer:=0; unchanged integer:=0; issues jsonb:='[]'::jsonb; item_title text; identity_count integer; t text; grade_id uuid; old_grade public.buklod_education_grades%rowtype; effective numeric;
begin
 perform 1 from public.buklod_education_classrooms c where c.id=p_classroom_id and c.faculty_user_id=actor and c.status='ACTIVE' for update;
 if not found then raise exception 'Active classroom ownership required'; end if;
 select b.* into batch from public.quickcheck_batches b where b.id=p_batch_id and b.classroom_id=p_classroom_id and b.owner_user_id=actor and b.status='released' and b.released_at is not null;
 if not found then raise exception 'Released Quick Check batch for this Classroom required'; end if;
 if p_occurred_on is null or p_occurred_on>(now() at time zone 'Asia/Manila')::date then raise exception 'Confirm the actual assessment date'; end if;
 t:=private.buklod_classroom_term_at_v1(p_classroom_id,(p_occurred_on::timestamp at time zone 'Asia/Manila'));
 select c.id,c.name,c.term_key into cat from public.buklod_education_grade_categories c where c.id=p_category_id and c.classroom_id=p_classroom_id and c.term_key=t;
 if not found or t is null then raise exception 'Assessment date does not match selected grading period'; end if;
 select array_agg(distinct g.question_set_id) filter(where g.question_set_id is not null) into question_sets
 from public.quickcheck_grades g where g.batch_id=p_batch_id and g.owner_user_id=actor and g.assessment_key=p_assessment_key and g.approval_status='approved';
 if coalesce(cardinality(question_sets),0)<>1 then raise exception 'A unique canonical Quick Check question set is required to avoid duplicate assessments'; end if;
 question_id:=question_sets[1];
 if exists(select 1 from public.quickcheck_grades g where g.batch_id=p_batch_id and g.assessment_key=p_assessment_key and (g.owner_user_id<>actor or g.approval_status<>'approved' or g.question_set_id is distinct from question_id)) then raise exception 'Assessment has unapproved or inconsistent source rows'; end if;
 select q.canonical_title into item_title from public.quickcheck_question_sets q where q.id=question_id and q.owner_user_id=actor and q.classroom_id=p_classroom_id;
 if not found then raise exception 'Quick Check question set does not belong to this Classroom'; end if;
 source_key:='quickcheck:'||question_id::text||':'||p_occurred_on::text;
 select i.id into source_item from public.buklod_education_grade_items i where i.classroom_id=p_classroom_id and i.source_system='QUICK_CHECK' and i.source_ref=source_key and i.category_id=cat.id and i.points_possible=100;
 if not found and exists(select 1 from public.buklod_education_grade_items i where i.classroom_id=p_classroom_id and i.source_system='QUICK_CHECK' and i.source_ref=source_key) then raise exception 'Existing Quick Check mapping differs'; end if;
 -- Validate all source scores and identity matches before inserting any grade.
 for grade in select g.* from public.quickcheck_grades g where g.batch_id=p_batch_id and g.owner_user_id=actor and g.assessment_key=p_assessment_key order by g.id loop
  if grade.max_score is null or grade.max_score<=0 or grade.score is null or not (grade.score between 0 and grade.max_score) then
   issues:=issues||jsonb_build_array(jsonb_build_object('source_grade_id',grade.id,'reason','Invalid score'));continue;
  end if;
  select count(*) into identity_count from public.buklod_education_roster_members r where r.classroom_id=p_classroom_id and r.roster_status='ACTIVE'
  and nullif(trim(grade.student_id),'') is not null
  and (lower(trim(r.official_student_no))=lower(trim(grade.student_id)) or r.student_user_id::text=lower(trim(grade.student_id)));
  if identity_count<>1 then issues:=issues||jsonb_build_array(jsonb_build_object('source_grade_id',grade.id,'reason','Missing or ambiguous verified student identifier'));continue;end if;
  select r.* into member from public.buklod_education_roster_members r where r.classroom_id=p_classroom_id and r.roster_status='ACTIVE'
  and (lower(trim(r.official_student_no))=lower(trim(grade.student_id)) or r.student_user_id::text=lower(trim(grade.student_id)));
  if exists(select 1 from public.quickcheck_grades other where other.batch_id=p_batch_id and other.assessment_key=p_assessment_key and other.id<>grade.id and
       (lower(trim(other.student_id))=lower(trim(grade.student_id)) or lower(trim(other.student_id))=lower(trim(member.official_student_no)) or lower(trim(other.student_id))=member.student_user_id::text)) then
   issues:=issues||jsonb_build_array(jsonb_build_object('source_grade_id',grade.id,'reason','Multiple source grades for same student'));continue;
  end if;
  matched:=matched+1;
 end loop;
 if matched=0 or jsonb_array_length(issues)>0 or not p_commit then
  return jsonb_build_object('matched',matched,'imported',0,'unchanged',0,'issues',issues,'ready',matched>0 and jsonb_array_length(issues)=0,'committed',false);
 end if;
 if source_item is null then
  insert into public.buklod_education_grade_items(classroom_id,title,category,category_id,points_possible,item_type,source_system,source_ref,created_by,term_key,occurred_at)
  values(p_classroom_id,coalesce(nullif(item_title,''),'Quick Check'),cat.name,cat.id,100,'QUIZ','QUICK_CHECK',source_key,actor,t,p_occurred_on::timestamp at time zone 'Asia/Manila')
  returning id into source_item;
 end if;
 for grade in select g.* from public.quickcheck_grades g where g.batch_id=p_batch_id and g.owner_user_id=actor and g.assessment_key=p_assessment_key order by g.id loop
  select r.* into member from public.buklod_education_roster_members r where r.classroom_id=p_classroom_id and r.roster_status='ACTIVE'
   and (lower(trim(r.official_student_no))=lower(trim(grade.student_id)) or r.student_user_id::text=lower(trim(grade.student_id))) for update;
  if not found then raise exception 'Roster changed; preview again'; end if;
  effective:=round(grade.score*100/grade.max_score,2);
  select g.* into old_grade from public.buklod_education_grades g where g.grade_item_id=source_item and (g.roster_member_id=member.id or (member.student_user_id is not null and g.student_user_id=member.student_user_id)) for update;
  if found then
   if old_grade.score=effective then unchanged:=unchanged+1;else issues:=issues||jsonb_build_array(jsonb_build_object('source_grade_id',grade.id,'reason','Existing grade differs; faculty review required'));end if;continue;
  end if;
  if exists(select 1 from public.buklod_education_final_grades f where f.classroom_id=p_classroom_id and (f.roster_member_id=member.id or (member.student_user_id is not null and f.student_user_id=member.student_user_id)) and f.status in ('RELEASED','LOCKED')) then
   issues:=issues||jsonb_build_array(jsonb_build_object('source_grade_id',grade.id,'reason','Official final protected'));continue;
  end if;
  grade_id:=null;
  insert into public.buklod_education_grades(classroom_id,grade_item_id,roster_member_id,student_user_id,score,status,feedback,updated_by)
  values(p_classroom_id,source_item,member.id,case when member.link_status='LINKED' then member.student_user_id else null end,effective,'DRAFT','Approved Quick Check source grade: '||grade.id::text||'; raw: '||grade.score::text||'/'||grade.max_score::text,actor)
  on conflict do nothing returning id into grade_id;
  if grade_id is null then issues:=issues||jsonb_build_array(jsonb_build_object('source_grade_id',grade.id,'reason','Concurrent grade exists'));continue;end if;
  insert into public.buklod_education_grade_audit(grade_id,changed_by,new_score,new_status,reason) values(grade_id,actor,effective,'DRAFT','Quick Check source reconciliation');
  if member.link_status='LINKED' and member.student_user_id is not null and exists(select 1 from public.buklod_education_enrollments e where e.classroom_id=p_classroom_id and e.student_user_id=member.student_user_id and e.status='ACTIVE') then
   perform public.buklod_education_release_grade_v1(source_item,member.student_user_id,'Released Quick Check source record');
  end if;
  imported:=imported+1;
 end loop;
 return jsonb_build_object('matched',matched,'imported',imported,'unchanged',unchanged,'issues',issues,'ready',true,'committed',true,'grade_item_id',source_item);
end $$;
revoke all on function public.buklod_classroom_quickcheck_catalog_v1(uuid),public.buklod_classroom_quickcheck_reconcile_v1(uuid,uuid,text,uuid,date,boolean) from public,anon,authenticated;
grant execute on function public.buklod_classroom_quickcheck_catalog_v1(uuid),public.buklod_classroom_quickcheck_reconcile_v1(uuid,uuid,text,uuid,date,boolean) to authenticated;
