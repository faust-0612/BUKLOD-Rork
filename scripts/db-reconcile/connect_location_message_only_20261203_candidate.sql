-- DEV REVIEW CANDIDATE: based on live function definitions read 2026-12-03.
-- No deletion of historical messages or share audit rows. Existing grants/room membership preserved.
-- Before release validate RLS/direct fallback, realtime, unread, RPC authorization and other destinations.
-- Does not itself change production.
BEGIN;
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
        AND NOT (e.scope_type='LOCAL' AND coalesce(um.body,'') ~* '^\s*\[\[BUKLOD_SHARED_POST:[0-9a-f-]{36}\]\]')
        AND um.sender_id<>(SELECT auth.uid())
        AND um.created_at>COALESCE(ur.last_read_at,'epoch'::timestamptz)
    )
  FROM eligible e
  LEFT JOIN LATERAL(
    SELECT m.id,m.body,m.attachment_name,m.created_at
    FROM public.buklod_connect_scope_messages m
    WHERE m.scope_id=e.id
      AND NOT (e.scope_type='LOCAL' AND coalesce(m.body,'') ~* '^\s*\[\[BUKLOD_SHARED_POST:[0-9a-f-]{36}\]\]')
    ORDER BY m.created_at DESC LIMIT 1
  ) lm ON true
  ORDER BY e.ord,e.name;
$function$;

CREATE OR REPLACE FUNCTION public.buklod_connect_scope_messages_page_v2(_scope_id uuid, _limit integer DEFAULT 120, _before timestamp with time zone DEFAULT NULL::timestamp with time zone, _before_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF buklod_connect_scope_messages
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_limit integer := least(greatest(coalesce(_limit, 120), 1), 121);
begin
  if auth.uid() is null then
    raise exception 'Sign in is required';
  end if;

  -- Canonical room gate: active membership and permitted scope type.
  if not public.buklod_connect_can_use_scope_room(_scope_id) then
    raise exception 'This Connect room is not available';
  end if;

  return query
  select m.*
  from public.buklod_connect_scope_messages m
  where m.scope_id = _scope_id
    and NOT (coalesce(m.body,'') ~* '^\s*\[\[BUKLOD_SHARED_POST:[0-9a-f-]{36}\]\]' AND EXISTS (SELECT 1 FROM public.buklod_scopes loc WHERE loc.id=m.scope_id AND loc.scope_type='LOCAL'))
    and (
      _before is null
      or m.created_at < _before
      or (m.created_at = _before and m.id < _before_id)
    )
  order by m.created_at desc, m.id desc
  limit v_limit;
end;
$function$;

CREATE OR REPLACE FUNCTION public.buklod_connect_scope_messages_v1(_scope_id uuid, _limit integer DEFAULT 300)
 RETURNS TABLE(id uuid, scope_id uuid, sender_id uuid, sender_name text, body text, attachment_path text, attachment_name text, attachment_mime text, attachment_size bigint, created_at timestamp with time zone, deleted_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT
    m.id,
    m.scope_id,
    m.sender_id,
    COALESCE(NULLIF(btrim(p.full_name), ''), 'Member'),
    m.body,
    m.attachment_path,
    m.attachment_name,
    m.attachment_mime,
    m.attachment_size,
    m.created_at,
    m.deleted_at
  FROM public.buklod_connect_scope_messages m
  LEFT JOIN public.profiles p ON p.id = m.sender_id
  WHERE m.scope_id = _scope_id
    AND NOT (coalesce(m.body,'') ~* '^\s*\[\[BUKLOD_SHARED_POST:[0-9a-f-]{36}\]\]' AND EXISTS (SELECT 1 FROM public.buklod_scopes loc WHERE loc.id=m.scope_id AND loc.scope_type='LOCAL'))
    AND public.buklod_connect_can_use_scope_room(_scope_id)
  ORDER BY m.created_at ASC
  LIMIT LEAST(GREATEST(COALESCE(_limit, 300), 1), 500);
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
      AND NOT (s.scope_type='LOCAL' AND coalesce(m.body,'') ~* '^\s*\[\[BUKLOD_SHARED_POST:[0-9a-f-]{36}\]\]')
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

CREATE OR REPLACE FUNCTION public.buklod_internal_share_post_v2(p_post_id uuid, p_target_kind text, p_target_id uuid DEFAULT NULL::uuid)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user uuid :=
    (SELECT auth.uid());

  v_kind text :=
    upper(
      btrim(
        coalesce(
          p_target_kind,
          ''
        )
      )
    );

  v_source public.community_posts%rowtype;
  v_actor_church uuid;
  v_source_author text;
  v_body text;
  v_target_post uuid;
  v_target_message uuid;
  v_allowed boolean := false;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION
      'Authentication required';
  END IF;

  SELECT p.church_id
  INTO v_actor_church
  FROM public.profiles p
  WHERE
    p.id = v_user
    AND p.is_active = true;

  IF NOT found THEN
    RAISE EXCEPTION
      'Active BUKLOD account required';
  END IF;

  SELECT *
  INTO v_source
  FROM public.community_posts p
  WHERE
    p.id = p_post_id
    AND coalesce(
      p.is_hidden,
      false
    ) = false;

  IF NOT found THEN
    RAISE EXCEPTION
      'Post not found';
  END IF;

  SELECT
    coalesce(
      p.full_name,
      'BUKLOD Member'
    )
  INTO v_source_author
  FROM public.profiles p
  WHERE p.id =
    v_source.user_id;

  v_source_author :=
    coalesce(
      v_source_author,
      'BUKLOD Member'
    );

  -- Verify READ access to source post.
  IF v_source.audience = 'public' THEN
    v_allowed := true;

  ELSIF v_source.audience = 'local' THEN
    v_allowed :=
      v_actor_church IS NOT NULL
      AND v_source.church_id =
        v_actor_church;

  ELSIF v_source.audience = 'group' THEN
    v_allowed :=
      EXISTS (
        SELECT 1
        FROM public.group_members gm
        WHERE
          gm.group_id =
            v_source.group_id
          AND gm.user_id =
            v_user
          AND gm.is_active =
            true
      );

  ELSIF v_source.audience = 'scope' THEN
    v_allowed :=
      v_source.scope_id IS NOT NULL
      AND (
        public.buklod_is_system_admin()
        OR EXISTS (
          SELECT 1
          FROM public.buklod_scope_memberships sm
          WHERE
            sm.scope_id =
              v_source.scope_id
            AND sm.user_id =
              v_user
            AND sm.membership_status =
              'ACTIVE'
        )
      );
  END IF;

  IF NOT v_allowed THEN
    RAISE EXCEPTION
      'You do not have access to share this post';
  END IF;

  v_body :=
    left(
      concat(
        'Shared from ',
        v_source_author,
        E'\n\n',
        coalesce(
          v_source.body,
          ''
        )
      ),
      4000
    );

  IF v_kind = 'PUBLIC_WALL' THEN

    INSERT INTO public.community_posts (
      user_id,
      group_id,
      church_id,
      scope_id,
      audience,
      category,
      body,
      media_path,
      media_mime_type,
      media_size_bytes,
      media_duration_seconds,
      is_hidden
    )
    VALUES (
      v_user,
      NULL,
      v_actor_church,
      NULL,
      'public',
      coalesce(
        v_source.category,
        'encouragement'
      ),
      v_body,
      v_source.media_path,
      v_source.media_mime_type,
      v_source.media_size_bytes,
      v_source.media_duration_seconds,
      false
    )
    RETURNING id
    INTO v_target_post;

  ELSIF v_kind = 'LOCAL_WALL' THEN

    IF v_actor_church IS NULL THEN
      RAISE EXCEPTION
        'A Local Church/location is required';
    END IF;

    INSERT INTO public.community_posts (
      user_id,
      group_id,
      church_id,
      scope_id,
      audience,
      category,
      body,
      media_path,
      media_mime_type,
      media_size_bytes,
      media_duration_seconds,
      is_hidden
    )
    VALUES (
      v_user,
      NULL,
      v_actor_church,
      NULL,
      'local',
      coalesce(
        v_source.category,
        'encouragement'
      ),
      v_body,
      v_source.media_path,
      v_source.media_mime_type,
      v_source.media_size_bytes,
      v_source.media_duration_seconds,
      false
    )
    RETURNING id
    INTO v_target_post;

  ELSIF v_kind = 'GROUP_WALL' THEN

    IF
      p_target_id IS NULL
      OR NOT EXISTS (
        SELECT 1
        FROM public.group_members gm
        WHERE
          gm.group_id =
            p_target_id
          AND gm.user_id =
            v_user
          AND gm.is_active =
            true
      )
    THEN
      RAISE EXCEPTION
        'Active membership in the target Group/Cluster is required';
    END IF;

    INSERT INTO public.community_posts (
      user_id,
      group_id,
      church_id,
      scope_id,
      audience,
      category,
      body,
      media_path,
      media_mime_type,
      media_size_bytes,
      media_duration_seconds,
      is_hidden
    )
    VALUES (
      v_user,
      p_target_id,
      NULL,
      NULL,
      'group',
      coalesce(
        v_source.category,
        'encouragement'
      ),
      v_body,
      v_source.media_path,
      v_source.media_mime_type,
      v_source.media_size_bytes,
      v_source.media_duration_seconds,
      false
    )
    RETURNING id
    INTO v_target_post;

  ELSIF v_kind = 'SCOPE_WALL' THEN

    IF
      p_target_id IS NULL
      OR NOT EXISTS (
        SELECT 1
        FROM public.buklod_scopes s
        WHERE
          s.id = p_target_id
          AND s.scope_type IN (
            'ORGANIZATION',
            'CLUSTER'
          )
      )
      OR NOT (
        public.buklod_is_system_admin()
        OR EXISTS (
          SELECT 1
          FROM public.buklod_scope_memberships sm
          WHERE
            sm.scope_id =
              p_target_id
            AND sm.user_id =
              v_user
            AND sm.membership_status =
              'ACTIVE'
        )
      )
    THEN
      RAISE EXCEPTION
        'Active membership in the target Organization/Sub-organization/Cluster is required';
    END IF;

    INSERT INTO public.community_posts (
      user_id,
      group_id,
      church_id,
      scope_id,
      audience,
      category,
      body,
      media_path,
      media_mime_type,
      media_size_bytes,
      media_duration_seconds,
      is_hidden
    )
    VALUES (
      v_user,
      NULL,
      NULL,
      p_target_id,
      'scope',
      coalesce(
        v_source.category,
        'encouragement'
      ),
      v_body,
      v_source.media_path,
      v_source.media_mime_type,
      v_source.media_size_bytes,
      v_source.media_duration_seconds,
      false
    )
    RETURNING id
    INTO v_target_post;

  ELSIF v_kind = 'SCOPE_CONNECT' THEN

    IF
      p_target_id IS NULL
      OR NOT EXISTS (
        SELECT 1
        FROM public.buklod_scopes s
        WHERE
          s.id = p_target_id
          AND s.scope_type IN (
            'CHURCH',
            'CLUSTER',
            'ORGANIZATION'
          )
      )
      OR NOT (
        public.buklod_is_system_admin()
        OR EXISTS (
          SELECT 1
          FROM public.buklod_scope_memberships sm
          WHERE
            sm.scope_id =
              p_target_id
            AND sm.user_id =
              v_user
            AND sm.membership_status =
              'ACTIVE'
        )
      )
    THEN
      RAISE EXCEPTION
        'Active membership in the target Connect room is required';
    END IF;

    INSERT INTO
    public.buklod_connect_scope_messages (
      scope_id,
      sender_id,
      body
    )
    VALUES (
      p_target_id,
      v_user,
      left(
        concat(
          '[[BUKLOD_SHARED_POST:',
          p_post_id::text,
          ']]',
          E'\n',
          'Shared post from ',
          v_source_author,
          E'\n\n',
          coalesce(
            v_source.body,
            ''
          )
        ),
        4000
      )
    )
    RETURNING id
    INTO v_target_message;

  ELSIF v_kind = 'DIRECT_CONNECT' THEN

    IF
      p_target_id IS NULL
      OR NOT EXISTS (
        SELECT 1
        FROM public.buklod_connect_direct_threads t
        WHERE
          t.id = p_target_id
          AND (
            t.user_one = v_user
            OR t.user_two = v_user
          )
      )
    THEN
      RAISE EXCEPTION
        'Personal Connect is not available';
    END IF;

    INSERT INTO
    public.buklod_connect_direct_messages (
      thread_id,
      sender_id,
      body
    )
    VALUES (
      p_target_id,
      v_user,
      left(
        concat(
          '[[BUKLOD_SHARED_POST:',
          p_post_id::text,
          ']]',
          E'\n',
          'Shared post from ',
          v_source_author,
          E'\n\n',
          coalesce(
            v_source.body,
            ''
          )
        ),
        4000
      )
    )
    RETURNING id
    INTO v_target_message;

  ELSE
    RAISE EXCEPTION
      'Unsupported share destination';
  END IF;

  INSERT INTO
  public.community_post_internal_shares (
    source_post_id,
    shared_by,
    target_kind,
    target_scope_id,
    target_thread_id,
    target_post_id,
    target_message_id
  )
  VALUES (
    p_post_id,
    v_user,
    v_kind,
    CASE
      WHEN v_kind =
        'SCOPE_WALL'
        OR v_kind =
        'SCOPE_CONNECT'
      THEN p_target_id
      ELSE NULL
    END,
    CASE
      WHEN v_kind =
        'DIRECT_CONNECT'
      THEN p_target_id
      ELSE NULL
    END,
    v_target_post,
    v_target_message
  );

  RETURN (
    SELECT count(*)::bigint
    FROM public.community_post_internal_shares s
    WHERE
      s.source_post_id =
        p_post_id
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.buklod_internal_share_targets_v2()
 RETURNS TABLE(target_key text, target_kind text, target_id uuid, label text, detail text, sort_order integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user uuid :=
    (SELECT auth.uid());

  v_church_id uuid;
  v_church_name text;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION
      'Authentication required';
  END IF;

  SELECT
    p.church_id,
    c.name
  INTO
    v_church_id,
    v_church_name
  FROM public.profiles p
  LEFT JOIN public.churches c
    ON c.id = p.church_id
  WHERE
    p.id = v_user
    AND p.is_active = true;

  IF NOT found THEN
    RAISE EXCEPTION
      'Active BUKLOD account required';
  END IF;

  -- PUBLIC WALL
  RETURN QUERY
  SELECT
    'public-wall'::text,
    'PUBLIC_WALL'::text,
    NULL::uuid,
    'Public Wall'::text,
    'BUKLOD Public Community'::text,
    10;

  -- LOCAL / CHURCH WALL
  IF v_church_id IS NOT NULL THEN
    RETURN QUERY
    SELECT
      'local-wall'::text,
      'LOCAL_WALL'::text,
      v_church_id,
      coalesce(
        v_church_name,
        'My Local Church'
      )::text,
      'Local / Church Community Wall'::text,
      20;
  END IF;

  -- LEGACY GROUP / CLUSTER WALLS
  RETURN QUERY
  SELECT
    (
      'group-wall-' ||
      g.id::text
    )::text,
    'GROUP_WALL'::text,
    g.id,
    (
      g.name ||
      ' Wall'
    )::text,
    'BUKLOD Group / Cluster Wall'::text,
    30
  FROM public.group_members gm
  JOIN public.buklod_groups g
    ON g.id = gm.group_id
  WHERE
    gm.user_id = v_user
    AND gm.is_active = true
  ORDER BY
    g.name;

  -- EXACT ORG / SUB-ORG / CLUSTER WALLS
  RETURN QUERY
  SELECT
    (
      'scope-wall-' ||
      s.id::text
    )::text,
    'SCOPE_WALL'::text,
    s.id,
    (
      s.name ||
      ' Wall'
    )::text,
    CASE
      WHEN
        s.scope_type = 'ORGANIZATION'
        AND s.parent_scope_id IS NOT NULL
      THEN 'Sub-organization Wall'
      WHEN s.scope_type = 'ORGANIZATION'
      THEN 'Organization Wall'
      ELSE 'Cluster Wall'
    END::text,
    40
  FROM public.buklod_scope_memberships m
  JOIN public.buklod_scopes s
    ON s.id = m.scope_id
  WHERE
    m.user_id = v_user
    AND m.membership_status = 'ACTIVE'
    AND s.scope_type IN (
      'ORGANIZATION',
      'CLUSTER'
    )
  ORDER BY
    s.name;

  -- ALL COMMUNITY CONNECT ROOMS AVAILABLE BY EXACT ACTIVE MEMBERSHIP
  RETURN QUERY
  SELECT
    (
      'scope-connect-' ||
      s.id::text
    )::text,
    'SCOPE_CONNECT'::text,
    s.id,
    (
      s.name ||
      ' Connect'
    )::text,
    CASE
      WHEN
        s.scope_type = 'ORGANIZATION'
        AND s.parent_scope_id IS NOT NULL
      THEN 'Sub-organization Connect'
      WHEN s.scope_type = 'ORGANIZATION'
      THEN 'Organization Connect'
      WHEN s.scope_type = 'CLUSTER'
      THEN 'Cluster Connect'
      WHEN s.scope_type = 'CHURCH'
      THEN 'Church Connect'
      ELSE 'Location-based Connect'
    END::text,
    50
  FROM public.buklod_scope_memberships m
  JOIN public.buklod_scopes s
    ON s.id = m.scope_id
  WHERE
    m.user_id = v_user
    AND m.membership_status = 'ACTIVE'
    AND s.scope_type IN (
      'CHURCH',
      'CLUSTER',
      'ORGANIZATION'
    )
  ORDER BY
    s.name;

  -- PERSONAL CONNECT
  RETURN QUERY
  SELECT
    (
      'direct-connect-' ||
      t.id::text
    )::text,
    'DIRECT_CONNECT'::text,
    t.id,
    coalesce(
      p.full_name,
      'BUKLOD Member'
    )::text,
    'Personal Connect'::text,
    60
  FROM public.buklod_connect_direct_threads t
  LEFT JOIN public.profiles p
    ON p.id =
      CASE
        WHEN t.user_one = v_user
        THEN t.user_two
        ELSE t.user_one
      END
  WHERE
    t.user_one = v_user
    OR t.user_two = v_user
  ORDER BY
    coalesce(
      p.full_name,
      'BUKLOD Member'
    );
END;
$function$;
-- Existing SELECT and INSERT policies remain membership-gated. Close the direct fallback/realtime path too.
-- LOCAL scopes are visible to authenticated actors under the existing buklod_can_view_scope policy.
ALTER POLICY buklod_connect_scope_messages_read ON public.buklod_connect_scope_messages
  USING (public.buklod_connect_can_use_scope_room(scope_id) AND NOT (coalesce(body,'') ~* '^\s*\[\[BUKLOD_SHARED_POST:[0-9a-f-]{36}\]\]' AND EXISTS (SELECT 1 FROM public.buklod_scopes loc WHERE loc.id = buklod_connect_scope_messages.scope_id AND loc.scope_type='LOCAL')));
ALTER POLICY buklod_connect_scope_messages_insert ON public.buklod_connect_scope_messages
  WITH CHECK (sender_id = (SELECT auth.uid()) AND public.buklod_connect_can_use_scope_room(scope_id) AND NOT (coalesce(body,'') ~* '^\s*\[\[BUKLOD_SHARED_POST:[0-9a-f-]{36}\]\]' AND EXISTS (SELECT 1 FROM public.buklod_scopes loc WHERE loc.id = buklod_connect_scope_messages.scope_id AND loc.scope_type='LOCAL')));

COMMIT;
