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
 if to_regprocedure('public.buklod_action_dashboard_v1(uuid,integer,text)') is null then missing := array_append(missing,'Action Tracker dashboard'); end if;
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
 if cardinality(missing)>0 then raise exception 'GENESIS_BACKEND_CATALOG_HOLD: %',array_to_string(missing,', '); end if;
 raise notice 'GENESIS_BACKEND_CATALOG_PASS (partial; other release gates still required)';
end $gate$;
