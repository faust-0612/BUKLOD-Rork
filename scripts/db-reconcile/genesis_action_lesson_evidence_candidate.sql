begin;
-- Standby candidate. Do not install or enable without reviewed cutover evidence.
create table private.buklod_action_lesson_evidence_control_v1 (
 singleton boolean primary key default true check(singleton), enabled boolean not null default false
);
insert into private.buklod_action_lesson_evidence_control_v1 default values;
alter table private.buklod_action_lesson_evidence_control_v1 enable row level security;
revoke all on private.buklod_action_lesson_evidence_control_v1 from public,anon,authenticated,service_role;
-- Called only by the existing personal task page. No callable public adapter.
create function private.buklod_action_lesson_evidence_v1(p_scope uuid, p_owner uuid, p_ref text)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
 unavailable constant jsonb := '{"status":"unavailable","evidence_ref":null}';
 ambiguous constant jsonb := '{"status":"ambiguous","evidence_ref":null}';
 learner uuid := auth.uid();
 lesson uuid;
 enrollment uuid;
 stage integer;
 access jsonb;
 progress uuid;
 approval record;
 attempt record;
begin
 if learner is null or learner is distinct from p_owner
    or public.buklod_user_is_active_scope_member(p_scope,learner) is not true
    or private.buklod_action_member_faith_eligible_v1(p_scope,learner) is not true
    or p_ref !~ '^faith-lesson:[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'
 then return unavailable; end if;
 lesson := split_part(p_ref,':',2)::uuid;
 select e.id, public.buklod_formation_track_stage_code(t.id) into strict enrollment,stage
 from public.learning_lessons l
 join public.learning_tracks t on t.id=l.track_id
 join public.track_enrollments e on e.track_id=t.id and e.user_id=learner
 where l.id=lesson and l.content_ready and t.status='published'
 and public.buklod_formation_track_stage_code(t.id) between 101 and 107
 and e.status in ('active','completed');
 if public.buklod_formation_engine_v2_enabled() is not true then return unavailable; end if;
 access := public.can_access_formation_lesson_v1(lesson);
 if (access->'allowed') is distinct from 'true'::jsonb
 then return unavailable; end if;
 -- Mirror the Lesson reader’s previous-lesson check for early and legacy pacing.
 if (stage<=105 or coalesce(access->>'release_status','legacy')='legacy') and exists(
   select 1 from public.learning_lessons l
   join public.learning_lessons prev on prev.track_id=l.track_id and prev.lesson_number=l.lesson_number-1
   left join public.get_my_formation_track_lesson_status(l.track_id) s on s.lesson_id=prev.id
   where l.id=lesson and l.lesson_number>1
   and s.official_status is distinct from 'approved') then return unavailable; end if;
 begin
  select lp.id into strict progress from public.lesson_progress lp
  where lp.user_id=learner and lp.lesson_id=lesson and lp.enrollment_id=enrollment;
  select a.id,a.status into strict approval from public.buklod_scope_formation_approvals_v2 a
  where a.scope_id=p_scope and a.learner_id=learner and a.item_kind='LESSON' and a.item_id=progress;
 exception when no_data_found then return '{"status":"absent","evidence_ref":null}';
 end;
 if approval.status='APPROVED' then
  -- The writer returns attempt_id but stores no approval-to-attempt FK.
  -- A repeat or a different enrollment cannot authenticate this approval.
  select a.enrollment_id,a.review_status,a.reset_at,a.is_active_attempt into strict attempt
  from public.member_lesson_attempts a where a.user_id=learner and a.lesson_id=lesson;
  if attempt.enrollment_id is distinct from enrollment then return ambiguous; end if;
  if attempt.reset_at is not null then return jsonb_build_object('status','revoked','evidence_ref',approval.id); end if;
  if attempt.is_active_attempt is not true or attempt.review_status is distinct from 'approved'
  then return ambiguous; end if;
 elsif approval.status not in ('PENDING','REJECTED') or approval.status is null then return unavailable;
 end if;
 return jsonb_build_object('status',lower(approval.status),'evidence_ref',approval.id);
exception when too_many_rows then return ambiguous;
 when others then return unavailable; -- Isolate source failures to the evidence field.
end $$;
revoke all on function private.buklod_action_lesson_evidence_v1(uuid,uuid,text) from public,anon,authenticated,service_role;

create or replace function public.buklod_action_my_tasks_v1(p_offset integer default 0,p_status text default 'open')
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_actor uuid:=auth.uid(); v_result jsonb;
begin
 if v_actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_offset is null or p_offset<0 or p_status is null or p_status not in ('all','open','overdue','review','completed','closed') then raise exception 'Invalid filter'; end if;
 with visible as (
 select t.*,s.name scope_name,coalesce(p.full_name,'Member') assignee_name
 from private.buklod_action_tasks_v1 t join public.buklod_scopes s on s.id=t.scope_id
 left join public.profiles p on p.id=t.assignee_id
 where t.assignee_id=v_actor and private.buklod_action_member_v1(t.scope_id,v_actor)
 ), filtered as (
 select * from visible where p_status='all' or status=p_status
 or (p_status='open' and status in ('open','acknowledged','blocked','revision'))
 or (p_status='overdue' and status in ('open','acknowledged','blocked','revision') and due_date<(now() at time zone 'Asia/Manila')::date)
 ), page as (select * from filtered order by due_date,id offset p_offset limit 100)
 select jsonb_build_object('admin',false,'total',(select count(*) from filtered),
 'tasks',coalesce((select jsonb_agg(to_jsonb(q) || case when q.source_kind='faith' and q.source_ref like 'faith-lesson:%'
   and coalesce((select enabled from private.buklod_action_lesson_evidence_control_v1 where singleton),false)
   then jsonb_build_object('lesson_evidence',private.buklod_action_lesson_evidence_v1(q.scope_id,q.assignee_id,q.source_ref))
   else '{}'::jsonb end order by q.due_date,q.id) from page q),'[]'::jsonb),'scopes','[]'::jsonb) into v_result;
 return v_result;
end $$;
commit;
