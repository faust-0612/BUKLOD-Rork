-- Execute only against the disposable fixture database.
BEGIN;
INSERT INTO public.bsoc_app_health_contracts(app_id,display_name) VALUES ('BUKLOD_MAIN','Main');
INSERT INTO public.bsoc_recovery_playbooks(playbook_id,version,app_id,health_category,error_signature,risk_level,action_kind,verification_type,safe_stop_behavior,escalation_target,mode,qa_verified_at,executor_ready,max_attempts)
VALUES ('SYNC_QUEUE_STUCK_V1',1,'BUKLOD_MAIN','SYNC','SYNC_QUEUE_STUCK','LOW','REQUEST_CLIENT_SYNC_RESUME','SYNC_ACK','STOP','BSOC','ENABLED',now(),true,1);
-- Four events: repeated device, separate device, separate user.
INSERT INTO public.bsoc_health_events(id,occurred_at,user_id,user_ref,device_ref_hash,app_id,app_version,platform,environment,route_module,health_category,severity,safe_error_code,error_signature,correlation_key,first_seen_at,last_seen_at,local_self_heal_result)
SELECT ('10000000-0000-4000-8000-00000000000'||n)::uuid,now(),('00000000-0000-4000-8000-00000000000'|| CASE WHEN n=4 THEN 3 ELSE 2 END)::uuid,'synthetic',md5(CASE WHEN n=3 THEN 'device-other-fixture' ELSE 'device-first-fixture' END),'BUKLOD_MAIN','2.0.6','android','production','buklod','SYNC','ERROR','SYNC-408','SYNC_QUEUE_STUCK','fixture',now(),now(),'FAILED' FROM generate_series(1,4) n;
DO $$
DECLARE c1 uuid; c2 uuid; c3 uuid; c4 uuid;
BEGIN
 c1:=public.buklod_bsoc_system_escalate_health_event_v1('10000000-0000-4000-8000-000000000001','fixture');
 c2:=public.buklod_bsoc_system_escalate_health_event_v1('10000000-0000-4000-8000-000000000002','fixture');
 c3:=public.buklod_bsoc_system_escalate_health_event_v1('10000000-0000-4000-8000-000000000003','fixture');
 c4:=public.buklod_bsoc_system_escalate_health_event_v1('10000000-0000-4000-8000-000000000004','fixture');
 IF c1 IS NULL OR c1 IS DISTINCT FROM c2 OR c1 IS DISTINCT FROM c3 OR c1 IS NOT DISTINCT FROM c4 THEN RAISE EXCEPTION 'case dedupe isolation failed'; END IF;
 IF (SELECT count(*) FROM public.user_feedback)<>2 THEN RAISE EXCEPTION 'case count mismatch'; END IF;
 IF has_function_privilege('anon','public.buklod_poll_recovery_commands_v2(text,text,integer)','EXECUTE') OR has_function_privilege('authenticated','private.buklod_record_recovery_verification_r2(uuid,text,boolean,text,jsonb,text)','EXECUTE') THEN RAISE EXCEPTION 'unsafe grant'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
DO $$
DECLARE r jsonb;
BEGIN
 r:=public.buklod_bsoc_orchestrate_recovery_v1('10000000-0000-4000-8000-000000000001',true,'fixture');
 IF r->>'recovery_started' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'manual command not queued: %',r; END IF;
 r:=public.buklod_bsoc_orchestrate_recovery_v1('10000000-0000-4000-8000-000000000002',true,'fixture');
 IF r->>'reason' IS DISTINCT FROM 'COOLDOWN_DEDUPED' THEN RAISE EXCEPTION 'cooldown did not dedupe'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
DO $$
DECLARE run_id uuid; x jsonb; rejected boolean;
BEGIN
 SELECT id INTO run_id FROM public.bsoc_recovery_runs WHERE mode='ENABLED';
 IF (SELECT count(*) FROM public.buklod_poll_recovery_commands_v1('BUKLOD_MAIN',5))<>0 THEN RAISE EXCEPTION 'legacy poll stole command'; END IF;
 IF (SELECT count(*) FROM public.buklod_poll_recovery_commands_v2('BUKLOD_MAIN','device-other-fixture',5))<>0 THEN RAISE EXCEPTION 'wrong device stole command'; END IF;
 IF (SELECT count(*) FROM public.buklod_poll_recovery_commands_v2('BUKLOD_MAIN','device-first-fixture',5))<>1 THEN RAISE EXCEPTION 'right device did not receive command'; END IF;
 rejected:=false;
 BEGIN PERFORM public.buklod_record_recovery_verification_v1(run_id,'SYNC_ACK',true,'SYNC_HANDLER_RECEIPTS_V2','{}'::jsonb); EXCEPTION WHEN OTHERS THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'legacy verification accepted'; END IF;
 rejected:=false;
 BEGIN PERFORM public.buklod_record_recovery_verification_v2(run_id,'SYNC_ACK',true,'SYNC_HANDLER_RECEIPTS_V2','device-other-fixture','{}'::jsonb); EXCEPTION WHEN OTHERS THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'other device verification accepted'; END IF;
 x:=public.buklod_record_recovery_verification_v2(run_id,'SYNC_ACK',true,'SYNC_HANDLER_RECEIPTS_V2','device-first-fixture','{"server_ack":true,"pending_work_count":1,"remaining_pending_count":1}'::jsonb);
 IF x->>'state' IS DISTINCT FROM 'RECOVERY_FAILED' THEN RAISE EXCEPTION 'unchanged queue falsely verified'; END IF;
 x:=public.buklod_record_recovery_verification_v2(run_id,'SYNC_ACK',true,'SYNC_HANDLER_RECEIPTS_V2','device-first-fixture','{"server_ack":true,"pending_work_count":1,"remaining_pending_count":0}'::jsonb);
 IF x->>'replayed' IS DISTINCT FROM 'true' OR x->>'state' IS DISTINCT FROM 'RECOVERY_FAILED' THEN RAISE EXCEPTION 'terminal receipt replay changed result'; END IF;
 IF (SELECT count(*) FROM public.bsoc_recovery_verifications WHERE recovery_run_id=run_id)<>1 THEN RAISE EXCEPTION 'duplicate verification receipt'; END IF;
END $$;
-- Second account: successfully verified server acknowledgement.
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
SELECT public.buklod_bsoc_orchestrate_recovery_v1('10000000-0000-4000-8000-000000000004',true,'fixture');
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
DO $$
DECLARE run_id uuid; x jsonb;
BEGIN
 SELECT id INTO run_id FROM public.bsoc_recovery_runs WHERE target_user_id=auth.uid();
 IF (SELECT count(*) FROM public.buklod_poll_recovery_commands_v2('BUKLOD_MAIN','device-first-fixture',5))<>1 THEN RAISE EXCEPTION 'second account command missing'; END IF;
 x:=public.buklod_record_recovery_verification_v2(run_id,'SYNC_ACK',true,'SYNC_HANDLER_RECEIPTS_V2','device-first-fixture','{"server_ack":true,"pending_work_count":1,"remaining_pending_count":0}'::jsonb);
 IF x->>'verified' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'valid receipt rejected'; END IF;
END $$;
-- Retest must be positive and later than the observation interval.
DO $test$
DECLARE run_id uuid; result jsonb; cid uuid; rejected boolean:=false;
BEGIN
 SELECT id INTO run_id FROM public.bsoc_recovery_runs WHERE target_user_id=auth.uid();
 SELECT e.support_case_id INTO cid FROM public.bsoc_health_events e JOIN public.bsoc_recovery_runs r ON r.event_id=e.id WHERE r.id=run_id;
 BEGIN PERFORM public.buklod_bsoc_confirm_recovery_followup_v2(run_id,'device-first-fixture',true); EXCEPTION WHEN OTHERS THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'premature closure'; END IF;
 UPDATE public.bsoc_recovery_runs SET started_at=now()-interval '25 hours',finished_at=now()-interval '24 hours 1 minute' WHERE id=run_id;
 UPDATE public.bsoc_health_events SET last_seen_at=now()-interval '26 hours' WHERE user_id=auth.uid();
 INSERT INTO public.bsoc_case_messages(case_id) VALUES(cid);
 result:=public.buklod_bsoc_confirm_recovery_followup_v2(run_id,'device-first-fixture',true);
 IF result->>'reason' IS DISTINCT FROM 'HUMAN_REVIEW_REQUIRED' THEN RAISE EXCEPTION 'human case was not protected: %',result; END IF;
 DELETE FROM public.bsoc_case_messages WHERE case_id=cid;
 IF (SELECT count(*) FROM public.buklod_bsoc_recovery_followups_v2('device-other-fixture'))<>0 THEN RAISE EXCEPTION 'followup device leak'; END IF;
 IF (SELECT count(*) FROM public.buklod_bsoc_recovery_followups_v2('device-first-fixture'))<>1 THEN RAISE EXCEPTION 'eligible followup not listed'; END IF;
 result:=public.buklod_bsoc_confirm_recovery_followup_v2(run_id,'device-first-fixture',true);
 IF result->>'resolved' IS DISTINCT FROM 'true' OR (SELECT status FROM public.user_feedback WHERE id=cid)<>'resolved' THEN RAISE EXCEPTION 'positive follow-up did not resolve: %',result; END IF;
END $test$;
-- Reports from two devices of one account must never share a health event.
INSERT INTO public.profiles(id,is_active) VALUES(auth.uid(),true);
DO $test$
DECLARE one jsonb; two jsonb; repeat_one jsonb;
BEGIN
 one:=public.buklod_record_health_event_v1('ingest-device-a','BUKLOD_MAIN','2.0.6','android','production','buklod','SYNC','ERROR','SYNC-408','SYNC_QUEUE_STUCK','device-first-fixture',null,'ONLINE','AUTH_OK','STUCK','AVAILABLE',null,null,1,null,true,'FAILED','BSOC_DEVICE_FIXTURE','OPERATIONAL',now());
 two:=public.buklod_record_health_event_v1('ingest-device-b','BUKLOD_MAIN','2.0.6','android','production','buklod','SYNC','ERROR','SYNC-408','SYNC_QUEUE_STUCK','device-other-fixture',null,'ONLINE','AUTH_OK','STUCK','AVAILABLE',null,null,1,null,true,'FAILED','BSOC_DEVICE_FIXTURE','OPERATIONAL',now());
 repeat_one:=public.buklod_record_health_event_v1('ingest-device-a-repeat','BUKLOD_MAIN','2.0.6','android','production','buklod','SYNC','ERROR','SYNC-408','SYNC_QUEUE_STUCK','device-first-fixture',null,'ONLINE','AUTH_OK','STUCK','AVAILABLE',null,null,1,null,true,'FAILED','BSOC_DEVICE_FIXTURE','OPERATIONAL',now());
 IF one->>'event_id' IS NULL OR one->>'event_id' IS NOT DISTINCT FROM two->>'event_id' OR one->>'event_id' IS DISTINCT FROM repeat_one->>'event_id' THEN RAISE EXCEPTION 'device event deduplication failure'; END IF;
END $test$;
ROLLBACK;
