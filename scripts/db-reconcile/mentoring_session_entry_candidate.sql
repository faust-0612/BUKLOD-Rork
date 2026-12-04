-- Reviewed promotion only; depends on the existing timed, assessment and notification contracts.
begin;
create function public.buklod_enter_mentoring_session_v1(p_scope_id uuid,p_session_code uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); selected_id uuid;
begin
 if actor is null or not exists(select from private.buklod_mentoring_entry_cutover_v1 where singleton and enabled) then
  raise exception 'Session unavailable' using errcode='42501';
 end if;
 select s.id into selected_id from private.buklod_mentor_timed_sessions_v1 s
 join private.buklod_mentor_timed_attendees_v1 a on a.session_id=s.id and a.user_id=actor
 where s.scope_id=p_scope_id and s.join_code=p_session_code and s.state='active' and s.mentor_id<>actor;
 if selected_id is null then raise exception 'Session unavailable' using errcode='42501'; end if;
 return public.buklod_timed_mentee_check_in_v1(selected_id,p_session_code);
end $$;
revoke all on function public.buklod_enter_mentoring_session_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.buklod_enter_mentoring_session_v1(uuid,uuid) to authenticated;

create function public.buklod_my_timed_mentoring_context_v2(p_scope_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); context jsonb; sessions jsonb;
begin
 context:=public.buklod_my_timed_mentoring_context_v1(p_scope_id);
 select coalesce(jsonb_agg(
  case when s.mentor_id=actor or a.checked_in_at is not null then
   item || jsonb_build_object('lesson_id',s.lesson_id,'lesson_kind',s.lesson_kind,'enrollment_id',
     case when s.lesson_kind='canonical' then (select e.id from public.track_enrollments e
     join public.learning_lessons l on l.track_id=e.track_id
     where l.id=s.lesson_id and e.user_id=actor order by e.id limit 1) end)
  else (item - 'lesson_title') || jsonb_build_object('lesson_title','Mentoring invitation') end
  order by seq),'[]'::jsonb) into sessions
 from jsonb_array_elements(context->'sessions') with ordinality as x(item,seq)
 join private.buklod_mentor_timed_sessions_v1 s on s.id=(item->>'id')::uuid and s.scope_id=p_scope_id
 left join private.buklod_mentor_timed_attendees_v1 a on a.session_id=s.id and a.user_id=actor
 where s.mentor_id=actor or a.user_id is not null;
 return jsonb_set(context,'{sessions}',sessions);
end $$;
revoke all on function public.buklod_my_timed_mentoring_context_v2(uuid) from public,anon,authenticated;
grant execute on function public.buklod_my_timed_mentoring_context_v2(uuid) to authenticated;

create table private.buklod_mentoring_session_notice_cutover_v1(
 singleton boolean primary key check (singleton),
 enabled boolean not null default false
);
insert into private.buklod_mentoring_session_notice_cutover_v1(singleton) values(true);
alter table private.buklod_mentoring_session_notice_cutover_v1 enable row level security;
revoke all on private.buklod_mentoring_session_notice_cutover_v1 from public,anon,authenticated,service_role;

create function private.buklod_mentoring_session_notice_v1()
returns trigger language plpgsql security definer set search_path='' as $$
declare s private.buklod_mentor_timed_sessions_v1; target uuid; recipient uuid; event_kind text; body text; suffix text:='';
begin
 if not exists(select from private.buklod_mentoring_session_notice_cutover_v1 where singleton and enabled) then return new; end if;
 if tg_op='UPDATE' then
  if old.state is not distinct from new.state or new.state<>'ended_pending_evidence' then return new; end if;
  s:=new; event_kind:='mentoring_lesson_ready'; body:='Your mentoring lesson is ready to answer.';
 else
  select * into s from private.buklod_mentor_timed_sessions_v1 where id=new.session_id;
  if not found then return new; end if;
  recipient:=new.user_id;
  if tg_table_name='buklod_mentor_timed_attendees_v1' then
   event_kind:='mentoring_session_invited'; body:='You have a mentoring invitation. Ask your mentor for the Session ID.';
  else
   event_kind:='mentoring_session_verified'; body:='A mentoring lesson has been verified. Open BUKLOD Lesson for status.';
   suffix:=':'||recipient::text;
  end if;
 end if;
 -- Payload has no join code, lesson title, grade, answer, name or photo.
 for target in
  select a.user_id from private.buklod_mentor_timed_attendees_v1 a
  where a.session_id=s.id and ((event_kind='mentoring_lesson_ready' and a.attendance_confirmed_at is not null) or
   (event_kind<>'mentoring_lesson_ready' and a.user_id=recipient))
  union
  select s.mentor_id where event_kind='mentoring_session_verified'
 loop
  if public.buklod_user_is_active_scope_member(s.scope_id,target) then
   begin
    perform public.buklod_queue_notification_once_v1(target,'BUKLOD Lesson',body,event_kind,
      jsonb_build_object('scope_id',s.scope_id,'session_id',s.id),event_kind||':'||s.id::text||':'||target::text||suffix);
   exception when others then
    raise log 'Mentoring notification enqueue failed (%)',sqlstate;
   end;
  end if;
 end loop;
 return new;
end $$;
revoke all on function private.buklod_mentoring_session_notice_v1() from public,anon,authenticated,service_role;
create trigger buklod_mentoring_session_invite_v1 after insert on private.buklod_mentor_timed_attendees_v1
 for each row execute function private.buklod_mentoring_session_notice_v1();
create trigger buklod_mentoring_session_ready_v1 after update of state on private.buklod_mentor_timed_sessions_v1
 for each row execute function private.buklod_mentoring_session_notice_v1();
create trigger buklod_mentoring_session_verified_v1 after insert on private.buklod_timed_verified_mentee_v1
 for each row execute function private.buklod_mentoring_session_notice_v1();
commit;
