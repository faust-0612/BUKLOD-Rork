-- DEV candidate, after commitment + timed-session candidates. Not an activated assessment gate.
-- Existing official graders and learner rewards remain authoritative. No cash/points mutation.
begin;
create table private.buklod_timed_evidence_validation_v1 (
 session_id uuid primary key references private.buklod_mentor_timed_sessions_v1(id),
 evidence_path text not null,
 byte_sha256 text not null check(byte_sha256 ~ '^[0-9a-f]{64}$'),
 perceptual_hash bit(64) not null,
 validated_at timestamptz not null default clock_timestamp(),
 validator_version text not null check(length(validator_version) between 1 and 120)
);
create index buklod_timed_evidence_sha_v1 on private.buklod_timed_evidence_validation_v1(byte_sha256);
create table private.buklod_timed_mentee_receipts_v1 (
 session_id uuid not null references private.buklod_mentor_timed_sessions_v1(id),
 user_id uuid not null references auth.users(id),
 lesson_kind text not null check(lesson_kind in ('canonical','release')),
 lesson_id uuid not null,
 lesson_version text not null,
 source_id uuid not null,
 source_digest text not null check(source_digest ~ '^[0-9a-f]{64}$'),
 submitted_at timestamptz not null,
 confirmed_at timestamptz not null default clock_timestamp(),
 primary key(session_id,user_id),
 check(confirmed_at>=submitted_at)
);
create table private.buklod_timed_verified_mentee_v1 (
 session_id uuid not null,
 user_id uuid not null,
 lesson_kind text not null,
 lesson_id uuid not null,
 verified_at timestamptz not null default clock_timestamp(),
 primary key(session_id,user_id),
 unique(user_id,lesson_kind,lesson_id),
 foreign key(session_id,user_id) references private.buklod_timed_mentee_receipts_v1(session_id,user_id)
);
create table private.buklod_timed_reward_outbox_v1 (
 source_key text primary key,
 session_id uuid not null references private.buklod_mentor_timed_sessions_v1(id),
 mentor_id uuid not null references auth.users(id),
 mentee_id uuid references auth.users(id),
 bp integer not null check(bp>0),
 qmp integer not null check(qmp>0),
 created_at timestamptz not null default clock_timestamp(),
 state text not null default 'pending_integration' check(state='pending_integration'),
 check((mentee_id is null and bp=50 and qmp=12) or (mentee_id is not null and bp=5 and qmp=1))
);
alter table private.buklod_timed_evidence_validation_v1 enable row level security;
alter table private.buklod_timed_mentee_receipts_v1 enable row level security;
alter table private.buklod_timed_verified_mentee_v1 enable row level security;
alter table private.buklod_timed_reward_outbox_v1 enable row level security;
revoke all on private.buklod_timed_evidence_validation_v1,private.buklod_timed_mentee_receipts_v1,private.buklod_timed_verified_mentee_v1,private.buklod_timed_reward_outbox_v1 from public,anon,authenticated;
-- Trusted worker endpoint only: the worker must hash actual private bytes, check genuine teaching,
-- activity/checkpoints, consent and duplicate index (including legacy evidence). No client grants.
-- The worker itself is NOT deployed by this candidate.
create function public.buklod_attest_timed_evidence_v1(p_session_id uuid,p_path text,p_sha256 text,p_phash bit(64),p_validator_version text)
returns boolean language plpgsql security definer set search_path='' as $attest$
declare s private.buklod_mentor_timed_sessions_v1; old private.buklod_timed_evidence_validation_v1;
begin
 if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' or p_phash is null or length(trim(coalesce(p_validator_version,''))) not between 1 and 120 then
  raise exception 'Invalid worker attestation' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('buklod:mentoring:photo-duplicate-v1',0));
 if not coalesce(private.buklod_mentoring_photo_attestation_allowed_v1(p_session_id,p_path,p_sha256,p_phash),false) then return false; end if;
 select * into s from private.buklod_mentor_timed_sessions_v1 where id=p_session_id for update;
 if not found or s.state<>'ended_pending_evidence' or s.evidence_submitted_at is null or s.evidence_path is distinct from p_path or s.mentor_checkpoint_at is null or s.mentor_checkpoint_at<s.started_at+interval '10 minutes' or s.ended_at<s.mentor_checkpoint_at+interval '5 minutes' or not exists(select 1 from private.buklod_mentor_timed_attendees_v1 a where a.session_id=s.id and a.checkpoint_at>=a.checked_in_at+interval '10 minutes' and a.attendance_confirmed_at>=greatest(a.checked_in_at+interval '20 minutes',a.checkpoint_at+interval '5 minutes') and a.attendance_confirmed_at<=s.ended_at) or not exists(select 1 from storage.objects o where o.bucket_id='buklod-mentoring-evidence' and o.name=p_path) then
  raise exception 'Evidence unavailable' using errcode='42501'; end if;
 select * into old from private.buklod_timed_evidence_validation_v1 where session_id=s.id;
 if found then return old.evidence_path=p_path and old.byte_sha256=p_sha256 and old.perceptual_hash=p_phash; end if;
 -- Conservative near-duplicate match: hold for review, not auto-fail learners.
 if exists(select 1 from private.buklod_timed_evidence_validation_v1 e where e.byte_sha256=p_sha256 or bit_count(e.perceptual_hash # p_phash)<=6) then return false; end if;
 insert into private.buklod_timed_evidence_validation_v1(session_id,evidence_path,byte_sha256,perceptual_hash,validator_version)
 values(s.id,p_path,p_sha256,p_phash,trim(p_validator_version));
 return true;
end; $attest$;
revoke all on function public.buklod_attest_timed_evidence_v1(uuid,text,text,bit,text) from public,anon,authenticated;
grant execute on function public.buklod_attest_timed_evidence_v1(uuid,text,text,bit,text) to service_role;
-- Fingerprint exact submitted answers, reflection, source id and timestamp.
create function private.buklod_timed_response_digest_v1(p_id uuid,p_answers jsonb,p_reflection text,p_submitted timestamptz)
returns text language sql stable set search_path='' as $digest$
 select encode(sha256(convert_to(jsonb_build_array(p_id,p_answers,p_reflection,extract(epoch from p_submitted))::text,'UTF8')),'hex');
$digest$;
revoke all on function private.buklod_timed_response_digest_v1(uuid,jsonb,text,timestamptz) from public,anon,authenticated;
-- Capture a timely independent confirmation, bound to current official assessment data.
-- Evidence can still be processing; a receipt is not verification or a reward.
create function public.buklod_confirm_timed_mentoring_v1(p_session_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $confirm$
declare actor uuid:=auth.uid(); s private.buklod_mentor_timed_sessions_v1; receipt private.buklod_timed_mentee_receipts_v1;
 v_source_id uuid; answers jsonb; reflection text; submitted timestamptz; ts timestamptz; current_digest text; progress_id uuid; release_status text;
begin
 if actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
 perform private.buklod_timed_lock_users_v1(array[actor]);
 select * into s from private.buklod_mentor_timed_sessions_v1 where id=p_session_id for update;
 if not found or s.mentor_id=actor or s.state<>'ended_pending_evidence' or s.evidence_submitted_at is null
 or not public.buklod_user_is_active_scope_member(s.scope_id,actor)
 or not exists(select 1 from private.buklod_mentor_timed_attendees_v1 a where a.session_id=s.id and a.user_id=actor and a.checked_in_at>=s.started_at and a.checkpoint_at>=a.checked_in_at+interval '10 minutes' and a.attendance_confirmed_at>=a.checked_in_at+interval '20 minutes' and a.attendance_confirmed_at>=a.checkpoint_at+interval '5 minutes' and a.attendance_confirmed_at<=s.ended_at)
 then raise exception 'Independent attended session required' using errcode='42501'; end if;
 select * into receipt from private.buklod_timed_mentee_receipts_v1 where session_id=s.id and user_id=actor;
 if found and exists(select 1 from private.buklod_timed_verified_mentee_v1 v where v.session_id=s.id and v.user_id=actor) then return jsonb_build_object('confirmed_at',receipt.confirmed_at,'state','confirmation_received'); end if;
 ts:=clock_timestamp();
 if ts>s.ended_at+interval '48 hours' then
  if receipt.session_id is not null then return jsonb_build_object('confirmed_at',receipt.confirmed_at,'state','confirmation_received'); end if;
  raise exception 'Confirmation window expired';
 end if;
 if private.buklod_timed_lesson_version_v1(s.lesson_kind,s.lesson_id) is distinct from s.lesson_version then raise exception 'Lesson version changed; contact support'; end if;
 if s.lesson_kind='canonical' then
  select r.id,r.question_answers,r.reflection_text,r.submitted_at,p.id into v_source_id,answers,reflection,submitted,progress_id
  from public.learning_lesson_responses r join public.lesson_progress p on p.user_id=r.user_id and p.lesson_id=r.lesson_id and p.enrollment_id=r.enrollment_id
  where r.user_id=actor and r.lesson_id=s.lesson_id and r.submitted_at>=s.ended_at and r.submitted_at<=ts
  order by r.updated_at desc limit 1;
  if v_source_id is null then raise exception 'Submit the official assessment and reflection first'; end if;
 else
  select r.id,r.question_answers,r.reflection_text,r.submitted_at,r.status into v_source_id,answers,reflection,submitted,release_status
  from public.mentoring_release_submissions r where r.user_id=actor and r.release_id=s.lesson_id and r.submitted_at>=s.ended_at and r.submitted_at<=ts
  and r.status in ('approved','pending_admin') order by r.submitted_at desc limit 1;
  if v_source_id is null then raise exception 'Submit the official release assessment first'; end if;

 end if;
 if v_source_id is null or jsonb_typeof(answers) is distinct from 'array' or jsonb_array_length(answers)<>4 or length(trim(coalesce(reflection,'')))<20 or submitted<s.ended_at or submitted>ts then
  raise exception 'Exact submitted assessment required'; end if;
 current_digest:=private.buklod_timed_response_digest_v1(v_source_id,answers,reflection,submitted);
 -- Capture timely independent confirmation without requiring the asynchronous grader to
 -- have completed. A confirmation is not approval. Bind to the actual saved response.
 if not exists(select 1 from private.buklod_mentoring_assessment_cutover_v1 c where c.singleton and c.enabled)
 or not exists(select 1 from private.buklod_mentoring_response_bindings_v1 b
 where b.kind=s.lesson_kind and b.source_id=v_source_id and b.user_id=actor and b.lesson_id=s.lesson_id
 and b.lesson_version=s.lesson_version and b.scope_id=s.scope_id and b.mode='mentored' and b.session_id=s.id
 and b.response_digest=current_digest and b.bound_at=submitted and b.deadline>=ts)
 then raise exception 'Exact timely mentoring response receipt required' using errcode='42501'; end if;
 if receipt.session_id is not null and receipt.source_id=v_source_id and receipt.source_digest=current_digest and receipt.submitted_at=submitted then return jsonb_build_object('confirmed_at',receipt.confirmed_at,'state','confirmation_received'); end if;
 -- Explicit reconfirmation of a revised, still-timely response only. Existing verified credits cannot be replaced.
 insert into private.buklod_timed_mentee_receipts_v1(session_id,user_id,lesson_kind,lesson_id,lesson_version,source_id,source_digest,submitted_at,confirmed_at)
 values(s.id,actor,s.lesson_kind,s.lesson_id,s.lesson_version,v_source_id,current_digest,submitted,ts)
 on conflict(session_id,user_id) do update set source_id=excluded.source_id,source_digest=excluded.source_digest,submitted_at=excluded.submitted_at,confirmed_at=excluded.confirmed_at;
 update private.buklod_mentoring_finalize_attempts_v1 set result='pending',attempts=0,next_attempt_at=clock_timestamp()
 where session_id=s.id and user_id=actor and result in ('pending','needs_review');
 return jsonb_build_object('confirmed_at',ts,'state','confirmation_received');
end; $confirm$;
revoke all on function public.buklod_confirm_timed_mentoring_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_confirm_timed_mentoring_v1(uuid) to authenticated;
-- Finalization reads canonical official approval again. Delayed official review does not
-- discard a timely immutable receipt. Source changes cannot silently replace that receipt.
create function public.buklod_finalize_timed_mentee_v1(p_session_id uuid,p_mentee_id uuid)
returns boolean language plpgsql security definer set search_path='' as $finalize$
declare s private.buklod_mentor_timed_sessions_v1; receipt private.buklod_timed_mentee_receipts_v1; verified boolean:=false; inserted uuid;
begin
 if not exists(select 1 from private.buklod_mentoring_assessment_cutover_v1 c where c.singleton and c.enabled)
 or not exists(select 1 from private.buklod_mentoring_worker_cutover_v1 c where c.singleton and c.enabled)
 then return false; end if;
 if p_mentee_id is null or p_session_id is null then return false; end if;
 perform private.buklod_timed_lock_users_v1(array[p_mentee_id]);
 select * into s from private.buklod_mentor_timed_sessions_v1 where id=p_session_id for update;
 if not found or s.state<>'ended_pending_evidence' then return false; end if;
 select * into receipt from private.buklod_timed_mentee_receipts_v1 where session_id=s.id and user_id=p_mentee_id;
 if not found or p_mentee_id=s.mentor_id or receipt.lesson_kind<>s.lesson_kind or receipt.lesson_id<>s.lesson_id or receipt.lesson_version<>s.lesson_version
 or receipt.submitted_at<s.ended_at or receipt.confirmed_at>s.ended_at+interval '48 hours'
 or not exists(select 1 from private.buklod_timed_evidence_validation_v1 e where e.session_id=s.id and e.evidence_path=s.evidence_path)
 or not exists(select 1 from private.buklod_mentor_timed_attendees_v1 a where a.session_id=s.id and a.user_id=p_mentee_id and a.checkpoint_at>=a.checked_in_at+interval '10 minutes' and a.attendance_confirmed_at>=a.checked_in_at+interval '20 minutes' and a.attendance_confirmed_at>=a.checkpoint_at+interval '5 minutes' and a.attendance_confirmed_at<=s.ended_at)
 or private.buklod_timed_lesson_version_v1(s.lesson_kind,s.lesson_id) is distinct from s.lesson_version
 then return false; end if;
 if s.lesson_kind='canonical' then
  select exists(select 1 from public.learning_lesson_responses r
   join public.lesson_progress p on p.user_id=r.user_id and p.lesson_id=r.lesson_id and p.enrollment_id=r.enrollment_id
   join public.member_lesson_attempts a on a.user_id=r.user_id and a.lesson_id=r.lesson_id and a.enrollment_id=r.enrollment_id
   where r.id=receipt.source_id and r.user_id=p_mentee_id and r.lesson_id=s.lesson_id and p.completed_at>=receipt.submitted_at
   and a.review_status='approved' and a.is_active_attempt=true and a.reset_at is null and a.admin_reviewed_at>=receipt.submitted_at
   and private.buklod_timed_response_digest_v1(r.id,r.question_answers,r.reflection_text,r.submitted_at)=receipt.source_digest)
   into verified;
 else
  select exists(select 1 from public.mentoring_release_submissions r where r.id=receipt.source_id and r.user_id=p_mentee_id and r.release_id=s.lesson_id and r.status='approved' and r.reviewed_at>=receipt.submitted_at
    and private.buklod_timed_response_digest_v1(r.id,r.question_answers,r.reflection_text,r.submitted_at)=receipt.source_digest
    and jsonb_typeof(r.question_answers)='array' and jsonb_array_length(r.question_answers)=4
    and not exists(select 1 from jsonb_array_elements_text(r.question_answers) with ordinality a(answer,n)
      where not exists(select 1 from public.buklod_ai_validation_attempts v where v.user_id=p_mentee_id
       and v.question_id='formation:'||s.lesson_id::text||':generated:'||a.n::text
       and v.answer_hash=public._buklod_ai_answer_hash_v1(a.answer)
       and v.status='acceptable' and v.fail_open=false and v.model like 'gemini-%' and v.created_at>=s.ended_at and v.created_at<=r.reviewed_at))
    and exists(select 1 from public.buklod_ai_validation_attempts v where v.user_id=p_mentee_id
       and v.question_id='formation:'||s.lesson_id::text||':reflection'
       and v.answer_hash=public._buklod_ai_answer_hash_v1(r.reflection_text)
       and v.status='acceptable' and v.fail_open=false and v.model like 'gemini-%' and v.created_at>=s.ended_at and v.created_at<=r.reviewed_at)) into verified;
 end if;
 if not verified then return false; end if;
 -- The finalization worker candidate installs this binding helper. Full candidate set required.
 if not coalesce(private.buklod_timed_receipt_binding_ok_v1(s.id,p_mentee_id),false) then return false; end if;
 insert into private.buklod_timed_verified_mentee_v1(session_id,user_id,lesson_kind,lesson_id)
 values(s.id,p_mentee_id,s.lesson_kind,s.lesson_id) on conflict do nothing returning user_id into inserted;
 if inserted is null then return exists(select 1 from private.buklod_timed_verified_mentee_v1 v where v.session_id=s.id and v.user_id=p_mentee_id); end if;
 -- Durable idempotent queue only. This is NOT an actual BP or QMP credit.
 insert into private.buklod_timed_reward_outbox_v1(source_key,session_id,mentor_id,mentee_id,bp,qmp)
 values('mentor_session:'||s.id::text,s.id,s.mentor_id,null,50,12),
 ('mentor_session_mentee:'||s.id::text||':'||p_mentee_id::text,s.id,s.mentor_id,p_mentee_id,5,1)
 on conflict(source_key) do nothing;
 return true;
end; $finalize$;
revoke all on function public.buklod_finalize_timed_mentee_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.buklod_finalize_timed_mentee_v1(uuid,uuid) to service_role;
-- Role-scoped assessment status; no private photo or response contents returned.
create function public.buklod_my_timed_confirmation_v1(p_session_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $status$
declare actor uuid:=auth.uid(); s private.buklod_mentor_timed_sessions_v1;
begin
 if actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select * into s from private.buklod_mentor_timed_sessions_v1 where id=p_session_id;
 if not found or not public.buklod_user_is_active_scope_member(s.scope_id,actor) or (s.mentor_id<>actor and not exists(select 1 from private.buklod_mentor_timed_attendees_v1 a where a.session_id=s.id and a.user_id=actor)) then raise exception 'Session unavailable' using errcode='42501'; end if;
 return jsonb_build_object('evidence_received',s.evidence_submitted_at is not null,
 'evidence_validated',exists(select 1 from private.buklod_timed_evidence_validation_v1 e where e.session_id=s.id and e.evidence_path=s.evidence_path),
 'confirmed',exists(select 1 from private.buklod_timed_mentee_receipts_v1 r where r.session_id=s.id and r.user_id=actor),
 'verified',exists(select 1 from private.buklod_timed_verified_mentee_v1 v where v.session_id=s.id and v.user_id=actor),
 'verified_count',case when s.mentor_id=actor then (select count(*) from private.buklod_timed_verified_mentee_v1 v where v.session_id=s.id) else null end,
 'deadline',s.ended_at+interval '48 hours','reward_state','not_credited_by_candidate');
end; $status$;
revoke all on function public.buklod_my_timed_confirmation_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_my_timed_confirmation_v1(uuid) to authenticated;
commit;
