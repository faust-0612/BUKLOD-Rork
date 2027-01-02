-- Pending DEV only. Requires the deployed timed lifecycle. No cutover, award,
-- publication or official attendance changes. Never backfill a missing start.
begin;
set local lock_timeout = '3s';
alter table private.buklod_mentor_timed_sessions_v1
  add column offline_claim jsonb,
  drop constraint buklod_mentor_timed_sessions_v1_state_check,
  add constraint buklod_mentor_timed_sessions_v1_state_check check (
    (state in ('active','ended_pending_evidence','cancelled') and offline_claim is null)
    or (state='offline_review' and offline_claim is not null and ended_at is null and mentor_checkpoint_at is null)
  );

-- Private proof may be uploaded only to the exact actor/session/photo path
-- reserved at review intake. Do not grant a bucket-wide read or update.
create function private.buklod_offline_proof_allowed_v1(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists(
    select from private.buklod_mentor_timed_sessions_v1 s
    where s.mentor_id=auth.uid() and s.state='offline_review' and s.evidence_path is null
      and p_path=s.mentor_id::text||'/'||s.id::text||'/'||(s.offline_claim->>'photo')||'.jpg'
      and public.buklod_user_is_active_scope_member(s.scope_id,auth.uid())
      and public.has_capability(auth.uid(),'mentor')
      and exists(select from private.buklod_mentoring_entry_cutover_v1 where singleton and enabled)
  );
$$;
revoke all on function private.buklod_offline_proof_allowed_v1(text) from public,anon,authenticated;
grant execute on function private.buklod_offline_proof_allowed_v1(text) to authenticated;
create policy "Exact owned offline teaching review photo" on storage.objects for insert to authenticated
  with check (bucket_id='buklod-mentoring-evidence' and private.buklod_offline_proof_allowed_v1(name));

-- A wholly disconnected session has NO authoritative clock or independent
-- check-ins. Preserve its private evidence, separate from timed verification.
-- It creates no attendee, entitlement, check-in, notification or reward.
create function public.buklod_offline_mentoring_review_v1(
 p_scope_id uuid,p_request_id uuid,p_kind text,p_lesson_id uuid,p_roster uuid[],
 p_venue text,p_summary text,p_started timestamptz,p_midpoint timestamptz,
 p_ended timestamptz,p_uncertain boolean,p_photo uuid,p_consent boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); ctx jsonb; roster uuid[]; claim jsonb; path text;
 s private.buklod_mentor_timed_sessions_v1; version text;
begin
 if actor is null or p_consent is distinct from true then raise insufficient_privilege;end if;
 if not exists(select from private.buklod_mentoring_entry_cutover_v1 where singleton and enabled)
 then raise exception 'Entry disabled' using errcode='55000';end if;
 if p_scope_id is null or p_request_id is null or p_photo is null or p_lesson_id is null
 or p_kind is null or p_kind not in ('release','canonical') or coalesce(cardinality(p_roster),0) not between 1 and 50
 or actor=any(p_roster) or array_position(p_roster,null) is not null
 or length(trim(coalesce(p_summary,''))) not between 20 and 2000 or length(trim(coalesce(p_venue,''))) not between 4 and 200
 or p_started is null or p_midpoint is null or p_ended is null or not isfinite(p_started) or not isfinite(p_ended)
 or p_midpoint<p_started+interval '10 minutes' or p_ended<p_midpoint+interval '5 minutes'
 or p_ended<p_started+interval '20 minutes' or p_ended>clock_timestamp()
 then raise exception 'Invalid review request' using errcode='22023';end if;
 select array_agg(distinct x order by x) into roster from unnest(p_roster) x;
 if cardinality(roster)<>cardinality(p_roster) then raise invalid_parameter_value;end if;
 perform private.buklod_timed_lock_users_v1(array_append(roster,actor));
 ctx:=public.buklod_my_timed_mentoring_context_v2(p_scope_id);
 if (ctx->>'can_teach')::boolean is distinct from true
 or not exists(select from jsonb_array_elements(ctx->'lessons') l where l->>'id'=p_lesson_id::text and l->>'kind'=p_kind)
 or exists(select from unnest(roster) u where not exists(
   select from jsonb_array_elements(ctx->'learners') l where l->>'id'=u::text))
 then raise insufficient_privilege;end if;
 claim:=jsonb_build_object('started',extract(epoch from p_started),'checkpoint',extract(epoch from p_midpoint),
   'ended',extract(epoch from p_ended),'uncertain',coalesce(p_uncertain,true),'roster',roster,'photo',p_photo);
 select * into s from private.buklod_mentor_timed_sessions_v1
  where mentor_id=actor and request_id=p_request_id for update;
 if found then
   if s.state<>'offline_review' or s.scope_id<>p_scope_id or s.lesson_id<>p_lesson_id
   or s.lesson_kind<>p_kind or s.offline_claim is distinct from claim or s.summary is distinct from trim(p_summary)
   or s.venue<>trim(p_venue) then raise exception 'Request reused with different details' using errcode='22023';end if;
 else
   if exists(select from unnest(roster) u where private.buklod_timed_next_start_v1(u)>p_started)
   then raise exception 'Learner interval not satisfied' using errcode='22023';end if;
   version:=private.buklod_timed_lesson_version_v1(p_kind,p_lesson_id);
   if version is null then raise insufficient_privilege;end if;
   insert into private.buklod_mentor_timed_sessions_v1
    (mentor_id,scope_id,lesson_kind,lesson_id,lesson_version,request_id,venue,summary,state,offline_claim)
   values(actor,p_scope_id,p_kind,p_lesson_id,version,p_request_id,trim(p_venue),trim(p_summary),'offline_review',claim)
   returning * into s;
 end if;
 path:=actor::text||'/'||s.id::text||'/'||p_photo::text||'.jpg';
 if s.evidence_path is null and exists(select from storage.objects o where o.bucket_id='buklod-mentoring-evidence' and o.name=path)
 then
   -- Storage supplies object ownership and metadata. Enforce the same JPEG
   -- ceiling as the 700,000-character local base64 envelope before ACK.
   if not exists(select from storage.objects o
     where o.bucket_id='buklod-mentoring-evidence' and o.name=path and o.owner_id=actor::text
       and o.metadata->>'mimetype'='image/jpeg' and case when o.metadata->>'size' ~ '^[0-9]{1,6}$'
         then (o.metadata->>'size')::int between 1 and 525000 else false end)
   then raise exception 'Invalid private mentoring evidence' using errcode='22023'; end if;
   update private.buklod_mentor_timed_sessions_v1 set evidence_path=path,evidence_submitted_at=clock_timestamp()
    where id=s.id and state='offline_review' returning * into s;
 end if;
 return jsonb_build_object('request_id',s.request_id,'session_id',s.id,'state',s.state,
   'attached',s.evidence_path is not distinct from path);
end $$;
revoke all on function public.buklod_offline_mentoring_review_v1(uuid,uuid,text,uuid,uuid[],text,text,timestamptz,timestamptz,timestamptz,boolean,uuid,boolean) from public,anon,authenticated;
grant execute on function public.buklod_offline_mentoring_review_v1(uuid,uuid,text,uuid,uuid[],text,text,timestamptz,timestamptz,timestamptz,boolean,uuid,boolean) to authenticated;

-- If the server already has a real start, midpoint and independent attendance,
-- the local end can only shorten the deadline. Delayed checkpoints without
-- supporting server evidence cannot be converted into historical attendance.
create function public.buklod_end_saved_mentoring_v1(p_session_id uuid,p_summary text,p_ended timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s private.buklod_mentor_timed_sessions_v1; result jsonb;
begin
 if auth.uid() is null then raise insufficient_privilege;end if;
 select * into s from private.buklod_mentor_timed_sessions_v1 where id=p_session_id and mentor_id=auth.uid() for update;
 if not found or public.buklod_user_is_active_scope_member(s.scope_id,auth.uid()) is distinct from true
  or public.has_capability(auth.uid(),'mentor') is distinct from true then raise insufficient_privilege;end if;
 if s.state='ended_pending_evidence' then
   if p_ended is distinct from s.ended_at or trim(p_summary) is distinct from s.summary
    then raise exception 'Already ended with different details' using errcode='22023';end if;
   return jsonb_build_object('session_id',s.id,'ended_at',s.ended_at,'deadline',s.ended_at+interval '48 hours');
 end if;
 if s.state<>'active' or p_ended is null or p_ended>clock_timestamp() or p_ended<s.started_at+interval '20 minutes'
 or s.mentor_checkpoint_at is null or p_ended<s.mentor_checkpoint_at+interval '5 minutes'
 or not exists(select from private.buklod_mentor_timed_attendees_v1 a where a.session_id=s.id
     and a.checked_in_at>=s.started_at and a.checkpoint_at>=a.checked_in_at+interval '10 minutes'
     and a.attendance_confirmed_at>=greatest(a.checked_in_at+interval '20 minutes',a.checkpoint_at+interval '5 minutes')
     and a.attendance_confirmed_at<=p_ended)
 or exists(select from private.buklod_mentor_timed_attendees_v1 a where a.session_id=s.id and a.attendance_confirmed_at>p_ended)
 then raise exception 'Server time or attendance not established' using errcode='22023';end if;
 result:=public.buklod_end_timed_mentoring_v1(s.id,p_summary);
 if result->>'state' is distinct from 'ended_pending_evidence' then raise exception 'End not confirmed';end if;
 update private.buklod_mentor_timed_sessions_v1 set ended_at=p_ended where id=s.id and state='ended_pending_evidence';
 return result||jsonb_build_object('ended_at',p_ended,'deadline',p_ended+interval '48 hours');
end $$;
revoke all on function public.buklod_end_saved_mentoring_v1(uuid,text,timestamptz) from public,anon,authenticated;
grant execute on function public.buklod_end_saved_mentoring_v1(uuid,text,timestamptz) to authenticated;

-- The official release submitter calls the R4 validator. With PostgreSQL's
-- default variable_conflict=error its local answer_hash masks the column.
-- Rename only that local and its matching reference. Preserve the deployed
-- lesson checks, attempt lifetime, decisions, overrides, ACL and search path.
do $validator$
declare
  original text:=pg_catalog.pg_get_functiondef('public.assert_buklod_response_validated_v1(text,text)'::regprocedure);
  declaration constant text:='answer_hash text:=public._buklod_ai_answer_hash_v1(p_response);';
  predicate constant text:='a.answer_hash=answer_hash';
begin
  if cardinality(string_to_array(original,declaration))<>2
    or cardinality(string_to_array(original,predicate))<>2
    or position('v_answer_hash' in original)>0
  then raise exception 'Response validator changed. Review its current definition before applying offline mentoring.';
  end if;
  execute replace(replace(original,declaration,'v_'||declaration),predicate,'a.answer_hash=v_answer_hash');
end $validator$;

-- Compare-and-set around the existing official submission functions. Preserve
-- their RLS/validation/financial behavior and never overwrite new online work.
create function public.buklod_sync_mentoring_answer_v1(p_owner uuid,p_scope uuid,p_session_id uuid,p_kind text,
 p_lesson_id uuid,p_enrollment_id uuid,p_expected timestamptz,p_answers jsonb,p_reflection text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare response uuid; previous timestamptz; saved jsonb; reflection text; current_status text; decision jsonb; result jsonb;
begin
 if auth.uid() is null or p_owner is distinct from auth.uid() then raise insufficient_privilege;end if;
 if p_lesson_id is null or p_kind is null or p_kind not in ('canonical','release') or p_answers is null or p_reflection is null
 then raise invalid_parameter_value;end if;
 perform pg_advisory_xact_lock(hashtextextended('buklod:mentoring:answer:'||p_owner::text||':'||p_lesson_id::text,0));
 if p_session_id is not null then
   decision:=public.buklod_my_mentoring_assessment_access_v1(p_scope,p_kind,p_lesson_id);
   if decision->>'session_id' is distinct from p_session_id::text or decision->>'mode' is distinct from 'mentored'
    or decision->>'allowed' is distinct from 'true' or decision->>'enforced' is distinct from 'true'
    or (decision->>'deadline') is null or not isfinite((decision->>'deadline')::timestamptz)
    or (decision->>'deadline')::timestamptz<=clock_timestamp() then raise insufficient_privilege;end if;
 end if;
 if p_kind='canonical' then
   select r.id,r.submitted_at,r.question_answers,r.reflection_text into response,previous,saved,reflection
    from public.learning_lesson_responses r where r.user_id=p_owner and r.lesson_id=p_lesson_id;
 else
   select r.submission_id,r.submitted_at,r.question_answers,r.reflection_text,r.submission_status into response,previous,saved,reflection,current_status
    from public.get_my_mentoring_releases_v2() r where r.release_id=p_lesson_id;
   if not found then raise insufficient_privilege;end if;
 end if;
 if previous is not null and saved=p_answers and reflection=p_reflection then
   return jsonb_build_object('response_id',response,'lesson_id',p_lesson_id,'replayed',true);
 end if;
 if previous is distinct from p_expected or current_status in ('approved','pending_admin')
  then raise exception 'Response superseded' using errcode='22023';end if;
 if p_kind='canonical' then
   result:=public.complete_my_formation_lesson_v2(p_enrollment_id,p_lesson_id,p_answers,p_reflection);
   if result->>'ok' is distinct from 'true' then raise exception 'Missing official completion receipt';end if;
   response:=(result->>'response_id')::uuid;
 else
   response:=public.submit_mentoring_release_response_v2(p_lesson_id,p_answers,p_reflection,'fil');
 end if;
 if response is null then raise exception 'Missing official submission receipt';end if;
 return jsonb_build_object('response_id',response,'lesson_id',p_lesson_id);
end $$;
revoke all on function public.buklod_sync_mentoring_answer_v1(uuid,uuid,uuid,text,uuid,uuid,timestamptz,jsonb,text) from public,anon,authenticated;
grant execute on function public.buklod_sync_mentoring_answer_v1(uuid,uuid,uuid,text,uuid,uuid,timestamptz,jsonb,text) to authenticated;
commit;
