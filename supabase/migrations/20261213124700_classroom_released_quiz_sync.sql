-- Explicit section/category mapping; source attempts are read-only.
create function public.buklod_classroom_sync_released_quiz_v1(
 p_classroom_id uuid,p_exam_id uuid,p_section_id uuid,p_category_id uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare cat record; item_id uuid; n integer;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 perform 1 from public.buklod_education_classrooms c
 where c.id=p_classroom_id and c.faculty_user_id=auth.uid() and c.status='ACTIVE' for update;
 if not found then raise exception 'Active classroom ownership required'; end if;
 if not coalesce(public.buklod_quiz_is_examiner(auth.uid()),false) or not exists(
 select 1 from public.buklod_quiz_exams e join public.buklod_quiz_sections s on s.exam_id=e.id
 where e.id=p_exam_id and e.owner_user_id=auth.uid() and s.id=p_section_id)
 then raise exception 'Exam and section ownership required'; end if;
 select id,term_key,name into cat from public.buklod_education_grade_categories
 where id=p_category_id and classroom_id=p_classroom_id;
 if not found then raise exception 'Classroom grade category required'; end if;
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
 values(p_classroom_id,'BUKLOD Quiz '||left(p_exam_id::text,8),cat.name,100,auth.uid(),cat.id,'QUIZ','BUKLOD_QUIZ','exam:'||p_exam_id::text||':section:'||p_section_id::text,'Released Quiz percentage; original score retained at source',cat.term_key)
 on conflict(classroom_id,source_system,source_ref) where source_system is not null and source_ref is not null do nothing returning id into item_id;
 if item_id is null then
 select id into item_id from public.buklod_education_grade_items where classroom_id=p_classroom_id and source_system='BUKLOD_QUIZ'
 and source_ref='exam:'||p_exam_id::text||':section:'||p_section_id::text and category_id=cat.id and term_key=cat.term_key and points_possible=100;
 if not found then raise exception 'Existing Quiz mapping differs'; end if;
 end if;
 insert into public.buklod_education_grades(classroom_id,grade_item_id,student_user_id,score,status,feedback,updated_by,updated_at)
 select p_classroom_id,item_id,a.student_user_id,round(100*a.total_score::numeric/a.max_score,2),'RELEASED',
 'Released Quiz attempt: '||a.id::text||'; raw: '||a.total_score::text||'/'||a.max_score::text,auth.uid(),now()
 from public.buklod_quiz_attempts a join public.buklod_education_enrollments e on e.student_user_id=a.student_user_id and e.classroom_id=p_classroom_id
 where a.exam_id=p_exam_id and a.section_id=p_section_id and a.status='RELEASED' and a.released_at is not null
 on conflict(grade_item_id,student_user_id) do update set score=excluded.score,feedback=excluded.feedback,updated_by=excluded.updated_by,updated_at=now()
 where public.buklod_education_grades.status='RELEASED'
 and public.buklod_education_grades.feedback like 'Released Quiz attempt: %'
 and (public.buklod_education_grades.score,public.buklod_education_grades.feedback) is distinct from (excluded.score,excluded.feedback);
 get diagnostics n=row_count;
 return jsonb_build_object('grade_item_id',item_id,'changed_grades',n);
end; $$;
revoke all on function public.buklod_classroom_sync_released_quiz_v1(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.buklod_classroom_sync_released_quiz_v1(uuid,uuid,uuid,uuid) to authenticated;
