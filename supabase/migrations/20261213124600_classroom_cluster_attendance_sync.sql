-- DEV: explicit event/term mapping; no source mutation or rewards.
-- Missing evidence is not an absence. Only explicit source absences are scored.
-- The shared event manager check also consults the caller's JWT. Workers have
-- no faculty JWT. Resolve the same scoped rights against the verified owner
-- for every execution path, without changing any Attendance role or policy.
create function private.buklod_classroom_event_allowed_v1(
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
revoke all on function private.buklod_classroom_event_allowed_v1(uuid,uuid,uuid)
 from public,anon,authenticated,service_role;

create function private.buklod_classroom_sync_cluster_event_v1(actor uuid,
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
revoke all on function private.buklod_classroom_sync_cluster_event_v1(uuid,uuid,uuid,uuid,numeric,numeric,numeric,numeric) from public,anon,authenticated,service_role;
create function public.buklod_classroom_sync_cluster_event_v1(
 p_classroom_id uuid,p_event_id uuid,p_category_id uuid,
 p_present numeric,p_late numeric,p_absent numeric,p_excused numeric default null
) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 return private.buklod_classroom_sync_cluster_event_v1(auth.uid(),p_classroom_id,p_event_id,p_category_id,p_present,p_late,p_absent,p_excused);
end; $$;
revoke all on function public.buklod_classroom_sync_cluster_event_v1(uuid,uuid,uuid,numeric,numeric,numeric,numeric) from public,anon,authenticated;
grant execute on function public.buklod_classroom_sync_cluster_event_v1(uuid,uuid,uuid,numeric,numeric,numeric,numeric) to authenticated;
