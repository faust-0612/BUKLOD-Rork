-- Narrow correction of legacy admin review; preserve uploaded-source review.
begin;
set local lock_timeout='2s';
set local statement_timeout='15s';
do $pre$ begin
 if not exists(select 1 from public.saliksik_rollout where id and not member_enabled) or has_function_privilege('authenticated','public.saliksik_admin_master_review_v1(uuid,jsonb,boolean,text)','execute') then raise exception 'Standby state changed';end if;
 if pg_get_functiondef('public.saliksik_admin_master_review_v1(uuid,jsonb,boolean,text)'::regprocedure) is distinct from $expected$CREATE OR REPLACE FUNCTION public.saliksik_admin_master_review_v1(p_submission_id uuid, p_scores jsonb, p_citations_verified boolean, p_feedback text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE a public.saliksik_master_submissions%ROWTYPE;
 i public.saliksik_investigations%ROWTYPE;
 v_grade jsonb; v_pass boolean; v_id uuid; v_new boolean;
 v_required int; v_earned int; v_series uuid; v_pts int:=0; v_collection_version int;
BEGIN
 IF NOT public.is_system_admin() THEN RAISE EXCEPTION 'admin_required' USING ERRCODE='42501'; END IF;
 IF length(btrim(coalesce(p_feedback,''))) NOT BETWEEN 80 AND 2000
 THEN RAISE EXCEPTION 'detailed_written_feedback_required'; END IF;
 v_grade:=public.saliksik_master_score_v1(p_scores);
 SELECT * INTO a FROM public.saliksik_master_submissions WHERE id=p_submission_id FOR UPDATE;
 IF NOT FOUND OR a.status<>'pending' THEN RAISE EXCEPTION 'master_submission_not_pending'; END IF;
 IF a.user_id=auth.uid() THEN RAISE EXCEPTION 'self_review_forbidden'; END IF;
 IF NOT public.buklod_user_is_active_scope_member(a.scope_id,a.user_id)
 OR NOT EXISTS(SELECT 1 FROM public.saliksik_rollout WHERE id AND member_enabled)
 THEN RAISE EXCEPTION 'member_inactive_or_feature_not_released'; END IF;
 SELECT * INTO i FROM public.saliksik_investigations
 WHERE id=a.investigation_id AND tier='master' AND status='published';
 IF NOT FOUND THEN RAISE EXCEPTION 'master_content_unavailable'; END IF;
 v_pass:=((v_grade->>'score')::int>=80 AND (v_grade->>'core_pass')::boolean
 AND coalesce(p_citations_verified,false));
 IF v_pass AND NOT EXISTS(SELECT 1 FROM public.buklod_point_rules r
 WHERE r.activity_type='saliksik_master' AND r.is_active
 AND r.base_points=35 AND r.max_points_per_event>=35)
 THEN RAISE EXCEPTION 'master_point_rule_unavailable'; END IF;
 IF v_pass AND NOT EXISTS(SELECT 1 FROM public.buklod_point_rules r
 WHERE r.activity_type='saliksik_series' AND r.is_active
 AND r.base_points=50 AND r.max_points_per_event>=50)
 THEN RAISE EXCEPTION 'series_point_rule_unavailable'; END IF;
 UPDATE public.saliksik_master_submissions SET status=CASE WHEN v_pass THEN 'approved' ELSE 'rework' END,
 score=(v_grade->>'score')::int,competency_scores=p_scores,
 citations_verified=coalesce(p_citations_verified,false),feedback=btrim(p_feedback),
 reviewed_by=auth.uid(),reviewed_at=now() WHERE id=a.id;
 IF v_pass THEN
  INSERT INTO public.saliksik_mastery(user_id,investigation_id,version)
  VALUES(a.user_id,i.id,i.version)
  ON CONFLICT DO NOTHING RETURNING true INTO v_new;
  IF coalesce(v_new,false) THEN
   INSERT INTO public.buklod_points_ledger(
    user_id,direction,points,activity_type,source_key,source_id,description)
   VALUES(a.user_id,'credit',35,'saliksik_master',
     'saliksik:'||i.id||':v'||i.version,i.id,
     'SALIKSIK written mastery: verified citations and independent Admin rubric')
   ON CONFLICT(user_id,source_key) DO NOTHING RETURNING id INTO v_id;
   UPDATE public.saliksik_mastery SET points_ledger_id=v_id
    WHERE user_id=a.user_id AND investigation_id=i.id AND version=i.version;
   IF v_id IS NOT NULL THEN v_pts:=35; END IF;
  END IF;
  SELECT count(*) INTO v_required FROM public.saliksik_investigations r
   WHERE r.collection_id=i.collection_id AND r.status='published';
  SELECT count(*) INTO v_earned FROM public.saliksik_mastery m
   JOIN public.saliksik_investigations r ON r.id=m.investigation_id
   WHERE m.user_id=a.user_id AND r.collection_id=i.collection_id
    AND m.version=r.version AND r.status='published';
  IF v_required=9 AND v_earned=9 THEN
    SELECT version INTO v_collection_version FROM public.saliksik_collections WHERE id=i.collection_id;
    v_new:=false;
    INSERT INTO public.saliksik_series_mastery(user_id,collection_id,version)
    SELECT a.user_id,c.id,c.version
    FROM public.saliksik_collections c WHERE c.id=i.collection_id AND c.status='published'
    ON CONFLICT DO NOTHING RETURNING true INTO v_new;
    IF coalesce(v_new,false) THEN
      INSERT INTO public.buklod_points_ledger(
        user_id,direction,points,activity_type,source_key,source_id,description)
      VALUES(a.user_id,'credit',50,'saliksik_series',
       'saliksik:series:'||i.collection_id||':v'||v_collection_version,i.collection_id,
       'SALIKSIK nine-part verified source and written mastery')
      ON CONFLICT(user_id,source_key) DO NOTHING RETURNING id INTO v_series;
      UPDATE public.saliksik_series_mastery SET points_ledger_id=v_series
       WHERE user_id=a.user_id AND collection_id=i.collection_id AND version=v_collection_version;
    END IF;
  END IF;
 END IF;
 RETURN jsonb_build_object('approved',v_pass,'score',v_grade->>'score',
    'core_pass',v_grade->>'core_pass','citations_verified',coalesce(p_citations_verified,false),
    'points',v_pts,'series_points',CASE WHEN v_series IS NULL THEN 0 ELSE 50 END,
    'claim_state',CASE WHEN v_pts>0 OR v_series IS NOT NULL THEN 'pending' ELSE null END);
END $function$
$expected$ then raise exception 'Legacy review source drift';end if;
end $pre$;
CREATE OR REPLACE FUNCTION public.saliksik_admin_master_review_v1(p_submission_id uuid, p_scores jsonb, p_citations_verified boolean, p_feedback text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE a public.saliksik_master_submissions%ROWTYPE;
 i public.saliksik_investigations%ROWTYPE;
 v_grade jsonb; v_pass boolean; v_id uuid; v_new boolean;
 v_required int; v_earned int; v_series uuid; v_pts int:=0; v_collection_version int;
BEGIN
 IF NOT public.is_system_admin() THEN RAISE EXCEPTION 'admin_required' USING ERRCODE='42501'; END IF;
 IF length(btrim(coalesce(p_feedback,''))) NOT BETWEEN 80 AND 2000
 THEN RAISE EXCEPTION 'detailed_written_feedback_required'; END IF;
 v_grade:=public.saliksik_master_score_v1(p_scores);
 SELECT * INTO a FROM public.saliksik_master_submissions WHERE id=p_submission_id FOR UPDATE;
 IF NOT FOUND OR a.status<>'pending' THEN RAISE EXCEPTION 'master_submission_not_pending'; END IF;
 IF a.user_id=auth.uid() THEN RAISE EXCEPTION 'self_review_forbidden'; END IF;
 IF NOT public.buklod_user_is_active_scope_member(a.scope_id,a.user_id)
 OR NOT EXISTS(SELECT 1 FROM public.saliksik_rollout WHERE id AND member_enabled)
 THEN RAISE EXCEPTION 'member_inactive_or_feature_not_released'; END IF;
 SELECT * INTO i FROM public.saliksik_investigations
 WHERE id=a.investigation_id AND tier='master' AND status='published';
 IF NOT FOUND THEN RAISE EXCEPTION 'master_content_unavailable'; END IF;
 -- Canonical R4 submissions must use the independent dual-assessor worker.
 IF EXISTS(SELECT 1 FROM public.saliksik_collections c WHERE c.id=i.collection_id AND c.source_mode='CANONICAL_BIBLE_CORPUS')
 THEN RAISE EXCEPTION 'canonical_research_requires_independent_review' USING ERRCODE='42501'; END IF;
 v_pass:=((v_grade->>'score')::int>=80 AND (v_grade->>'core_pass')::boolean
 AND coalesce(p_citations_verified,false));
 IF v_pass AND NOT EXISTS(SELECT 1 FROM public.buklod_point_rules r
 WHERE r.activity_type='saliksik_master' AND r.is_active
 AND r.base_points=35 AND r.max_points_per_event>=35)
 THEN RAISE EXCEPTION 'master_point_rule_unavailable'; END IF;
 IF v_pass AND NOT EXISTS(SELECT 1 FROM public.buklod_point_rules r
 WHERE r.activity_type='saliksik_series' AND r.is_active
 AND r.base_points=50 AND r.max_points_per_event>=50)
 THEN RAISE EXCEPTION 'series_point_rule_unavailable'; END IF;
 UPDATE public.saliksik_master_submissions SET status=CASE WHEN v_pass THEN 'approved' ELSE 'rework' END,
 score=(v_grade->>'score')::int,competency_scores=p_scores,
 citations_verified=coalesce(p_citations_verified,false),feedback=btrim(p_feedback),
 reviewed_by=auth.uid(),reviewed_at=now() WHERE id=a.id;
 IF v_pass THEN
  INSERT INTO public.saliksik_mastery(user_id,investigation_id,version)
  VALUES(a.user_id,i.id,i.version)
  ON CONFLICT DO NOTHING RETURNING true INTO v_new;
  IF coalesce(v_new,false) THEN
   INSERT INTO public.buklod_points_ledger(
    user_id,direction,points,activity_type,source_key,source_id,description)
   VALUES(a.user_id,'credit',35,'saliksik_master',
     'saliksik:'||i.id||':v'||i.version,i.id,
     'SALIKSIK written mastery: verified citations and independent Admin rubric')
   ON CONFLICT(user_id,source_key) DO NOTHING RETURNING id INTO v_id;
   UPDATE public.saliksik_mastery SET points_ledger_id=v_id
    WHERE user_id=a.user_id AND investigation_id=i.id AND version=i.version;
   IF v_id IS NOT NULL THEN v_pts:=35; END IF;
  END IF;
  SELECT count(*) INTO v_required FROM public.saliksik_investigations r
   WHERE r.collection_id=i.collection_id AND r.status='published';
  SELECT count(*) INTO v_earned FROM public.saliksik_mastery m
   JOIN public.saliksik_investigations r ON r.id=m.investigation_id
   WHERE m.user_id=a.user_id AND r.collection_id=i.collection_id
    AND m.version=r.version AND r.status='published';
  IF v_required=9 AND v_earned=9 THEN
    SELECT version INTO v_collection_version FROM public.saliksik_collections WHERE id=i.collection_id;
    v_new:=false;
    INSERT INTO public.saliksik_series_mastery(user_id,collection_id,version)
    SELECT a.user_id,c.id,c.version
    FROM public.saliksik_collections c WHERE c.id=i.collection_id AND c.status='published'
    ON CONFLICT DO NOTHING RETURNING true INTO v_new;
    IF coalesce(v_new,false) THEN
      INSERT INTO public.buklod_points_ledger(
        user_id,direction,points,activity_type,source_key,source_id,description)
      VALUES(a.user_id,'credit',50,'saliksik_series',
       'saliksik:series:'||i.collection_id||':v'||v_collection_version,i.collection_id,
       'SALIKSIK nine-part verified source and written mastery')
      ON CONFLICT(user_id,source_key) DO NOTHING RETURNING id INTO v_series;
      UPDATE public.saliksik_series_mastery SET points_ledger_id=v_series
       WHERE user_id=a.user_id AND collection_id=i.collection_id AND version=v_collection_version;
    END IF;
  END IF;
 END IF;
 RETURN jsonb_build_object('approved',v_pass,'score',v_grade->>'score',
    'core_pass',v_grade->>'core_pass','citations_verified',coalesce(p_citations_verified,false),
    'points',v_pts,'series_points',CASE WHEN v_series IS NULL THEN 0 ELSE 50 END,
    'claim_state',CASE WHEN v_pts>0 OR v_series IS NOT NULL THEN 'pending' ELSE null END);
END $function$;
revoke all on function public.saliksik_admin_master_review_v1(uuid,jsonb,boolean,text) from public,anon,authenticated,service_role;
do $verify$ declare body text;begin
 select pg_get_functiondef('public.saliksik_admin_master_review_v1(uuid,jsonb,boolean,text)'::regprocedure) into body;
 if strpos(body,'canonical_research_requires_independent_review')=0 or strpos(body,'canonical_research_requires_independent_review')>strpos(body,'UPDATE public.saliksik_master_submissions') then raise exception 'Independent-review guard missing or late';end if;
 if has_function_privilege('authenticated','public.saliksik_admin_master_review_v1(uuid,jsonb,boolean,text)','execute') or has_function_privilege('anon','public.saliksik_admin_master_review_v1(uuid,jsonb,boolean,text)','execute') or has_function_privilege('service_role','public.saliksik_admin_master_review_v1(uuid,jsonb,boolean,text)','execute') then raise exception 'Standby ACL changed';end if;
end $verify$;
commit;
