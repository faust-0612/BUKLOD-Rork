-- Read-only SALIKSIK release contract. No account, manuscript or provider data is read.
-- Run against the exact target database. Provider/device checks are separate.
WITH acl_contract(signature, expected_role) AS (
 VALUES
  ('saliksik_catalog_v1(uuid)','authenticated'),
  ('saliksik_detail_v1(uuid,uuid)','authenticated'),
  ('saliksik_begin_v1(uuid,uuid)','authenticated'),
  ('saliksik_submit_v1(uuid,jsonb)','authenticated'),
  ('saliksik_master_get_v1(uuid)','authenticated'),
  ('saliksik_master_submit_v1(uuid,uuid,jsonb)','authenticated'),
  ('saliksik_manuscript_access_v1(uuid)','authenticated'),
  ('saliksik_academic_evidence_receipt_r4(uuid)','authenticated'),
  ('saliksik_my_research_r4(uuid)','authenticated'),
  ('saliksik_research_request_r4(uuid,text,text,text)','authenticated'),
  ('saliksik_research_status_r4(uuid)','authenticated'),
  ('saliksik_auto_lease_r4(uuid,uuid)','service_role'),
  ('saliksik_auto_store_r4(uuid,uuid,jsonb)','service_role'),
  ('saliksik_auto_hold_r4(uuid,uuid,text,boolean)','service_role'),
  ('saliksik_auto_master_lease_r4(uuid,uuid)','service_role'),
  ('saliksik_auto_master_settle_r4(uuid,uuid,jsonb,jsonb,boolean,text,jsonb,jsonb)','service_role'),
  ('saliksik_auto_master_hold_r4(uuid,uuid,text,boolean)','service_role'),
  ('saliksik_internal_service_r4()',NULL),
  ('saliksik_admin_rollout_v1(boolean)',NULL)
), acl AS (
 SELECT signature, expected_role, to_regprocedure('public.'||signature) AS oid FROM acl_contract
), rules_contract(activity_type,expected_bp) AS (
 VALUES ('saliksik_discover',10),('saliksik_investigate',20),('saliksik_master',35),('saliksik_series',50)
), findings AS (
 SELECT
  coalesce((SELECT bool_and(member_enabled) AND count(*)=1 FROM public.saliksik_rollout WHERE id),false) member_enabled,
  (SELECT count(*) FROM public.saliksik_collections WHERE status='published' AND source_mode='ADMIN_MANUSCRIPT') published_legacy_collections,
  (SELECT count(*) FROM public.saliksik_collections WHERE status='published' AND source_mode='CANONICAL_BIBLE_CORPUS') published_canonical_collections,
  (SELECT count(*) FROM (SELECT DISTINCT book_no,chapter_no FROM public.bible_verses WHERE translation_code='KJV') chapters) canonical_kjv_chapters,
  ARRAY(SELECT signature FROM acl WHERE oid IS NULL ORDER BY signature) missing_endpoints,
  ARRAY(SELECT signature FROM acl WHERE expected_role IS NOT NULL AND oid IS NOT NULL
    AND NOT has_function_privilege(expected_role,oid,'execute') ORDER BY signature) missing_grants,
  ARRAY(SELECT signature FROM acl WHERE oid IS NOT NULL AND
    (has_function_privilege('anon',oid,'execute')
    OR (expected_role IS DISTINCT FROM 'authenticated' AND has_function_privilege('authenticated',oid,'execute'))
    OR (expected_role IS DISTINCT FROM 'service_role' AND has_function_privilege('service_role',oid,'execute')))
    ORDER BY signature) unexpected_grants,
  ARRAY(SELECT p.oid::regprocedure::text FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND left(p.proname,9)='saliksik_' AND has_function_privilege('anon',p.oid,'execute')
    ORDER BY 1) anonymous_endpoints,
  ARRAY(SELECT c.activity_type FROM rules_contract c LEFT JOIN public.buklod_point_rules r USING(activity_type)
    WHERE (r.is_active AND r.base_points=c.expected_bp AND r.max_points_per_event>=c.expected_bp) IS DISTINCT FROM true
    ORDER BY c.activity_type) reward_blockers,
  (SELECT count(*)=1 AND bool_and(NOT public) FROM storage.buckets WHERE id='saliksik-source-originals') original_vault_private,
  coalesce(strpos(pg_get_functiondef(to_regprocedure('public.saliksik_admin_master_review_v1(uuid,jsonb,boolean,text)')),
    'canonical_research_requires_independent_review')>0,false) canonical_grade_guard,
  coalesce(strpos(pg_get_functiondef(to_regprocedure('public.saliksik_research_request_r4(uuid,text,text,text)')),
    'pg_advisory_xact_lock')>0,false) serialized_request_quota,
  coalesce(strpos(pg_get_functiondef(to_regprocedure('public.saliksik_internal_service_r4()')),
    'auth.role()')>0,false) service_claim_compatibility
)
-- Canonical members start a private research request; they do not need a prepublished
-- Admin manuscript. This checks database prerequisites only, not provider success.
SELECT *, (member_enabled AND canonical_kjv_chapters=1189 AND cardinality(missing_endpoints)=0
 AND cardinality(missing_grants)=0 AND cardinality(unexpected_grants)=0 AND cardinality(anonymous_endpoints)=0
 AND cardinality(reward_blockers)=0 AND original_vault_private
 AND canonical_grade_guard AND serialized_request_quota AND service_claim_compatibility) AS database_ready
FROM findings;
