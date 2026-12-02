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
-- Candidate response guard: only changes to learner-authored responses, not approval status changes.
-- Preserves legacy behavior while switch is disabled. Final completion guards must be reconciled
-- separately before this switch may be enabled. Canonical and numbered releases use same decision.
create function private.buklod_mentoring_response_guard_v1()
returns trigger language plpgsql security definer set search_path='' as $responseguard$
declare actor uuid:=auth.uid(); scope_id uuid; kind text; lesson uuid; decision jsonb; eligible_scopes uuid[];
begin
 if not exists(select 1 from private.buklod_mentoring_assessment_cutover_v1 c where c.singleton and c.enabled) then return new; end if;
 if tg_table_name='learning_lesson_responses' then
  kind:='canonical';lesson:=new.lesson_id;
  if not exists(select 1 from public.learning_lessons l join public.learning_tracks t on t.id=l.track_id where l.id=lesson and t.stage_code::text in ('101','102','103','104','105')) then return new; end if;
  if tg_op='UPDATE' then
   if old.user_id is not distinct from new.user_id and old.lesson_id is not distinct from new.lesson_id and old.enrollment_id is not distinct from new.enrollment_id and old.question_answers is not distinct from new.question_answers and old.reflection_text is not distinct from new.reflection_text and old.submitted_at is not distinct from new.submitted_at then return new; end if;
  end if;
 elsif tg_table_name='mentoring_release_submissions' then
  kind:='release';lesson:=new.release_id;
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
 return new;
end; $responseguard$;
revoke all on function private.buklod_mentoring_response_guard_v1() from public,anon,authenticated;
create trigger buklod_mentoring_response_guard_v1 before insert or update on public.learning_lesson_responses for each row execute function private.buklod_mentoring_response_guard_v1();
create trigger buklod_mentoring_release_response_guard_v1 before insert or update on public.mentoring_release_submissions for each row execute function private.buklod_mentoring_response_guard_v1();
commit;
