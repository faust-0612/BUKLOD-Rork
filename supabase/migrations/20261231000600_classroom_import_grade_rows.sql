begin;
-- DEV: scoped, insert-only grade imports; preserve canonical pending roster identities.
create function public.buklod_classroom_grade_import_roster_v1(p_classroom_id uuid)
returns table(roster_member_id uuid,student_user_id uuid,display_name text,official_student_no text,status text)
language plpgsql stable security definer set search_path='' as $$
begin
 if not private.buklod_classroom_active_grade_owner_v1(p_classroom_id)
 then raise exception 'Active classroom ownership required'; end if;
 return query select r.id,case when r.link_status='LINKED' then r.student_user_id else null end,
 r.official_name::text,to_jsonb(r)->>'official_student_no',
 case when r.link_status='LINKED' and r.student_user_id is not null then 'ACTIVE'
      when r.link_status='NEEDS_REVIEW' then 'NEEDS_REVIEW' else 'PENDING_ACCOUNT' end::text
 from public.buklod_education_roster_members r where r.classroom_id=p_classroom_id and r.roster_status='ACTIVE'
 order by r.official_name,r.id limit 1000;
end; $$;
revoke all on function public.buklod_classroom_grade_import_roster_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_classroom_grade_import_roster_v1(uuid) to authenticated;

-- Faculty preview and commit share the exact same item identity, maximum and
-- attendance policy. Cluster and Quiz identities stay source-managed.
create function public.buklod_classroom_grade_import_items_v1(p_classroom_id uuid)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not private.buklod_classroom_active_grade_owner_v1(p_classroom_id)
 then raise exception 'Active classroom ownership required'; end if;
 return query
 select x.item || jsonb_build_object('version',md5(x.item::text)) from (
  select jsonb_build_object(
    'id',i.id,'title',i.title,'source_ref',i.source_ref,'source_system',i.source_system,'term_key',i.term_key,
    'points_possible',i.points_possible,'category_id',i.category_id,
    'category_type',case when i.source_ref like 'classroom:rle:%' then 'RLE' else cat.category_type end,
    'category_name',cat.name,'category_weight',case when i.source_ref like 'classroom:rle:%' then c.rle_weight_percent else cat.weight_percent end,
    'occurred_on',(a.starts_at at time zone 'Asia/Manila')::date,'source_title',q.title,
    'attendance_policy',case when cat.category_type='ATTENDANCE' and i.points_possible=100 then
      case when m.event_id is not null then jsonb_build_object('present',m.present_score,'late',m.late_score,'absent',m.absent_score,'excused',m.excused_score)
           when d.classroom_id is not null then jsonb_build_object('present',d.present_score,'late',d.late_score,'absent',d.absent_score,'excused',d.excused_score)
           end end,
    'policy_version',md5(coalesce(c.grading_policy::text,'')||coalesce(c.grading_terms::text,'')||c.rle_weight_percent::text)
  ) item
  from public.buklod_education_grade_items i
  join public.buklod_education_classrooms c on c.id=i.classroom_id
  left join public.buklod_education_grade_categories cat on cat.id=i.category_id and cat.classroom_id=c.id and cat.term_key=i.term_key
  left join public.buklod_classroom_attendance_mappings m on m.classroom_id=c.id and i.source_system='BUKLOD_ATTENDANCE'
    and i.source_ref='cluster-event:'||m.event_id::text and m.category_id=cat.id
  left join public.attendance_events a on a.id=m.event_id and private.buklod_classroom_event_allowed_v1(auth.uid(),c.id,m.event_id)
  left join public.buklod_classroom_attendance_defaults d on d.classroom_id=c.id and d.category_id=cat.id
  left join public.buklod_classroom_quiz_mappings qm on qm.classroom_id=c.id and i.source_system='BUKLOD_QUIZ'
    and i.source_ref='exam:'||qm.exam_id::text||':section:'||qm.section_id::text and qm.category_id=cat.id
  left join public.buklod_quiz_exams q on q.id=qm.exam_id and q.owner_user_id=auth.uid() and public.buklod_quiz_is_examiner(auth.uid())
  where c.id=p_classroom_id and c.faculty_user_id=auth.uid() and c.status='ACTIVE' and i.points_possible>0
    and (cat.id is not null or (i.source_ref like 'classroom:rle:%' and c.rle_weight_percent>0 and
      (coalesce(c.grading_policy#>>'{component_rules,rle_mode}','EQUIVALENT')='RAW')=(i.source_ref like 'classroom:rle:raw:v1:%')))
  order by i.id limit 1000
 ) x;
end; $$;
revoke all on function public.buklod_classroom_grade_import_items_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_classroom_grade_import_items_v1(uuid) to authenticated;

-- Attach only audited imported drafts to the verified roster identity. Both
-- enrollment and roster are checked at transaction end, regardless of link order.
create function private.buklod_classroom_bind_import_drafts_v1()
returns trigger language plpgsql security definer set search_path='' as $$
declare student uuid; member_id uuid;
begin
 if new.student_user_id is null then return null; end if;
 member_id:=case when tg_table_name='buklod_education_roster_members' then (to_jsonb(new)->>'id')::uuid else (to_jsonb(new)->>'roster_member_id')::uuid end;
 select r.student_user_id into student from public.buklod_education_roster_members r
 join public.buklod_education_enrollments e on e.student_user_id=r.student_user_id and e.classroom_id=r.classroom_id and e.status='ACTIVE'
 join public.buklod_education_classrooms c on c.id=r.classroom_id and c.status='ACTIVE'
 where r.roster_status='ACTIVE' and r.link_status='LINKED' and r.classroom_id=new.classroom_id
 and r.student_user_id=new.student_user_id and (e.roster_member_id is null or e.roster_member_id=r.id)
 and (member_id is null or member_id=r.id)
 and not exists(select from public.buklod_education_final_grades f where f.classroom_id=c.id
   and (f.student_user_id=r.student_user_id or f.roster_member_id=r.id) and f.status in ('RELEASED','LOCKED'));
 if student is null then return null; end if;
 update public.buklod_education_grades g set student_user_id=student,updated_at=now()
 where g.classroom_id=new.classroom_id and g.student_user_id is null and g.status='DRAFT'
  and g.roster_member_id=(select min(r.id::text)::uuid from public.buklod_education_roster_members r where r.classroom_id=g.classroom_id
    and r.student_user_id=student and r.link_status='LINKED' and r.roster_status='ACTIVE'
    group by r.classroom_id having count(*)=1 limit 1)
  and exists(select from public.buklod_education_grade_audit a where a.grade_id=g.id and a.reason like 'Workbook import: %')
  and not exists(select from public.buklod_education_grades other where other.grade_item_id=g.grade_item_id and other.student_user_id=student);
 return null;
end; $$;
revoke all on function private.buklod_classroom_bind_import_drafts_v1() from public,anon,authenticated,service_role;
create constraint trigger classroom_bind_import_roster after insert or update of student_user_id,link_status on public.buklod_education_roster_members
 deferrable initially deferred for each row execute function private.buklod_classroom_bind_import_drafts_v1();
create constraint trigger classroom_bind_import_enrollment after insert or update of student_user_id,status,roster_member_id on public.buklod_education_enrollments
 deferrable initially deferred for each row execute function private.buklod_classroom_bind_import_drafts_v1();

create function public.buklod_classroom_import_grade_rows_v1(
 p_classroom_id uuid,p_rows jsonb,p_file text,p_commit boolean default false,p_release boolean default false
) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); r jsonb; item record; member record; old_grade record;
 student_id uuid; roster_id uuid; claimed_student uuid; item_id uuid; v_score numeric; decision text; decisions jsonb:='[]'::jsonb;
 catalog jsonb; descriptor jsonb; inserted integer; existing_found boolean; new_grade_id uuid; reason text;
begin
 if actor is null then raise exception 'Sign in required'; end if;
 if p_release and not p_commit then raise exception 'Release requires an explicit commit'; end if;
 perform 1 from public.buklod_education_classrooms c where c.id=p_classroom_id
 and c.faculty_user_id=actor and c.status='ACTIVE' for update;
 if not found or not private.buklod_classroom_active_grade_owner_v1(p_classroom_id,coalesce(p_release,false)) then raise exception 'Active classroom ownership required'; end if;
 if p_rows is null or jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)>2000
 or jsonb_array_length(p_rows)=0 or length(coalesce(p_file,'')) not between 1 and 200
 then raise exception 'Invalid import batch'; end if;
 if exists(select 1 from jsonb_array_elements(p_rows) j
 group by (j->>'roster_member_id')::uuid,(j->>'item_id')::uuid having count(*)>1)
 then raise exception 'Duplicate import row'; end if;
 if octet_length(p_rows::text)>1500000 then raise exception 'Import batch too large'; end if;
 perform 1 from public.buklod_education_grade_items i where i.classroom_id=p_classroom_id
   and i.id in (select (j->>'item_id')::uuid from jsonb_array_elements(p_rows) j) order by i.id for share;
 select jsonb_object_agg(d->>'id',d) into catalog from public.buklod_classroom_grade_import_items_v1(p_classroom_id) d;
 for r in select value from jsonb_array_elements(p_rows) loop
   roster_id:=(r->>'roster_member_id')::uuid; claimed_student:=(r->>'student_id')::uuid;
   item_id:=(r->>'item_id')::uuid; v_score:=(r->>'score')::numeric;
   select rm.id,rm.student_user_id,rm.link_status into member
   from public.buklod_education_roster_members rm
   where rm.id=roster_id and rm.classroom_id=p_classroom_id and rm.roster_status='ACTIVE' for update;
   if not found then raise exception 'Roster identity is outside classroom'; end if;
   student_id:=case when member.link_status='LINKED' then member.student_user_id else null end;
   if claimed_student is distinct from student_id then raise exception 'Student link changed; preview again'; end if;
   if student_id is not null and not exists(select 1 from public.buklod_education_enrollments e
      where e.classroom_id=p_classroom_id and e.student_user_id=student_id and (e.roster_member_id is null or e.roster_member_id=roster_id) and e.status='ACTIVE')
   then raise exception 'Student is not actively enrolled'; end if;
   select i.id,i.points_possible,i.source_system,i.source_ref,i.assessment_id into item
   from public.buklod_education_grade_items i where i.id=item_id and i.classroom_id=p_classroom_id;
   if not found then raise exception 'Grade item is outside classroom'; end if;
   descriptor:=catalog->(item_id::text);
   if descriptor is null or r->>'version' is distinct from descriptor->>'version' or jsonb_typeof(r->'score') is distinct from 'number'
    or (r->>'maximum')::numeric is distinct from item.points_possible
   then raise exception 'Grade item or policy changed; preview again'; end if;
   if r->>'attendance' is not null and (r->>'attendance' not in ('present','late','absent','excused')
     or (descriptor->'attendance_policy'->>(r->>'attendance'))::numeric is distinct from v_score)
   then raise exception 'Attendance policy mismatch'; end if;
   if v_score is null or item.points_possible<=0 or not (v_score>=0 and v_score<=item.points_possible) then raise exception 'Invalid score'; end if;
   select coalesce(g.faculty_override_score,g.score) as score,g.status into old_grade from public.buklod_education_grades g
    where g.classroom_id=p_classroom_id and g.grade_item_id=item_id
     and (g.roster_member_id=roster_id or (student_id is not null and g.student_user_id=student_id))
    order by g.id limit 1 for update;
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
      reason:='Workbook import: '||p_file||'; sheet: '||left(coalesce(r->>'sheet',''),80)||'; row: '||left(coalesce(r->>'row',''),12)||
        '; column: '||left(coalesce(r->>'column',''),12)||coalesce('; attendance: '||(r->>'attendance'),'');
      insert into public.buklod_education_grades(classroom_id,grade_item_id,student_user_id,roster_member_id,score,status,feedback,updated_by,updated_at)
      values(p_classroom_id,item_id,student_id,roster_id,v_score,'DRAFT','Faculty grade import',actor,now())
      on conflict do nothing returning id into new_grade_id;
      get diagnostics inserted=row_count;
      if inserted=1 then
        insert into public.buklod_education_grade_audit(grade_id,changed_by,old_score,new_score,old_status,new_status,reason)
        values(new_grade_id,actor,null,v_score,null,'DRAFT',reason);
      end if;
      decision:=case when inserted=1 then 'IMPORTED_DRAFT' else 'CONCURRENT_CONFLICT' end;
      if inserted=1 and p_release and student_id is not null then
        perform public.buklod_education_release_grade_v1(p_grade_item_id=>item_id,p_student_user_id=>student_id,p_reason=>'Faculty approved workbook import: '||p_file);
        if not exists(select from public.buklod_education_grades g where g.id=new_grade_id and g.status='RELEASED'
          and g.score=v_score and g.student_user_id=student_id)
        then raise exception 'Grade release could not be verified'; end if;
        decision:='IMPORTED_RELEASED';
      end if;
   end if;
   decisions:=decisions||jsonb_build_array(jsonb_build_object('student_id',student_id,'roster_member_id',roster_id,'item_id',item_id,'decision',decision,'existing',old_grade.score,'status',old_grade.status));
 end loop;
 return decisions;
end; $$;
revoke all on function public.buklod_classroom_import_grade_rows_v1(uuid,jsonb,text,boolean,boolean) from public,anon,authenticated;
grant execute on function public.buklod_classroom_import_grade_rows_v1(uuid,jsonb,text,boolean,boolean) to authenticated;

-- Keep the legacy service contract for existing callers. Move the original
-- implementation behind its guard atomically, retaining its data and logic.
alter function public.buklod_classroom_roster_import_service_v1(uuid,uuid,text,jsonb) set schema private;
revoke all on function private.buklod_classroom_roster_import_service_v1(uuid,uuid,text,jsonb)
 from public,anon,authenticated,service_role;

-- The Edge handler binds p_faculty_id to getUser(). Check once before
-- downloading the file and again in the same transaction as the legacy
-- importer. A stale classroom owner ID alone must never confer access.
create function public.buklod_classroom_roster_import_service_v1(
 p_faculty_id uuid,p_classroom_id uuid,p_source_file_name text,p_rows jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.buklod_education_classrooms c
 join public.buklod_education_classroom_faculty f on f.classroom_id=c.id
 join public.profiles p on p.id=f.faculty_user_id
 join public.buklod_user_focus_app_entitlements e on e.user_id=p.id
 where c.id=p_classroom_id and c.status='ACTIVE' and p.id=p_faculty_id
   and p.is_active is true and p.user_deactivated_at is null
   and upper(f.status)='ACTIVE' and f.ended_at is null
   and lower(e.focus_app_code)='faculty' and upper(e.status)='ACTIVE'
   and public.buklod_is_active_faculty_focus_user_v1(p.id)
   and public.buklod_education_faculty_has_permission_v2(c.id,'MANAGE_ROSTER',p.id)
 for share of c,f,p,e;
 if not found then raise insufficient_privilege using message='Active roster permission required'; end if;
 if p_rows is null then return 'true'::jsonb; end if;
 return private.buklod_classroom_roster_import_service_v1(p_faculty_id,p_classroom_id,p_source_file_name,p_rows);
end $$;
revoke all on function public.buklod_classroom_roster_import_service_v1(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.buklod_classroom_roster_import_service_v1(uuid,uuid,text,jsonb) to service_role;
commit;
