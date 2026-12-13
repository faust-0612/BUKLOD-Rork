-- Disposable PostgreSQL fixture only. Verify a hold produces NO ledger credit.
do $test$
declare mentor uuid:='00000000-0000-4000-8000-000000000001'; learner uuid:='00000000-0000-4000-8000-000000000002'; sc uuid:='00000000-0000-4000-8000-000000000010'; sid uuid:=gen_random_uuid(); lesson uuid:=gen_random_uuid(); source_key text; result jsonb; count_before bigint; qmp_before bigint;
begin
 source_key:='mentor_session:'||sid::text;
 select count(*) into count_before from public.buklod_points_ledger;
 select count(*) into qmp_before from private.buklod_community_qmp_events;
 insert into private.buklod_mentor_timed_sessions_v1(id,mentor_id,scope_id,lesson_kind,lesson_id,lesson_version,request_id,venue,started_at,ended_at,state,evidence_path,evidence_submitted_at,mentor_checkpoint_at)
 values(sid,mentor,sc,'canonical',lesson,'fixture-version',gen_random_uuid(),'Synthetic venue',now()-interval '30 minutes',now()-interval '5 minutes','ended_pending_evidence',sid::text||'.jpg',now(),now()-interval '15 minutes');
 insert into private.buklod_timed_reward_outbox_v1(source_key,session_id,mentor_id,mentee_id,bp,qmp) values(source_key,sid,mentor,null,50,12);
 result:=public.buklod_credit_verified_mentoring_reward_v1(source_key);
 if result->>'reason' is distinct from 'REWARD_INTEGRITY_HOLD' or (result->>'eligible_at')::timestamptz<now()+interval '47 hours' then raise exception 'TIMED_HOLD_FAILED: %',result;end if;
 result:=private.buklod_credit_mentoring_extended_v1('fixture-hold-share',mentor,'daily_bible',gen_random_uuid(),now());
 if result->>'reason' is distinct from 'REWARD_INTEGRITY_HOLD' then raise exception 'EXTENDED_HOLD_FAILED: %',result;end if;
 result:=private.buklod_credit_mentoring_extended_v1('fixture-hold-achievement',mentor,'faithful_mentor',gen_random_uuid(),now());
 if result->>'reason' is distinct from 'REWARD_INTEGRITY_HOLD' then raise exception 'ACHIEVEMENT_HOLD_FAILED: %',result;end if;
 if (select count(*) from public.buklod_points_ledger)<>count_before or (select count(*) from private.buklod_community_qmp_events)<>qmp_before then raise exception 'PREMATURE_LEDGER_WRITE';end if;
 -- Matured but invalid evidence must NOT get paid.
 update private.buklod_timed_reward_outbox_v1 q set created_at=now()-interval '49 hours' where q.source_key='mentor_session:'||sid::text;
 result:=public.buklod_credit_verified_mentoring_reward_v1(source_key);
 if result->>'reason' is distinct from 'SESSION_OR_EVIDENCE_INVALID' then raise exception 'INVALID_MATURED_SOURCE_NOT_HELD: %',result;end if;
 if has_function_privilege('authenticated','public.buklod_credit_verified_mentoring_reward_v1(text)','execute') or has_function_privilege('authenticated','public.buklod_dispatch_mentoring_rewards_v1(integer)','execute') then raise exception 'HOLD_ACL_BYPASS';end if;
end $test$;
