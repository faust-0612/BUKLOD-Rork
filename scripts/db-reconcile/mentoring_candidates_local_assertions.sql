-- Run inside the rollback-only local candidate installation, never as a standalone production test.
do $test$
declare f text; t text; policy_enabled boolean; response text; result jsonb;
begin
 for t in select unnest(array[
 'buklod_mentor_timed_sessions_v1','buklod_mentor_timed_attendees_v1','buklod_mentoring_commitment_v1',
 'buklod_timed_evidence_validation_v1','buklod_timed_mentee_receipts_v1','buklod_timed_verified_mentee_v1',
 'buklod_timed_reward_outbox_v1','buklod_mentoring_exemptions_v1','buklod_mentoring_exemption_audit_v1',
 'buklod_mentoring_response_bindings_v1','buklod_mentor_accountability_v1','buklod_mentoring_activity_attribution_v1',
 'buklod_mentoring_public_consent_v1','buklod_mentoring_publication_queue_v1','buklod_mentoring_extended_receipts_v1','buklod_mentoring_faithful_initial_v1','buklod_mentoring_reward_review_v1','buklod_mentoring_finalize_attempts_v1','buklod_mentoring_dispatch_attempts_v1','buklod_mentoring_dispatch_cutover_v1','buklod_mentoring_dispatch_review_audit_v1','buklod_mentoring_photo_cutover_v1','buklod_mentoring_photo_jobs_v1','buklod_mentoring_worker_cutover_v1','buklod_mentee_reminder_cutover_v1','buklod_mentee_reminder_delivery_v1'])
 loop
  if not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and c.relname=t and c.relrowsecurity) then raise exception 'Missing private RLS: %',t; end if;
  if has_table_privilege('authenticated','private.'||t,'SELECT') or has_table_privilege('authenticated','private.'||t,'INSERT') or has_table_privilege('authenticated','private.'||t,'UPDATE') or has_table_privilege('anon','private.'||t,'SELECT') then raise exception 'Direct private table access: %',t; end if;
 end loop;
 for f in select unnest(array[
 'public.buklod_attest_timed_evidence_v1(uuid,text,text,bit,text)',
 'public.buklod_finalize_timed_mentee_v1(uuid,uuid)',
 'public.buklod_credit_verified_mentoring_reward_v1(text)',
 'public.buklod_claim_mentoring_exemption_review_v1(uuid,uuid,uuid)',
 'public.buklod_finish_mentoring_exemption_ai_v1(uuid,uuid,text,text)',
 'public.buklod_reconcile_mentor_accountability_v1(uuid)',
 'public.buklod_reconcile_mentor_accountability_batch_v1(integer)',
 'public.buklod_credit_mentoring_activity_share_v1(text,uuid,text)',
 'public.buklod_credit_faithful_mentor_initial_v1(uuid)',
 'public.buklod_finalize_mentoring_batch_v1(integer)',
 'public.buklod_dispatch_mentoring_rewards_v1(integer)',
 'public.buklod_claim_mentoring_photo_v1()',
 'public.buklod_finish_mentoring_photo_v1(text,uuid,text,text,bit)',
 'public.buklod_dispatch_mentee_reminders_v1(integer)'])
 loop
  if has_function_privilege('anon',f,'EXECUTE') or has_function_privilege('authenticated',f,'EXECUTE') or not has_function_privilege('service_role',f,'EXECUTE') then raise exception 'Service-only privilege mismatch: %',f; end if;
 end loop;
 for f in select unnest(array[
 'public.buklod_start_timed_mentoring_v1(uuid,text,uuid,uuid[],text,uuid)',
 'public.buklod_confirm_timed_mentoring_v1(uuid)',
 'public.buklod_my_mentoring_assessment_access_v1(uuid,text,uuid)',
 'public.buklod_prepare_mentoring_exemption_v1(uuid,text,text,text,integer,text,text,boolean)',
 'public.buklod_set_my_mentoring_public_consent_v1(uuid,boolean,boolean)',
 'public.buklod_my_cluster_mentee_progress_v1(uuid)'])
 loop
  if has_function_privilege('anon',f,'EXECUTE') or not has_function_privilege('authenticated',f,'EXECUTE') then raise exception 'Member privilege mismatch: %',f; end if;
 end loop;
 if (select enabled from private.buklod_mentoring_assessment_cutover_v1 where singleton) or
    (select enabled from private.buklod_timed_reward_cutover_v1 where singleton) or
    (select enabled from private.buklod_mentor_accountability_cutover_v1 where singleton) or
    (select enabled from private.buklod_mentoring_share_cutover_v1 where singleton) or
 (select enabled from private.buklod_mentoring_extended_reward_cutover_v1 where singleton) or
 (select enabled from private.buklod_mentoring_worker_cutover_v1 where singleton)
 then raise exception 'Cutover enabled unexpectedly'; end if;
 result:=public.buklod_credit_verified_mentoring_reward_v1('synthetic:never-credit');
 if result->>'state' is distinct from 'disabled' then raise exception 'Financial disabled path failed'; end if;
 result:=public.buklod_reconcile_mentor_accountability_batch_v1(100);
 if result->>'status' is distinct from 'disabled' then raise exception 'Accountability disabled path failed'; end if;
 result:=public.buklod_credit_mentoring_activity_share_v1('daily_bible',null,'synthetic');
 if result->>'state' is distinct from 'disabled' then raise exception 'Share disabled path failed'; end if;
 result:=public.buklod_credit_faithful_mentor_initial_v1(null);
 if result->>'state' is distinct from 'disabled' then raise exception 'Achievement disabled path failed'; end if;
 if public.buklod_finalize_timed_mentee_v1(null,null) is distinct from false then raise exception 'Direct finalizer disabled path failed'; end if;
 if not exists(select 1 from pg_trigger where tgrelid='public.learning_lesson_responses'::regclass and tgname='aaa_buklod_mentoring_response_binding_v1' and (tgtype::int & 2)=0) then raise exception 'Persisted-response AFTER binding missing'; end if;
 result:=public.buklod_finalize_mentoring_batch_v1(25);
 if result->>'status' is distinct from 'disabled' then raise exception 'Finalization disabled path failed'; end if;
 result:=public.buklod_dispatch_mentee_reminders_v1(25);
 if result->>'status' is distinct from 'disabled' then raise exception 'Reminder disabled path failed'; end if;
 if has_function_privilege('authenticated','private.buklod_cluster_mentee_progress_for_actor_v1(uuid,uuid)','EXECUTE') or has_function_privilege('anon','private.buklod_cluster_mentee_progress_for_actor_v1(uuid,uuid)','EXECUTE') then raise exception 'Private report helper exposed'; end if;
 if (select enabled from private.buklod_mentoring_dispatch_cutover_v1 where singleton) then raise exception 'Dispatch unexpectedly enabled'; end if;
 result:=public.buklod_dispatch_mentoring_rewards_v1(25);
 if result->>'status' is distinct from 'disabled' then raise exception 'Dispatch disabled path failed'; end if;
 if (select enabled from private.buklod_mentoring_photo_cutover_v1 where singleton) then raise exception 'Photo worker unexpectedly enabled'; end if;
 result:=public.buklod_claim_mentoring_photo_v1();
 if result->>'state' is distinct from 'disabled' then raise exception 'Photo worker disabled path failed'; end if;
 if not exists(select 1 from storage.buckets b where b.id='buklod-mentoring-exemption-proof' and b.public=false and b.file_size_limit=5242880) then raise exception 'Private proof bucket missing'; end if;
 if private.buklod_timed_lesson_version_v1('canonical','00000000-0000-0000-0000-000000000000'::uuid) is not null then raise exception 'Missing lesson incorrectly fingerprinted'; end if;
 if private.buklod_timed_next_start_v1('00000000-0000-0000-0000-000000000000'::uuid) is not null then raise exception 'Unexpected empty history cooldown'; end if;
 response:=private.buklod_timed_response_digest_v1('00000000-0000-0000-0000-000000000001'::uuid,'["a"]'::jsonb,'reflection', '2026-12-01T00:00:00Z'::timestamptz);
 if response is null or length(response)<>64 or response=private.buklod_timed_response_digest_v1('00000000-0000-0000-0000-000000000001'::uuid,'["b"]'::jsonb,'reflection','2026-12-01T00:00:00Z'::timestamptz) then raise exception 'Response digest not content-bound'; end if;
 if exists(select 1 from private.buklod_timed_reward_outbox_v1) or exists(select 1 from private.buklod_mentoring_publication_queue_v1) then raise exception 'Smoke test unexpectedly queued side effects'; end if;
end; $test$;
-- Run actor-bound RPCs with no authenticated subject; must fail.
set local role authenticated;
select set_config('request.jwt.claim.sub','',true);
select set_config('request.jwt.claims','{}',true);
do $negative$
begin
 begin
  perform public.buklod_my_cluster_mentee_progress_v1(null);
  raise exception 'Unexpected mentee progress access';
 exception when insufficient_privilege then null; end;
 begin
  perform public.buklod_my_mentoring_assessment_access_v1(null,'canonical',null);
  raise exception 'Unexpected assessment access';
 exception when insufficient_privilege then null; end;
 begin
  perform public.buklod_confirm_timed_mentoring_v1(null);
  raise exception 'Unexpected confirmation access';
 exception when insufficient_privilege then null; end;
 begin
  perform public.buklod_set_my_mentoring_public_consent_v1(null,true,true);
  raise exception 'Unexpected public consent access';
 exception when insufficient_privilege then null; end;
end; $negative$;
reset role;
-- Smoke only: authenticated fixtures/concurrency, grading, ledger reversals and device parity
-- must still be tested before activation.

-- New session and exemption intake must fail closed before full worker cutover.
do $standby$
begin
 if exists(select 1 from private.buklod_mentoring_entry_cutover_v1 where enabled) then raise exception 'Entry cutover unexpectedly enabled';end if;
 if has_table_privilege('authenticated','private.buklod_mentoring_entry_cutover_v1','update') or has_table_privilege('anon','private.buklod_mentoring_entry_cutover_v1','select') then raise exception 'Entry cutover ACL';end if;
 begin
  perform public.buklod_start_timed_mentoring_v1(null,'canonical',null,array[]::uuid[],'Fixture',null);
  raise exception 'Session entry enabled';
 exception when object_not_in_prerequisite_state then null;end;
 begin
  perform public.buklod_prepare_mentoring_exemption_v1(null,'Fixture','Fixture','Fixture',0,'Fixture reason for entry test','image/jpeg',true);
  raise exception 'Exemption entry enabled';
 exception when object_not_in_prerequisite_state then null;end;
end $standby$;
