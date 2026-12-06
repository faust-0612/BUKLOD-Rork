-- Catalog-only release gate for the confirmed missing Genesis prerequisites.
-- Execute after the reviewed backend installation and before production OTA/mandatory activation.
-- This gate supplements, and cannot replace, live provider, permissions, economy and client tests.
-- Fails closed; no member data, secrets, schema changes or grants.
do $gate$
declare
 missing text[] := array[]::text[];
 v_settle text;
 v_guard constant text := 'private.buklod_comment_bp_budget_v1(';
 v_sig text;
 v_oid oid;
 v_cutover_enabled boolean;
begin
 if to_regclass('public.buklod_abc_doctrinal_lessons') is null then missing := array_append(missing,'ABAKA lessons'); end if;
 if to_regclass('private.buklod_abc_doctrinal_answers') is null then missing := array_append(missing,'ABAKA private answers'); end if;
 if to_regclass('private.buklod_abc_doctrine_publication_audit') is null then missing := array_append(missing,'ABAKA publication audit'); end if;
 if to_regclass('private.buklod_abc_doctrine_id_seq') is null then missing := array_append(missing,'ABAKA lesson sequence'); end if;
 if to_regclass('private.buklod_abaka_auto_runs') is null then missing := array_append(missing,'ABAKA draft queue'); end if;
 if to_regclass('private.buklod_action_tasks_v1') is null then missing := array_append(missing,'Action Tracker tasks'); end if;
 if to_regclass('private.buklod_action_events_v1') is null then missing := array_append(missing,'Action Tracker events'); end if;
 if to_regprocedure('public.buklod_abaka_auto_claim_v1()') is null then missing := array_append(missing,'ABAKA service worker RPC'); 
 elsif has_function_privilege('anon','public.buklod_abaka_auto_claim_v1()','execute') or has_function_privilege('authenticated','public.buklod_abaka_auto_claim_v1()','execute') then missing := array_append(missing,'ABAKA worker ACL'); end if;
 v_oid := to_regprocedure('public.buklod_action_dashboard_v1(uuid,integer,text)');
 if v_oid is null then missing := array_append(missing,'Action Tracker dashboard');
 elsif has_function_privilege('anon',v_oid,'execute') or not has_function_privilege('authenticated',v_oid,'execute') then missing := array_append(missing,'Action Tracker dashboard ACL/standby activation'); end if;
 if to_regprocedure('public.buklod_my_journey_capture(uuid)') is null or to_regprocedure('private.buklod_my_journey_capture_kl(uuid)') is null then missing := array_append(missing,'My Journey / KL capture'); end if;
 if to_regprocedure('public.buklod_scope_faith_monitoring_summary_v3(uuid)') is null then missing := array_append(missing,'Faith Monitoring V3'); end if;
 if to_regprocedure('private.buklod_comment_bp_budget_v1(uuid,uuid,text,integer)') is null then missing := array_append(missing,'Wall comment budget'); end if;
 v_settle := coalesce(pg_get_functiondef(to_regprocedure('private.buklod_r36_settle_engager_event_v1(uuid,text)')),'');
 if (length(v_settle)-length(replace(v_settle,v_guard,'')))/length(v_guard) <> 2
   or strpos(v_settle,'buklod_shared_reply_budget_v2')=0
 then missing := array_append(missing,'R37 shared comment/reply cap settlement'); end if;
 foreach v_sig in array array[
   'private.buklod_comment_bp_budget_v1(uuid,uuid,text,integer)',
   'private.buklod_comment_authoritative_source_v1()',
   'public.credit_community_social_points_v2(uuid,text,text,uuid)',
   'public.reconcile_ministry_service_points_v2(uuid)',
   'public.reconcile_weekly_consistency_v2(uuid,date)'
 ] loop
   v_oid := to_regprocedure(v_sig);
   if v_oid is null or has_function_privilege('anon',v_oid,'execute') or has_function_privilege('authenticated',v_oid,'execute')
   then missing := array_append(missing,'Internal reward RPC ACL: '||v_sig); end if;
 end loop;
 v_oid := to_regprocedure('public.reconcile_stage_completion_points(uuid)');
 if v_oid is null or has_function_privilege('anon',v_oid,'execute') or not has_function_privilege('authenticated',v_oid,'execute')
 then missing := array_append(missing,'Stage reconciliation ACL'); end if;
 if coalesce(strpos(pg_get_functiondef(to_regprocedure('public.credit_community_social_points_v2(uuid,text,text,uuid)')),'private.buklod_comment_bp_budget_v1('),0)=0 then missing := array_append(missing,'legacy comment cap settlement'); end if;
 if not exists(select 1 from pg_trigger where tgrelid=to_regclass('public.comments') and tgname='buklod_comment_authoritative_source_v1' and tgenabled in ('O','A')) then missing := array_append(missing,'authoritative comment source trigger'); end if;
 if coalesce(strpos(pg_get_functiondef(to_regprocedure('public.reconcile_ministry_service_points_v2(uuid)')),'buklod:service-reconcile:'),0)=0 then missing := array_append(missing,'ministry settlement serialization'); end if;
 if coalesce(strpos(pg_get_functiondef(to_regprocedure('public.reconcile_weekly_consistency_v2(uuid,date)')),'buklod:weekly-reconcile:'),0)=0 then missing := array_append(missing,'weekly settlement serialization'); end if;
 -- Mentoring follow-up must not be silently omitted from this consolidated OTA.
 v_oid := to_regprocedure('public.buklod_my_cluster_mentee_progress_v1(uuid)');
 if v_oid is null or has_function_privilege('anon',v_oid,'execute') or not has_function_privilege('authenticated',v_oid,'execute')
 then missing := array_append(missing,'Mentee progress RPC/ACL'); end if;
 v_oid := to_regprocedure('private.buklod_cluster_mentee_progress_for_actor_v1(uuid,uuid)');
 if v_oid is null or has_function_privilege('anon',v_oid,'execute') or has_function_privilege('authenticated',v_oid,'execute') or has_function_privilege('service_role',v_oid,'execute')
 then missing := array_append(missing,'Private mentee progress helper ACL'); end if;
 v_oid := to_regprocedure('public.buklod_dispatch_mentee_reminders_v1(integer)');
 if v_oid is null or has_function_privilege('anon',v_oid,'execute') or has_function_privilege('authenticated',v_oid,'execute') or not has_function_privilege('service_role',v_oid,'execute')
 then missing := array_append(missing,'Mentee reminder dispatcher RPC/ACL'); end if;
 foreach v_sig in array array['private.buklod_mentee_reminder_cutover_v1','private.buklod_mentee_reminder_delivery_v1'] loop
  v_oid := to_regclass(v_sig);
  if v_oid is null or not exists(select 1 from pg_class where oid=v_oid and relrowsecurity)
    or has_table_privilege('anon',v_oid,'select') or has_table_privilege('authenticated',v_oid,'select')
  then missing := array_append(missing,'Mentee reminder private table/RLS: '||v_sig); end if;
 end loop;
 if to_regclass('cron.job') is null then missing := array_append(missing,'Mentee reminder cron unavailable');
 elsif not exists(select 1 from cron.job where jobname='buklod-mentee-reminders-v1' and active and schedule='*/15 0-11 * * *' and command='select public.buklod_dispatch_mentee_reminders_v1(25)')
 then missing := array_append(missing,'Mentee reminder named scheduler'); end if;
 -- Core mentoring prerequisites, not just the reminder module. Catalog presence is not E2E verification.
 foreach v_sig in array array[
 'public.buklod_attest_timed_evidence_v1(uuid,text,text,bit,text)',
 'public.buklod_claim_mentoring_photo_v1()',
 'public.buklod_finish_mentoring_photo_v1(text,uuid,text,text,bit)',
 'public.buklod_finalize_timed_mentee_v1(uuid,uuid)',
 'public.buklod_finalize_mentoring_batch_v1(integer)',
 'public.buklod_credit_verified_mentoring_reward_v1(text)',
 'public.buklod_credit_mentoring_activity_share_v1(text,uuid,text)',
 'public.buklod_credit_faithful_mentor_initial_v1(uuid)',
 'public.buklod_reconcile_mentor_accountability_batch_v1(integer)',
 'public.buklod_dispatch_mentoring_rewards_v1(integer)',
 'public.buklod_finish_mentoring_exemption_ai_v1(uuid,uuid,text,text)'
 ] loop
  v_oid:=to_regprocedure(v_sig);
  if v_oid is null or has_function_privilege('anon',v_oid,'execute') or has_function_privilege('authenticated',v_oid,'execute') or not has_function_privilege('service_role',v_oid,'execute') then missing:=array_append(missing,'Mentoring worker RPC/ACL: '||v_sig); end if;
 end loop;
 foreach v_sig in array array[
 'public.buklod_start_timed_mentoring_v1(uuid,text,uuid,uuid[],text,uuid)',
 'public.buklod_timed_mentoring_checkpoint_v1(uuid)',
 'public.buklod_confirm_timed_mentoring_v1(uuid)',
 'public.buklod_my_mentoring_assessment_access_v1(uuid,text,uuid)',
 'public.buklod_my_mentoring_exemption_v1(uuid)',
 'public.buklod_admin_faith_monthly_candidate_v1(date)',
 'public.buklod_set_my_mentoring_public_consent_v1(uuid,boolean,boolean)'
 ] loop
  v_oid:=to_regprocedure(v_sig);
  if v_oid is null or has_function_privilege('anon',v_oid,'execute') or not has_function_privilege('authenticated',v_oid,'execute') then missing:=array_append(missing,'Mentoring member RPC/ACL: '||v_sig); end if;
 end loop;
 foreach v_sig in array array[
 'private.buklod_mentor_timed_sessions_v1','private.buklod_mentoring_response_bindings_v1',
 'private.buklod_timed_evidence_validation_v1','private.buklod_timed_reward_outbox_v1',
 'private.buklod_mentoring_activity_attribution_v1','private.buklod_mentoring_extended_receipts_v1',
 'private.buklod_mentoring_exemptions_v1','private.buklod_mentoring_publication_queue_v1',
 'private.buklod_mentoring_dispatch_cutover_v1','private.buklod_mentoring_dispatch_attempts_v1',
 'private.buklod_mentoring_photo_cutover_v1','private.buklod_mentoring_photo_jobs_v1'
 ] loop
  v_oid:=to_regclass(v_sig);
  if v_oid is null or not exists(select 1 from pg_class where oid=v_oid and relrowsecurity) or has_table_privilege('anon',v_oid,'select') or has_table_privilege('authenticated',v_oid,'select') then missing:=array_append(missing,'Mentoring private table/RLS: '||v_sig); end if;
 end loop;
 if to_regclass('cron.job') is not null then
  if not exists(select 1 from cron.job where jobname='buklod-mentor-accountability-v1' and active and schedule='*/15 * * * *' and command='select public.buklod_reconcile_mentor_accountability_batch_v1(100)') then missing:=array_append(missing,'Mentor accountability scheduler');end if;
  if not exists(select 1 from cron.job where jobname='buklod-mentor-finalization-v1' and active and schedule='2-59/5 * * * *' and command='select public.buklod_finalize_mentoring_batch_v1(25)') then missing:=array_append(missing,'Mentor finalization scheduler');end if;
  if not exists(select 1 from cron.job where jobname='buklod-mentor-reward-dispatch-v1' and active and schedule='4-59/5 * * * *' and command='select public.buklod_dispatch_mentoring_rewards_v1(25)') then missing:=array_append(missing,'Mentor reward scheduler');end if;
 end if;
 -- Scheduler registration alone must never count as mentoring activation.
 foreach v_sig in array array['private.buklod_mentoring_entry_cutover_v1',
 'private.buklod_mentoring_assessment_cutover_v1',
 'private.buklod_timed_reward_cutover_v1',
 'private.buklod_mentor_accountability_cutover_v1',
 'private.buklod_mentoring_share_cutover_v1',
 'private.buklod_mentoring_extended_reward_cutover_v1',
 'private.buklod_mentoring_worker_cutover_v1',
 'private.buklod_mentee_reminder_cutover_v1',
 'private.buklod_mentoring_dispatch_cutover_v1',
 'private.buklod_mentoring_photo_cutover_v1'] loop
  if to_regclass(v_sig) is null then missing:=array_append(missing,'Mentoring cutover missing: '||v_sig);
  else
   execute format('select exists(select 1 from %s where singleton and enabled)',to_regclass(v_sig)) into v_cutover_enabled;
   if v_cutover_enabled is distinct from true then missing:=array_append(missing,'Mentoring cutover disabled: '||v_sig);end if;
  end if;
 end loop;
 -- Draft generation is independent from publication. Do not silently enable either.
 if to_regclass('private.buklod_abaka_auto_cutover_v1') is null then missing:=array_append(missing,'ABAKA draft worker cutover missing');
 elsif not exists(select 1 from private.buklod_abaka_auto_cutover_v1 where singleton and enabled) then missing:=array_append(missing,'ABAKA draft worker disabled');end if;
 -- SALIKSIK R4 and Academy were requested for this release; installed standby is not activation.
 if to_regclass('public.saliksik_rollout') is null then missing:=array_append(missing,'SALIKSIK schema');
 elsif not exists(select 1 from public.saliksik_rollout where id and member_enabled) then missing:=array_append(missing,'SALIKSIK member activation');end if;
 if (select count(*) from public.buklod_point_rules where (activity_type,base_points) in (('saliksik_discover',10),('saliksik_investigate',20),('saliksik_master',35),('saliksik_series',50)) and is_active)<>4 then missing:=array_append(missing,'SALIKSIK reward rules');end if;
 foreach v_sig in array array['public.saliksik_research_request_r4(uuid,text,text,text)','public.saliksik_manuscript_access_v1(uuid)'] loop
  v_oid:=to_regprocedure(v_sig);
  if v_oid is null or has_function_privilege('anon',v_oid,'execute') or not has_function_privilege('authenticated',v_oid,'execute') then missing:=array_append(missing,'SALIKSIK member RPC/ACL: '||v_sig);end if;
 end loop;
 foreach v_sig in array array['public.saliksik_auto_store_r4(uuid,uuid,jsonb)','public.saliksik_auto_master_settle_r4(uuid,uuid,jsonb,jsonb,boolean,text,jsonb,jsonb)'] loop
  v_oid:=to_regprocedure(v_sig);
  if v_oid is null or has_function_privilege('anon',v_oid,'execute') or has_function_privilege('authenticated',v_oid,'execute') or not has_function_privilege('service_role',v_oid,'execute') then missing:=array_append(missing,'SALIKSIK worker RPC/ACL: '||v_sig);end if;
 end loop;
 if not exists(select 1 from storage.buckets where id='saliksik-source-originals' and not public) then missing:=array_append(missing,'SALIKSIK private storage');end if;
 if to_regclass('public.buklod_university_config') is null then missing:=array_append(missing,'Academy UC schema');
 elsif not exists(select 1 from public.buklod_university_config where singleton and enabled) then missing:=array_append(missing,'Academy UC activation');end if;
 if cardinality(missing)>0 then raise exception 'GENESIS_BACKEND_CATALOG_HOLD: %',array_to_string(missing,', '); end if;
 raise notice 'GENESIS_BACKEND_CATALOG_PASS (partial; other release gates still required)';
end $gate$;
