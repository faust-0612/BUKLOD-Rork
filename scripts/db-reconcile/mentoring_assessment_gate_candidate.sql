-- DEV candidate only, install after commitment, timed session, verification and exemption candidates.
-- Separate activation from financial cutover. Keep disabled until end-to-end compatibility and
-- pre-activation pending submissions, old RPCs, offline replay and official completion paths are reconciled.
begin;
create table private.buklod_mentoring_assessment_cutover_v1(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 activated_at timestamptz,
 check(not enabled or activated_at is not null)
);
insert into private.buklod_mentoring_assessment_cutover_v1(singleton,enabled) values(true,false);
alter table private.buklod_mentoring_assessment_cutover_v1 enable row level security;
revoke all on private.buklod_mentoring_assessment_cutover_v1 from public,anon,authenticated,service_role;

-- Exact decision, not a new entitlement. Do not expose other learner/session information.
create function private.buklod_mentoring_assessment_access_v1(p_user uuid,p_scope uuid,p_kind text,p_lesson uuid)
returns jsonb language plpgsql stable set search_path='' as $access$
declare s private.buklod_mentor_timed_sessions_v1; stage integer; track uuid; lesson_no integer; enabled boolean; start_at timestamptz;
begin
 select c.enabled,c.activated_at into enabled,start_at from private.buklod_mentoring_assessment_cutover_v1 c where c.singleton=true;
 if p_user is null or p_scope is null or p_lesson is null or p_kind is null or p_kind not in ('canonical','release') then return jsonb_build_object('allowed',false,'reason','INVALID_REQUEST'); end if;
 if not coalesce(private.buklod_exemption_member_v1(p_user,p_scope),false) then return jsonb_build_object('allowed',false,'reason','CLUSTER_OR_COMMITMENT_REQUIRED'); end if;
 if p_kind='canonical' then
  select t.stage_code::integer,l.track_id,l.lesson_number into stage,track,lesson_no from public.learning_lessons l join public.learning_tracks t on t.id=l.track_id
  where l.id=p_lesson and l.content_ready=true and t.status='published' and t.stage_code::text in ('101','102','103','104','105');
 else
  select r.stage_code into stage from public.mentoring_lesson_releases r where r.id=p_lesson and r.status='published' and r.stage_code in (106,107)
  and r.release_date<=(now() at time zone 'Asia/Manila')::date and exists(select 1 from public.mentoring_release_recipients rr where rr.release_id=r.id and rr.user_id=p_user);
 end if;
 if stage is null or not coalesce((public.buklod_formation_evaluate_stage_access(p_user,stage)->>'access_allowed')::boolean,false) then return jsonb_build_object('allowed',false,'reason','OFFICIAL_STAGE_ACCESS_REQUIRED'); end if;
 if p_kind='canonical' and exists(select 1 from public.learning_lessons l where l.track_id=track and l.is_required=true and l.lesson_number<lesson_no
 and not exists(select 1 from public.member_lesson_attempts a where a.user_id=p_user and a.lesson_id=l.id and a.review_status='approved' and a.is_active_attempt=true and a.reset_at is null))
 then return jsonb_build_object('allowed',false,'reason','PREVIOUS_LESSON_REQUIRED'); end if;
 if private.buklod_has_mentoring_exemption_v1(p_user,p_scope) then return jsonb_build_object('allowed',true,'reason','APPROVED_EXEMPTION','mode','independent','enforced',coalesce(enabled,false)); end if;
 select q.* into s from private.buklod_mentor_timed_sessions_v1 q
 join private.buklod_mentor_timed_attendees_v1 a on a.session_id=q.id and a.user_id=p_user
 join private.buklod_timed_evidence_validation_v1 e on e.session_id=q.id and e.evidence_path=q.evidence_path
 where q.scope_id=p_scope and q.mentor_id<>p_user and q.lesson_kind=p_kind and q.lesson_id=p_lesson
 and q.state='ended_pending_evidence' and (not coalesce(enabled,false) or q.started_at>=start_at)
 and q.lesson_version=private.buklod_timed_lesson_version_v1(p_kind,p_lesson)
 and a.checked_in_at>=q.started_at and a.attendance_confirmed_at>=a.checked_in_at+interval '20 minutes' and a.attendance_confirmed_at<=q.ended_at
 and now()<=q.ended_at+interval '48 hours'
 order by q.ended_at desc,q.id limit 1;
 if found then return jsonb_build_object('allowed',true,'reason','ATTENDED_AND_EVIDENCE_VALIDATED','mode','mentored','session_id',s.id,'deadline',s.ended_at+interval '48 hours','enforced',coalesce(enabled,false)); end if;
 return jsonb_build_object('allowed',false,'reason','VERIFIED_ATTENDANCE_OR_EXEMPTION_REQUIRED','enforced',coalesce(enabled,false));
end; $access$;
revoke all on function private.buklod_mentoring_assessment_access_v1(uuid,uuid,text,uuid) from public,anon,authenticated;
create function public.buklod_my_mentoring_assessment_access_v1(p_scope uuid,p_kind text,p_lesson uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $myaccess$
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 return private.buklod_mentoring_assessment_access_v1(auth.uid(),p_scope,p_kind,p_lesson);
end; $myaccess$;
revoke all on function public.buklod_my_mentoring_assessment_access_v1(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.buklod_my_mentoring_assessment_access_v1(uuid,text,uuid) to authenticated;
-- Server-owned authorization receipt, tied to the exact response digest and scope.
-- A later approval may occur after 48h only for a response accepted within the window.
create table private.buklod_mentoring_response_bindings_v1(
 kind text not null check(kind in ('canonical','release')),
 source_id uuid not null,
 user_id uuid not null references auth.users(id),
 lesson_id uuid not null,
 scope_id uuid not null references public.buklod_scopes(id),
 lesson_version text not null,
 mode text not null check(mode in ('independent','mentored')),
 session_id uuid references private.buklod_mentor_timed_sessions_v1(id),
 response_digest text not null check(response_digest ~ '^[0-9a-f]{64}$'),
 bound_at timestamptz not null,
 deadline timestamptz,
 primary key(kind,source_id),
 check((mode='independent' and session_id is null and deadline is null) or (mode='mentored' and session_id is not null and deadline is not null and bound_at<=deadline))
);
alter table private.buklod_mentoring_response_bindings_v1 enable row level security;
revoke all on private.buklod_mentoring_response_bindings_v1 from public,anon,authenticated;
create index buklod_mentoring_response_binding_user_v1 on private.buklod_mentoring_response_bindings_v1(user_id,lesson_id,kind);

-- Candidate response guard: only changes to learner-authored responses, not approval status changes.
-- Preserves legacy behavior while switch is disabled. Final completion guards must be reconciled
-- against historical pending records and verified before activation. Canonical and numbered releases use same decision.
create function private.buklod_mentoring_response_guard_v1()
returns trigger language plpgsql security definer set search_path='' as $responseguard$
declare actor uuid:=auth.uid(); scope_id uuid; kind text; lesson uuid; decision jsonb; eligible_scopes uuid[]; server_time timestamptz; version text;
begin
 if not exists(select 1 from private.buklod_mentoring_assessment_cutover_v1 c where c.singleton and c.enabled) then return new; end if;
 if tg_table_name='learning_lesson_responses' then
  kind:='canonical';lesson:=new.lesson_id;
  if tg_op='UPDATE' then
   if old.id is distinct from new.id or old.user_id is distinct from new.user_id or old.lesson_id is distinct from new.lesson_id then raise exception 'Assessment identity cannot change' using errcode='42501'; end if;
  end if;
  if not exists(select 1 from public.learning_lessons l join public.learning_tracks t on t.id=l.track_id where l.id=lesson and t.stage_code::text in ('101','102','103','104','105')) then return new; end if;
  if tg_op='UPDATE' then
   if old.user_id is not distinct from new.user_id and old.lesson_id is not distinct from new.lesson_id and old.enrollment_id is not distinct from new.enrollment_id and old.question_answers is not distinct from new.question_answers and old.reflection_text is not distinct from new.reflection_text and old.submitted_at is not distinct from new.submitted_at then return new; end if;
  end if;
 elsif tg_table_name='mentoring_release_submissions' then
  kind:='release';lesson:=new.release_id;
  if tg_op='UPDATE' then
   if old.id is distinct from new.id or old.user_id is distinct from new.user_id or old.release_id is distinct from new.release_id then raise exception 'Assessment identity cannot change' using errcode='42501'; end if;
  end if;
  if not exists(select 1 from public.mentoring_lesson_releases r where r.id=lesson and r.stage_code in (106,107)) then return new; end if;
  if tg_op='UPDATE' then
   if old.user_id is not distinct from new.user_id and old.release_id is not distinct from new.release_id and old.question_answers is not distinct from new.question_answers and old.reflection_text is not distinct from new.reflection_text and old.response_text is not distinct from new.response_text and old.submitted_at is not distinct from new.submitted_at then return new; end if;
  end if;
 else raise exception 'Unexpected assessment guard source'; end if;
 if actor is null or actor<>new.user_id then raise exception 'Assessment must be submitted by learner' using errcode='42501'; end if;
 scope_id:=public.buklod_get_formation_entry_scope_v1('LESSON');
 if scope_id is null and kind='release' then
  -- Periodic release legacy route has no entry context. Only an unambiguous eligible Cluster is allowed.
  select array_agg(s.id order by s.id) into eligible_scopes from public.buklod_scopes s
  where s.scope_type='CLUSTER' and s.status='ACTIVE' and public.buklod_user_is_active_scope_member(s.id,actor)
  and coalesce((private.buklod_mentoring_assessment_access_v1(actor,s.id,kind,lesson)->>'allowed')::boolean,false);
  if cardinality(eligible_scopes)=1 then scope_id:=eligible_scopes[1]; end if;
 end if;
 decision:=private.buklod_mentoring_assessment_access_v1(actor,scope_id,kind,lesson);
 if not coalesce((decision->>'allowed')::boolean,false) then raise exception 'Mentoring prerequisite not satisfied' using errcode='42501',detail=coalesce(decision->>'reason','UNKNOWN'); end if;
 if new.id is null then raise exception 'Response identifier required'; end if;
 -- Keep canonical grader's transaction timestamps comparable; separately enforce wall-clock deadline.
 server_time:=now();
 if tg_when='BEFORE' and decision->>'mode'='mentored' and clock_timestamp()>(decision->>'deadline')::timestamptz then raise exception 'Mentoring assessment window expired'; end if;
 version:=private.buklod_timed_lesson_version_v1(kind,lesson);
  -- BEFORE validates and server-stamps; AFTER binds the actual persisted identity.
 -- ON CONFLICT DO UPDATE may discard the proposed INSERT id entirely.
 if tg_when='BEFORE' then
  new.submitted_at:=server_time;
  return new;
 end if;
 if new.submitted_at is distinct from server_time then raise exception 'Assessment timestamp not server-stamped' using errcode='42501'; end if;
 insert into private.buklod_mentoring_response_bindings_v1(kind,source_id,user_id,lesson_id,scope_id,lesson_version,mode,session_id,response_digest,bound_at,deadline)
 values(kind,new.id,actor,lesson,scope_id,version,decision->>'mode',(decision->>'session_id')::uuid,
 private.buklod_timed_response_digest_v1(new.id,new.question_answers,new.reflection_text,new.submitted_at),server_time,(decision->>'deadline')::timestamptz)
 on conflict on constraint buklod_mentoring_response_bindings_v1_pkey do update set scope_id=excluded.scope_id,lesson_version=excluded.lesson_version,mode=excluded.mode,session_id=excluded.session_id,response_digest=excluded.response_digest,bound_at=excluded.bound_at,deadline=excluded.deadline
 where private.buklod_mentoring_response_bindings_v1.user_id=excluded.user_id and private.buklod_mentoring_response_bindings_v1.lesson_id=excluded.lesson_id;
 if not found then raise exception 'Assessment identity changed' using errcode='42501'; end if;
 return new;
end; $responseguard$;
revoke all on function private.buklod_mentoring_response_guard_v1() from public,anon,authenticated;
create trigger buklod_mentoring_response_guard_v1 before insert or update on public.learning_lesson_responses for each row execute function private.buklod_mentoring_response_guard_v1();
create trigger buklod_mentoring_release_response_guard_v1 before insert or update on public.mentoring_release_submissions for each row execute function private.buklod_mentoring_response_guard_v1();
-- Persist the receipt before existing cluster approval enqueue and the release completion guard.
create trigger aaa_buklod_mentoring_response_binding_v1 after insert or update on public.learning_lesson_responses for each row execute function private.buklod_mentoring_response_guard_v1();
create trigger aaa_buklod_mentoring_release_binding_v1 after insert or update on public.mentoring_release_submissions for each row execute function private.buklod_mentoring_response_guard_v1();

-- Recheck the accepted response, not an arbitrary caller-supplied approval timestamp.
-- A pending legacy response without a binding is intentionally not grandfathered by timestamp:
-- migrate/reconcile genuine pre-cutover pending approvals before enabling this switch.
create function private.buklod_mentoring_binding_valid_v1(p_kind text,p_source uuid,p_user uuid,p_lesson uuid,p_answers jsonb,p_reflection text,p_submitted timestamptz)
returns boolean language plpgsql stable set search_path='' as $bound$
declare b private.buklod_mentoring_response_bindings_v1; cutover private.buklod_mentoring_assessment_cutover_v1;
begin
 select * into cutover from private.buklod_mentoring_assessment_cutover_v1 where singleton=true;
 if not found or not cutover.enabled then return true; end if;
 select * into b from private.buklod_mentoring_response_bindings_v1 where kind=p_kind and source_id=p_source and user_id=p_user and lesson_id=p_lesson;
 if not found or b.bound_at<cutover.activated_at or b.bound_at is distinct from p_submitted
 or b.response_digest is distinct from private.buklod_timed_response_digest_v1(p_source,p_answers,p_reflection,p_submitted)
 or b.lesson_version is distinct from private.buklod_timed_lesson_version_v1(p_kind,p_lesson)
 or not coalesce(private.buklod_exemption_member_v1(p_user,b.scope_id),false) then return false; end if;
 if b.mode='independent' then return coalesce(private.buklod_has_mentoring_exemption_v1(p_user,b.scope_id),false); end if;
 return exists(select 1 from private.buklod_mentor_timed_sessions_v1 s
 join private.buklod_mentor_timed_attendees_v1 a on a.session_id=s.id and a.user_id=p_user
 join private.buklod_timed_evidence_validation_v1 e on e.session_id=s.id and e.evidence_path=s.evidence_path
 where s.id=b.session_id and s.scope_id=b.scope_id and s.mentor_id<>p_user and s.lesson_kind=p_kind and s.lesson_id=p_lesson and s.lesson_version=b.lesson_version
 and s.state='ended_pending_evidence' and s.started_at>=cutover.activated_at
 and b.bound_at>=s.ended_at and b.bound_at<=s.ended_at+interval '48 hours'
 and a.checked_in_at>=s.started_at and a.attendance_confirmed_at>=a.checked_in_at+interval '20 minutes' and a.attendance_confirmed_at<=s.ended_at);
end; $bound$;
revoke all on function private.buklod_mentoring_binding_valid_v1(text,uuid,uuid,uuid,jsonb,text,timestamptz) from public,anon,authenticated;

create function private.buklod_mentoring_completion_guard_v1()
returns trigger language plpgsql security definer set search_path='' as $completion$
declare source record; lesson uuid; stage integer;
begin
 if not exists(select 1 from private.buklod_mentoring_assessment_cutover_v1 c where c.singleton and c.enabled) then return new; end if;
 if tg_table_name='lesson_progress' then
  if new.completed_at is null and new.submitted_for_validation_at is null then return new; end if;
  if tg_op='UPDATE' then
   if new.completed_at is not distinct from old.completed_at and new.submitted_for_validation_at is not distinct from old.submitted_for_validation_at
   and new.user_id is not distinct from old.user_id and new.lesson_id is not distinct from old.lesson_id and new.enrollment_id is not distinct from old.enrollment_id then return new; end if;
   if new.completed_at is null and new.submitted_for_validation_at is not distinct from old.submitted_for_validation_at then return new; end if;
  end if;
  lesson:=new.lesson_id;
 elsif tg_table_name='member_lesson_attempts' then
  if new.review_status is distinct from 'approved' or new.reset_at is not null then return new; end if;
  if tg_op='UPDATE' then
   if old.review_status='approved' and old.reset_at is null and new.user_id is not distinct from old.user_id and new.lesson_id is not distinct from old.lesson_id and new.enrollment_id is not distinct from old.enrollment_id and new.is_active_attempt is not distinct from old.is_active_attempt then return new; end if;
  end if;
  lesson:=new.lesson_id;
 elsif tg_table_name='mentoring_release_submissions' then
  if new.status is distinct from 'approved' then return new; end if;
  if tg_op='UPDATE' then
   if old.status='approved' and new.user_id is not distinct from old.user_id and new.release_id is not distinct from old.release_id and new.question_answers is not distinct from old.question_answers and new.reflection_text is not distinct from old.reflection_text and new.submitted_at is not distinct from old.submitted_at then return new; end if;
  end if;
  if not exists(select 1 from public.mentoring_lesson_releases r where r.id=new.release_id and r.stage_code in (106,107)) then return new; end if;
  if not private.buklod_mentoring_binding_valid_v1('release',new.id,new.user_id,new.release_id,new.question_answers,new.reflection_text,new.submitted_at) then raise exception 'Official release approval requires an authorized mentoring assessment receipt' using errcode='42501'; end if;
  return new;
 else raise exception 'Unexpected formation completion source'; end if;
 if not exists(select 1 from public.learning_lessons l join public.learning_tracks t on t.id=l.track_id where l.id=lesson and t.stage_code::text in ('101','102','103','104','105')) then return new; end if;
 select r.* into source from public.learning_lesson_responses r where r.user_id=new.user_id and r.lesson_id=lesson and r.enrollment_id=new.enrollment_id order by r.updated_at desc limit 1;
 if not found or not private.buklod_mentoring_binding_valid_v1('canonical',source.id,new.user_id,lesson,source.question_answers,source.reflection_text,source.submitted_at) then raise exception 'Official completion requires an authorized mentoring assessment receipt' using errcode='42501'; end if;
 return new;
end; $completion$;
revoke all on function private.buklod_mentoring_completion_guard_v1() from public,anon,authenticated;
create trigger buklod_mentoring_progress_guard_v1 before insert or update on public.lesson_progress for each row execute function private.buklod_mentoring_completion_guard_v1();
create trigger buklod_mentoring_attempt_guard_v1 before insert or update on public.member_lesson_attempts for each row execute function private.buklod_mentoring_completion_guard_v1();
-- Alphabetic order: existing response guard must record receipt before release approval guard.
create trigger zz_buklod_mentoring_release_completion_guard_v1 after insert or update on public.mentoring_release_submissions for each row execute function private.buklod_mentoring_completion_guard_v1();

commit;
