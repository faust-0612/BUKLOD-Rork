-- DEV only. No backfill or new table. A client operation UUID is also the
-- canonical submission id. The existing grading trigger processes each insert.
create function public.buklod_submit_saved_classwork_v1(
 p_owner uuid,p_room uuid,p_task uuid,p_operation uuid,p_revision timestamptz,p_text text,p_link text)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='4s' as $$
declare
 actor uuid:=auth.uid();
 a public.buklod_education_classroom_assignments%rowtype;
 entry public.buklod_education_classroom_submissions%rowtype;
 body text:=nullif(btrim(p_text),'');
 link text:=nullif(btrim(p_link),'');
 stamp timestamptz;
 next_attempt integer;
 ctx jsonb;
begin
 if actor is null or actor is distinct from p_owner then
   raise exception 'Account changed' using errcode='42501';
 end if;
 if p_operation is null or p_revision is null or (body is null and link is null)
    or length(body)>8000 or length(link)>2048 or (link is not null and link !~* '^https?://[^[:space:]]+$') then
   raise exception 'Check the saved response' using errcode='22023';
 end if;
 -- The enrollment row serializes attempts and revocation for this student.
 perform 1 from public.buklod_education_enrollments
  where classroom_id=p_room and student_user_id=actor and upper(status)='ACTIVE' for update;
 if not found then raise exception 'Enrollment required' using errcode='42501'; end if;
 ctx:=public.buklod_classroom_context_v1(p_room);
 if (ctx->>'id')::uuid is distinct from p_room or ctx->>'role' is distinct from 'STUDENT'
    or ctx->>'is_student' is distinct from 'true' then
   raise exception 'Student access required' using errcode='42501';
 end if;
 select * into entry from public.buklod_education_classroom_submissions where id=p_operation;
 if found then
   if entry.student_user_id is distinct from actor or entry.assignment_id is distinct from p_task
      or entry.classroom_id is distinct from p_room or entry.text_response is distinct from body
      or entry.link_url is distinct from link or entry.submitted_at is null or entry.status='DRAFT' then
     raise exception 'Submission receipt mismatch' using errcode='55000';
   end if;
 else
   select * into a from public.buklod_education_classroom_assignments
    where id=p_task and classroom_id=p_room for share;
   stamp:=clock_timestamp();
   if not found or a.status is distinct from 'PUBLISHED' or a.updated_at is distinct from p_revision
     or a.available_from>stamp or a.due_at<=stamp or a.closes_at<=stamp
     or coalesce(a.release_rule,'{}'::jsonb)<>'{}'::jsonb
     or (body is not null and ('TEXT'=any(a.submission_types)) is not true)
     or (link is not null and ('LINK'=any(a.submission_types)) is not true) then
     raise exception 'Review current assignment and deadline' using errcode='55000';
   end if;
   select coalesce(max(attempt_no),0)+1 into next_attempt from public.buklod_education_classroom_submissions
    where student_user_id=actor and assignment_id=p_task;
   insert into public.buklod_education_classroom_submissions
     (id,classroom_id,assignment_id,student_user_id,attempt_no,text_response,link_url,status,submitted_at)
     values(p_operation,p_room,p_task,actor,next_attempt,body,link,'SUBMITTED',stamp) returning * into entry;
   insert into public.buklod_education_classroom_engagement_events
     (classroom_id,user_id,event_type,source_type,source_id)
     values(p_room,actor,'ASSIGNMENT_SUBMITTED','ASSIGNMENT',p_task);
 end if;
 return jsonb_build_object('id',entry.id,'assignment',entry.assignment_id,'classroom',entry.classroom_id,
   'student',entry.student_user_id,'attempt',entry.attempt_no,'submitted_at',entry.submitted_at);
end $$;
revoke all on function public.buklod_submit_saved_classwork_v1(uuid,uuid,uuid,uuid,timestamptz,text,text)
 from public,anon,service_role;
grant execute on function public.buklod_submit_saved_classwork_v1(uuid,uuid,uuid,uuid,timestamptz,text,text) to authenticated;
notify pgrst,'reload schema';
