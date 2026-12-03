-- REVIEW CANDIDATE ONLY — not an applied migration.
-- Preserve existing access checks, grant identity and output signature.
-- Generate a formal migration after isolated authorization/equivalence tests.
CREATE OR REPLACE FUNCTION public.buklod_scope_social_feed_v1(p_scope_id uuid, p_limit integer DEFAULT 80)
 RETURNS TABLE(id uuid, scope_id uuid, user_id uuid, category text, body text, created_at timestamp with time zone, author_name text, media_path text, media_mime_type text, media_size_bytes bigint, media_duration_seconds numeric, is_reel boolean, reaction_counts jsonb, my_reaction text, comment_count bigint, is_owner boolean, can_manage boolean)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_limit integer := greatest(1, least(coalesce(p_limit, 80), 200));
  v_can_manage boolean;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT public.buklod_scope_social_can_access(p_scope_id) THEN
    RAISE EXCEPTION 'This Community is exclusive to active members of this exact scope';
  END IF;
  v_can_manage := public.buklod_scope_social_can_manage(p_scope_id);
  RETURN QUERY
  WITH candidate_ids AS MATERIALIZED (
    SELECT cp.id FROM public.community_posts cp
    WHERE cp.scope_id=p_scope_id AND cp.audience='scope'
    UNION
    SELECT synced.post_id FROM public.buklod_community_public_scope_sync synced
    WHERE synced.scope_id=p_scope_id
  ), eligible AS MATERIALIZED (
    SELECT cp.* FROM candidate_ids ci
    JOIN public.community_posts cp ON cp.id=ci.id
    WHERE coalesce(cp.is_hidden,false)=false AND cp.deleted_at IS NULL
      AND public.can_view_community_post_v2(cp.id)
    ORDER BY cp.created_at DESC,cp.id DESC
    LIMIT v_limit
  )
  SELECT p.id,p_scope_id,p.user_id,p.category,p.body,p.created_at,
    coalesce(profile.full_name,'BUKLOD Member')::text,
    p.media_path,p.media_mime_type,p.media_size_bytes,p.media_duration_seconds,p.is_reel,
    coalesce((SELECT jsonb_object_agg(r.reaction,cnt) FROM
      (SELECT rx.reaction,count(*)::bigint AS cnt FROM public.reactions rx
       WHERE rx.post_id=p.id GROUP BY rx.reaction) r),'{}'::jsonb),
    (SELECT r.reaction FROM public.reactions r WHERE r.post_id=p.id AND r.user_id=v_user LIMIT 1),
    (SELECT count(*)::bigint FROM public.comments c WHERE c.post_id=p.id AND c.is_hidden=false),
    p.user_id=v_user,v_can_manage
  FROM eligible p LEFT JOIN public.profiles profile ON profile.id=p.user_id
  ORDER BY p.created_at DESC,p.id DESC;
END;
$function$;
