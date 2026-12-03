-- Review candidate: activate existing SALIKSIK rewards and member rollout together.
-- Requires an authorized application administrator and verified provider readiness.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, public;

DO $activate$
DECLARE
  changed integer;
BEGIN
  IF public.is_system_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'SALIKSIK activation requires a system administrator';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM (VALUES
      ('public.saliksik_research_request_r4(uuid,text,text,text)', 'cefa23c5b36047e2416eeb3d12f4946e'),
      ('public.saliksik_manuscript_access_v1(uuid)', '1207b83c7c2ffd5d7a755f1edb8aed32'),
      ('public.saliksik_auto_store_r4(uuid,uuid,jsonb)', '67da911d12e358d80648832242fb5a47'),
      ('public.saliksik_auto_master_settle_r4(uuid,uuid,jsonb,jsonb,boolean,text,jsonb,jsonb)', 'e982532ba9236a291538fdbb7b54f1d7')
    ) AS f(signature, fingerprint)
    WHERE md5(pg_get_functiondef(to_regprocedure(signature))) IS DISTINCT FROM fingerprint
  ) THEN
    RAISE EXCEPTION 'SALIKSIK standby ACL requires the reviewed function definitions';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM (VALUES
      ('public.saliksik_research_request_r4(uuid,text,text,text)', true),
      ('public.saliksik_manuscript_access_v1(uuid)', true),
      ('public.saliksik_auto_store_r4(uuid,uuid,jsonb)', false),
      ('public.saliksik_auto_master_settle_r4(uuid,uuid,jsonb,jsonb,boolean,text,jsonb,jsonb)', false)
    ) AS f(signature, member_callable)
    WHERE has_function_privilege('anon', signature, 'EXECUTE')
       OR has_function_privilege('authenticated', signature, 'EXECUTE') <> member_callable
       OR (NOT member_callable AND NOT has_function_privilege('service_role', signature, 'EXECUTE'))
  ) THEN
    RAISE EXCEPTION 'SALIKSIK activation requires the reviewed role grants';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM storage.buckets WHERE id = 'saliksik-source-originals' AND NOT public
  ) THEN
    RAISE EXCEPTION 'SALIKSIK activation requires the private originals bucket';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.saliksik_rollout WHERE id AND NOT member_enabled FOR UPDATE
  ) THEN
    RAISE EXCEPTION 'SALIKSIK activation requires a disabled member rollout';
  END IF;

  UPDATE public.buklod_point_rules AS rule
  SET is_active = true
  FROM (VALUES
    ('saliksik_discover', 10),
    ('saliksik_investigate', 20),
    ('saliksik_master', 35),
    ('saliksik_series', 50)
  ) AS expected(activity_type, points)
  WHERE rule.activity_type = expected.activity_type
    AND rule.base_points = expected.points
    AND rule.max_points_per_event = expected.points
    AND rule.daily_cap_points IS NULL
    AND rule.weekly_cap_points IS NULL
    AND NOT rule.is_active;

  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 4 THEN
    RAISE EXCEPTION 'SALIKSIK activation requires four unchanged standby reward rules';
  END IF;

  -- Reuse the existing administrator and published-collection checks.
  IF public.saliksik_admin_rollout_v1(true) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'SALIKSIK member rollout did not activate';
  END IF;
END
$activate$;

COMMIT;
