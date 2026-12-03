-- REVIEW CANDIDATE ONLY: reconcile against current production before applying.
-- All location levels are already assigned by active scope membership.
-- Existing function identities, grants, RLS, and other scope types are preserved.
-- Apply atomically after isolated authorization and load tests.
BEGIN;
CREATE OR REPLACE FUNCTION public.buklod_connect_can_use_scope_room(_scope_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS(
    SELECT 1
    FROM public.buklod_scope_memberships m
    JOIN public.buklod_scopes s ON s.id=m.scope_id
    WHERE m.scope_id=_scope_id
      AND m.user_id=(SELECT auth.uid())
      AND m.membership_status='ACTIVE'
      AND (
        s.scope_type IN ('CLUSTER','CHURCH','ORGANIZATION')
        OR s.scope_type='LOCAL'
      )
  );
$function$;

CREATE OR REPLACE FUNCTION public.buklod_connect_community_rooms()
 RETURNS TABLE(scope_id uuid, scope_type text, scope_name text, geo_level text, last_message text, last_message_at timestamp with time zone, unread_count bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH actor AS (SELECT (SELECT auth.uid()) AS user_id),
  eligible AS (
    SELECT s.id,s.scope_type,s.name,s.geo_level,
      CASE s.scope_type
        WHEN 'LOCAL' THEN 0 WHEN 'CLUSTER' THEN 1
        WHEN 'CHURCH' THEN 2 WHEN 'ORGANIZATION' THEN 3 ELSE 9
      END AS ord
    FROM public.buklod_scope_memberships m
    JOIN public.buklod_scopes s ON s.id=m.scope_id
    CROSS JOIN actor a
    WHERE a.user_id IS NOT NULL
      AND m.user_id=a.user_id
      AND m.membership_status='ACTIVE'
      AND (
        s.scope_type IN('CLUSTER','CHURCH','ORGANIZATION')
        OR s.scope_type='LOCAL'
      )
  )
  SELECT
    e.id,e.scope_type,e.name,e.geo_level,
    CASE
      WHEN lm.id IS NULL THEN NULL
      WHEN nullif(btrim(lm.body),'') IS NOT NULL THEN lm.body
      WHEN lm.attachment_name IS NOT NULL THEN 'Attachment: '||lm.attachment_name
      ELSE 'Attachment'
    END,
    lm.created_at,
    (
      SELECT count(*)
      FROM public.buklod_connect_scope_messages um
      LEFT JOIN public.buklod_connect_scope_reads ur
        ON ur.scope_id=e.id AND ur.user_id=(SELECT auth.uid())
      WHERE um.scope_id=e.id
        AND um.sender_id<>(SELECT auth.uid())
        AND um.created_at>COALESCE(ur.last_read_at,'epoch'::timestamptz)
    )
  FROM eligible e
  LEFT JOIN LATERAL(
    SELECT m.id,m.body,m.attachment_name,m.created_at
    FROM public.buklod_connect_scope_messages m
    WHERE m.scope_id=e.id
    ORDER BY m.created_at DESC LIMIT 1
  ) lm ON true
  ORDER BY e.ord,e.name;
$function$;

CREATE OR REPLACE FUNCTION public.buklod_connect_unread_count()
 RETURNS bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH actor AS (SELECT (SELECT auth.uid()) AS user_id),
  direct_total AS (
    SELECT count(*)::bigint AS value
    FROM public.buklod_connect_direct_messages m
    JOIN public.buklod_connect_direct_threads t ON t.id=m.thread_id
    CROSS JOIN actor a
    LEFT JOIN public.buklod_connect_direct_reads r
      ON r.thread_id=t.id AND r.user_id=a.user_id
    WHERE a.user_id IS NOT NULL
      AND (t.user_one=a.user_id OR t.user_two=a.user_id)
      AND m.sender_id<>a.user_id
      AND m.created_at>COALESCE(r.last_read_at,'epoch'::timestamptz)
  ),
  scope_total AS (
    SELECT count(*)::bigint AS value
    FROM public.buklod_connect_scope_messages m
    JOIN public.buklod_scopes s ON s.id=m.scope_id
    JOIN public.buklod_scope_memberships sm ON sm.scope_id=s.id
    CROSS JOIN actor a
    LEFT JOIN public.buklod_connect_scope_reads r
      ON r.scope_id=s.id AND r.user_id=a.user_id
    WHERE a.user_id IS NOT NULL
      AND sm.user_id=a.user_id
      AND sm.membership_status='ACTIVE'
      AND (
        s.scope_type IN('CLUSTER','CHURCH','ORGANIZATION')
        OR s.scope_type='LOCAL'
      )
      AND m.sender_id<>a.user_id
      AND m.created_at>COALESCE(r.last_read_at,'epoch'::timestamptz)
  )
  SELECT COALESCE((SELECT value FROM direct_total),0)
       + COALESCE((SELECT value FROM scope_total),0);
$function$;

COMMIT;
