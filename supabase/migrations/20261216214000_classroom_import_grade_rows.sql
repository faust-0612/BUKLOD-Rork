-- DEV: scoped, insert-only grade imports; preserve canonical pending roster identities.
create function public.buklod_classroom_grade_import_roster_v1(p_classroom_id uuid)
returns table(roster_member_id uuid,student_user_id uuid,display_name text,official_student_no text,status text)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.buklod_education_classrooms c
  where c.id=p_classroom_id and c.faculty_user_id=auth.uid() and c.status='ACTIVE')
 then raise exception 'Active classroom ownership required'; end if;
 return query select r.id,case when r.link_status='LINKED' then r.student_user_id else null end,
 r.official_name,r.official_student_no,
 case when r.link_status='LINKED' and r.student_user_id is not null then 'ACTIVE'
      when r.link_status='NEEDS_REVIEW' then 'NEEDS_REVIEW' else 'PENDING_ACCOUNT' end::text
 from public.buklod_education_roster_members r where r.classroom_id=p_classroom_id and r.roster_status='ACTIVE'
 order by r.official_name,r.id limit 1000;
end; $$;
revoke all on function public.buklod_classroom_grade_import_roster_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_classroom_grade_import_roster_v1(uuid) to authenticated;

create function public.buklod_classroom_import_grade_rows_v1(
 p_classroom_id uuid,p_rows jsonb,p_file text,p_commit boolean default false,p_release boolean default false
) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); r jsonb; item record; member record; old_grade record;
 student_id uuid; roster_id uuid; claimed_student uuid; item_id uuid; v_score numeric; decision text; decisions jsonb:='[]'::jsonb;
 inserted integer; existing_found boolean; new_grade_id uuid; reason text;
begin
 if actor is null then raise exception 'Sign in required'; end if;
 if p_release and not p_commit then raise exception 'Release requires an explicit commit'; end if;
 perform 1 from public.buklod_education_classrooms c where c.id=p_classroom_id
 and c.faculty_user_id=actor and c.status='ACTIVE' for update;
 if not found then raise exception 'Active classroom ownership required'; end if;
 if p_rows is null or jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)>2000
 or jsonb_array_length(p_rows)=0 or length(coalesce(p_file,'')) not between 1 and 200
 then raise exception 'Invalid import batch'; end if;
 if exists(select 1 from jsonb_array_elements(p_rows) j
 group by (j->>'roster_member_id'),(j->>'item_id') having count(*)>1)
 then raise exception 'Duplicate import row'; end if;
 for r in select value from jsonb_array_elements(p_rows) loop
   roster_id:=(r->>'roster_member_id')::uuid; claimed_student:=(r->>'student_id')::uuid;
   item_id:=(r->>'item_id')::uuid; v_score:=(r->>'score')::numeric;
   select rm.id,rm.student_user_id,rm.link_status into member
   from public.buklod_education_roster_members rm
   where rm.id=roster_id and rm.classroom_id=p_classroom_id and rm.roster_status='ACTIVE' for update;
   if not found then raise exception 'Roster identity is outside classroom'; end if;
   student_id:=case when member.link_status='LINKED' then member.student_user_id else null end;
   if claimed_student is not null and claimed_student is distinct from student_id then raise exception 'Student link changed; preview again'; end if;
   if student_id is not null and not exists(select 1 from public.buklod_education_enrollments e
      where e.classroom_id=p_classroom_id and e.student_user_id=student_id and e.status='ACTIVE')
   then raise exception 'Student is not actively enrolled'; end if;
   select i.id,i.points_possible,i.source_system,i.source_ref,i.assessment_id into item
   from public.buklod_education_grade_items i where i.id=item_id and i.classroom_id=p_classroom_id;
   if not found then raise exception 'Grade item is outside classroom'; end if;
   if v_score is null or item.points_possible<=0 or not (v_score>=0 and v_score<=item.points_possible) then raise exception 'Invalid score'; end if;
   select g.score,g.status into old_grade from public.buklod_education_grades g
    where g.classroom_id=p_classroom_id and g.grade_item_id=item_id
     and (g.roster_member_id=roster_id or (student_id is not null and g.student_user_id=student_id))
    order by g.id limit 1;
   existing_found:=found;
   decision:=case
     when existing_found and old_grade.score=v_score then 'UNCHANGED'
     when existing_found then 'CONFLICT'
     when item.assessment_id is not null or coalesce(upper(item.source_system),'MANUAL')<>'MANUAL' then 'SOURCE_MANAGED'
     when exists(select 1 from public.buklod_education_final_grades f
         where f.classroom_id=p_classroom_id and (f.roster_member_id=roster_id or (student_id is not null and f.student_user_id=student_id)) and f.status in ('RELEASED','LOCKED')) then 'FINAL_LOCKED'
     else 'NEW_DRAFT' end;
   if p_commit and decision='NEW_DRAFT' then
      new_grade_id:=null;
      reason:='Workbook import: '||p_file||'; sheet: '||left(coalesce(r->>'sheet',''),80)||'; row: '||left(coalesce(r->>'row',''),12);
      insert into public.buklod_education_grades(classroom_id,grade_item_id,student_user_id,roster_member_id,score,status,feedback,updated_by,updated_at)
      values(p_classroom_id,item_id,student_id,roster_id,v_score,'DRAFT',reason,actor,now())
      on conflict do nothing returning id into new_grade_id;
      get diagnostics inserted=row_count;
      if inserted=1 then
        insert into public.buklod_education_grade_audit(grade_id,changed_by,old_score,new_score,old_status,new_status,reason)
        values(new_grade_id,actor,null,v_score,null,'DRAFT',reason);
      end if;
      decision:=case when inserted=1 then 'IMPORTED_DRAFT' else 'CONCURRENT_CONFLICT' end;
      if inserted=1 and p_release and student_id is not null then
        perform public.buklod_education_release_grade_v1(item_id,student_id,'Faculty approved workbook import: '||p_file);
        decision:='IMPORTED_RELEASED';
      end if;
   end if;
   decisions:=decisions||jsonb_build_array(jsonb_build_object('student_id',student_id,'roster_member_id',roster_id,'item_id',item_id,'decision',decision));
 end loop;
 return decisions;
end; $$;
revoke all on function public.buklod_classroom_import_grade_rows_v1(uuid,jsonb,text,boolean,boolean) from public,anon,authenticated;
grant execute on function public.buklod_classroom_import_grade_rows_v1(uuid,jsonb,text,boolean,boolean) to authenticated;
