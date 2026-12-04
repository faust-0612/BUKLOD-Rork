-- No real data. Privileged fixture setup advances recorded timestamps instead of sleeping 20 minutes.
-- Candidate RPCs, triggers, leases, hashes, outboxes, and constraints are not mocked.
-- Lifecycle-only enrollment and notification fixture. Finance uses its own queue sink.
create table public.track_enrollments(id uuid primary key,track_id uuid,user_id uuid);
create table private.fixture_mentoring_notice(recipient uuid,kind text,payload jsonb,dedupe text primary key);
create function public.buklod_queue_notification_once_v1(u uuid,t text,b text,k text,d jsonb,s text)
returns uuid language plpgsql as $fixture_queue$
begin
 insert into private.fixture_mentoring_notice values(u,k,d,s) on conflict do nothing;
 return gen_random_uuid();
end $fixture_queue$;

do $flow$
declare
 m uuid:='00000000-0000-4000-8000-000000000001'; a uuid:='00000000-0000-4000-8000-000000000002'; b uuid:='00000000-0000-4000-8000-000000000003'; outsider uuid:='00000000-0000-4000-8000-000000000004';
 sc uuid:='00000000-0000-4000-8000-000000000010'; lesson uuid:='00000000-0000-4000-8000-000000000030';
 enrollment uuid:='00000000-0000-4000-8000-000000000050'; req uuid:=gen_random_uuid(); j jsonb; sid uuid; code uuid; u uuid; path text; h text:=repeat('a',64); hash bit(64):=repeat('01',32)::bit(64); receipt jsonb; att timestamp with time zone;
begin
 if public.buklod_finalize_mentoring_batch_v1(25)->>'status'<>'disabled' or public.buklod_claim_mentoring_photo_v1()->>'state'<>'disabled' then raise exception 'Disabled worker failed';end if;
 foreach u in array array[m,a,b] loop
  perform set_config('request.jwt.claim.sub',u::text,false);
  receipt:=public.buklod_accept_mentoring_commitment_v1(sc,'20261202.v1');
  if receipt->>'accepted_at' is null then raise exception 'Commitment receipt not persisted';end if;
  if public.buklod_accept_mentoring_commitment_v1(sc,'20261202.v1')->>'accepted_at' is distinct from receipt->>'accepted_at' then raise exception 'Commitment retry changed timestamp';end if;
 end loop;
 perform set_config('fixture.scope',sc::text,false);
 perform set_config('request.jwt.claim.sub',m::text,false);
 -- The production entry guard must remain fail-closed until explicit cutover.
 begin
  perform public.buklod_start_timed_mentoring_v1(sc,'canonical',lesson,array[a,b],'Synthetic venue',req);
  raise exception 'DISABLED_ENTRY_ACCEPTED' using errcode='XX000';
 exception when object_not_in_prerequisite_state then null;end;
 -- Enable only the disposable synthetic fixture; production remains unchanged.
 update private.buklod_mentoring_entry_cutover_v1 set enabled=true where singleton;
 update private.buklod_mentoring_session_notice_cutover_v1 set enabled=true where singleton;
 update private.buklod_mentoring_assessment_cutover_v1 set enabled=true,activated_at=now()-interval '2 hours';
 update private.buklod_mentoring_worker_cutover_v1 set enabled=true;
 update private.buklod_mentoring_photo_cutover_v1 set enabled=true;
 j:=public.buklod_start_timed_mentoring_v1(sc,'canonical',lesson,array[a,b],'Synthetic venue',req);sid:=(j->>'session_id')::uuid;code:=(j->>'join_code')::uuid;
 if sid is null or code is null then raise exception 'Session start failed';end if;
 if (select count(*) from private.fixture_mentoring_notice where kind='mentoring_session_invited')<>2 then raise exception 'Expected exactly two private invites';end if;
 if (public.buklod_start_timed_mentoring_v1(sc,'canonical',lesson,array[b,a],'Synthetic venue',req)->>'session_id')::uuid is distinct from sid then raise exception 'Start retry not idempotent';end if;
 begin
  perform public.buklod_start_timed_mentoring_v1(sc,'canonical',lesson,array[a],'Synthetic venue',gen_random_uuid());
  raise exception 'OVERLAP_ACCEPTED' using errcode='XX000';
 exception when raise_exception then null;end;
 begin
  perform public.buklod_end_timed_mentoring_v1(sid,'Synthetic teaching summary more than twenty characters');
  raise exception 'EARLY_END_ACCEPTED' using errcode='XX000';
 exception when raise_exception then null;end;
 perform set_config('request.jwt.claim.sub',outsider::text,false);
 begin
  perform public.buklod_enter_mentoring_session_v1(sc,code);
  raise exception 'Outsider check-in accepted';
 exception when insufficient_privilege then null;end;
 foreach u in array array[a,b] loop
  perform set_config('request.jwt.claim.sub',u::text,false);
  j:=public.buklod_my_timed_mentoring_context_v2(sc)->'sessions'->0;
  if j ? 'lesson_id' or j->>'lesson_title' is distinct from 'Mentoring invitation' or j->>'join_code' is not null then raise exception 'Lesson or code disclosed before check-in';end if;
  insert into public.track_enrollments values(gen_random_uuid(),(select track_id from public.learning_lessons where id=lesson),u);
  begin
   perform public.buklod_enter_mentoring_session_v1(sc,gen_random_uuid());
   raise exception 'Wrong code was accepted';
  exception when insufficient_privilege then null;end;
  perform public.buklod_enter_mentoring_session_v1(sc,code);
  j:=public.buklod_my_timed_mentoring_context_v2(sc)->'sessions'->0;
  if j->>'lesson_id' is distinct from lesson::text or j->>'enrollment_id' is null or j->>'join_code' is not null then raise exception 'Member could not open exact lesson safely';end if;
  if public.buklod_my_timed_mentoring_context_v1(sc)->'sessions'->0->>'join_code' is not null then raise exception 'Join code leaked';end if;
  begin
   perform public.buklod_timed_mentoring_checkpoint_v1(sid);
   raise exception 'EARLY_CHECKPOINT_ACCEPTED' using errcode='XX000';
  exception when raise_exception then null;end;
 end loop;
 -- Only isolated test owner may backdate synthetic data.
 update private.buklod_mentor_timed_sessions_v1 set started_at=clock_timestamp()-interval '25 minutes' where id=sid;
 update private.buklod_mentor_timed_attendees_v1 set checked_in_at=clock_timestamp()-interval '24 minutes' where session_id=sid;
 foreach u in array array[m,a,b] loop
  perform set_config('request.jwt.claim.sub',u::text,false);
  perform public.buklod_timed_mentoring_checkpoint_v1(sid);
 end loop;
 update private.buklod_mentor_timed_sessions_v1 set mentor_checkpoint_at=clock_timestamp()-interval '6 minutes' where id=sid;
 update private.buklod_mentor_timed_attendees_v1 set checkpoint_at=clock_timestamp()-interval '6 minutes' where session_id=sid;
 foreach u in array array[a,b] loop
  perform set_config('request.jwt.claim.sub',u::text,false);
  perform public.buklod_timed_mentee_attendance_v1(sid);
 end loop;
 perform set_config('request.jwt.claim.sub',m::text,false);
 perform public.buklod_end_timed_mentoring_v1(sid,'Synthetic teaching summary more than twenty characters');
 if (select count(*) from private.fixture_mentoring_notice where kind='mentoring_lesson_ready')<>2 then raise exception 'Missing lesson-ready notification';end if;
 -- Shift completed test session 1 minute into the past so transaction time is not an obstacle.
 update private.buklod_mentor_timed_attendees_v1 set checked_in_at=checked_in_at-interval '1 minute',checkpoint_at=checkpoint_at-interval '1 minute',attendance_confirmed_at=attendance_confirmed_at-interval '1 minute' where session_id=sid;
 update private.buklod_mentor_timed_sessions_v1 set started_at=started_at-interval '1 minute',mentor_checkpoint_at=mentor_checkpoint_at-interval '1 minute',ended_at=ended_at-interval '1 minute' where id=sid;
 if private.buklod_timed_next_start_v1(a) is distinct from (select ended_at+interval '1 hour' from private.buklod_mentor_timed_sessions_v1 where id=sid) then raise exception 'First interval not one hour';end if;
 path:=m::text||'/'||sid::text||'/synthetic.jpg';
 if not public.buklod_timed_evidence_upload_allowed_v1(path) then raise exception 'Owned evidence upload denied';end if;
 perform set_config('request.jwt.claim.sub',a::text,false);
 if public.buklod_timed_evidence_upload_allowed_v1(path) then raise exception 'Cross-account evidence upload allowed';end if;
 perform set_config('request.jwt.claim.sub',m::text,false);
 insert into storage.objects values('buklod-mentoring-evidence',path);
 perform public.buklod_attach_timed_mentoring_evidence_v1(sid,path,true);
 if public.buklod_attest_timed_evidence_v1(sid,path,h,hash,'fixture') then raise exception 'Direct attestation bypass';end if;
 j:=public.buklod_claim_mentoring_photo_v1();
 if j->>'state'<>'claimed' or j->>'path'<>path then raise exception 'Evidence claim failed';end if;
 if public.buklod_finish_mentoring_photo_v1(path,gen_random_uuid(),'hashed',h,hash)->>'state'<>'stale' then raise exception 'Stale lease accepted';end if;
 if public.buklod_finish_mentoring_photo_v1(path,(j->>'lease')::uuid,'hashed',h,hash)->>'state'<>'verified' then raise exception 'Evidence worker did not attest';end if;
 foreach u in array array[a,b] loop
  perform set_config('request.jwt.claim.sub',u::text,false);
  perform public.fixture_submit(lesson,enrollment,'["synthetic one","synthetic two","synthetic three","synthetic four"]','Synthetic reflection more than twenty characters');
  insert into public.lesson_progress(user_id,lesson_id,enrollment_id,submitted_for_validation_at) values(u,lesson,enrollment,now());
  receipt:=public.buklod_confirm_timed_mentoring_v1(sid);
  if receipt->>'state'<>'confirmation_received' then raise exception 'Timely confirmation failed';end if;
  if public.buklod_finalize_timed_mentee_v1(sid,u) then raise exception 'Ungraded assessment finalized';end if;
  -- Explicit revision must be reconfirmed before official grader approval.
  perform public.fixture_submit(lesson,enrollment,'["revised one","synthetic two","synthetic three","synthetic four"]','Synthetic revised reflection more than twenty characters');
  if private.buklod_timed_receipt_binding_ok_v1(sid,u) then raise exception 'Stale receipt accepted';end if;
  perform public.buklod_confirm_timed_mentoring_v1(sid);
  insert into public.member_lesson_attempts(user_id,lesson_id,enrollment_id,review_status,is_active_attempt,admin_reviewed_at) values(u,lesson,enrollment,'approved',true,clock_timestamp());
  update public.lesson_progress set completed_at=clock_timestamp() where user_id=u and lesson_id=lesson;
 end loop;
 j:=public.buklod_finalize_mentoring_batch_v1(25);
 if (j->>'verified')::int<>2 then raise exception 'Finalization batch failed: %',j;end if;
 if (select count(*) from private.fixture_mentoring_notice where kind='mentoring_session_verified')<>4 then raise exception 'Missing scoped verified notices';end if;
 if exists(select from private.fixture_mentoring_notice n where n.payload<>jsonb_build_object('scope_id',sc,'session_id',sid) or n.recipient=outsider) then raise exception 'Notice leaked private fields or recipients';end if;
 if has_function_privilege('anon','public.buklod_enter_mentoring_session_v1(uuid,uuid)','EXECUTE') or has_function_privilege('anon','public.buklod_my_timed_mentoring_context_v2(uuid)','EXECUTE') then raise exception 'Unexpected anonymous execution';end if;
 if not public.buklod_finalize_timed_mentee_v1(sid,a) then raise exception 'Finalization retry failed';end if;
 if (select count(*) from private.buklod_timed_reward_outbox_v1 where session_id=sid)<>3 or (select sum(bp) from private.buklod_timed_reward_outbox_v1 where session_id=sid)<>60 or (select sum(qmp) from private.buklod_timed_reward_outbox_v1 where session_id=sid)<>14 then raise exception 'Reward queue group count/rates mismatch';end if;
 if (select state from private.buklod_mentoring_publication_queue_v1 where session_id=sid)<>'awaiting_consent' then raise exception 'Publication consent default failed';end if;
 foreach u in array array[m,a,b] loop
  perform set_config('request.jwt.claim.sub',u::text,false);
  perform public.buklod_set_my_mentoring_public_consent_v1(sid,true,false);
 end loop;
 if (select state from private.buklod_mentoring_publication_queue_v1 where session_id=sid)<>'ready_for_identity_review' then raise exception 'Recognition queue did not reach review';end if;
 perform public.buklod_set_my_mentoring_public_consent_v1(sid,false,false);
 if (select state from private.buklod_mentoring_publication_queue_v1 where session_id=sid)<>'withheld' then raise exception 'Consent withdrawal failed';end if;
 if has_function_privilege('authenticated','public.buklod_attest_timed_evidence_v1(uuid,text,text,bit,text)','EXECUTE') or has_function_privilege('authenticated','public.buklod_finalize_timed_mentee_v1(uuid,uuid)','EXECUTE') or has_table_privilege('authenticated','private.buklod_timed_reward_outbox_v1','SELECT') then raise exception 'Privileged path exposed';end if;
end; $flow$;
