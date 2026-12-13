-- Read-only live catalog snapshot 2026-12-07. DISPOSABLE TEST ONLY; never deploy this fixture.
CREATE OR REPLACE FUNCTION private.buklod_comment_bp_budget_v1(p_user_id uuid, p_creator_id uuid, p_source_key text, p_points integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_day date := (pg_catalog.now() at time zone 'Asia/Manila')::date;
  v_start timestamptz := v_day::timestamp at time zone 'Asia/Manila';
  v_end timestamptz := (v_day + 1)::timestamp at time zone 'Asia/Manila';
  v_total bigint;
  v_pair bigint;
  v_comment_id uuid;
  v_id_text text;
  v_kind text;
begin
  if p_user_id is null or p_creator_id is null or p_user_id = p_creator_id
     or p_points is null or p_points <= 0 or p_source_key is null
     or pg_catalog.btrim(p_source_key) = '' then
    return false;
  end if;
  -- Resolve authoritative source and original post creator.
  if p_source_key like 'r36:engager:%:event:%:cp' then
    v_kind := pg_catalog.split_part(p_source_key,':',3);
    v_id_text := pg_catalog.split_part(p_source_key,':',5);
    if v_kind not in ('comment','reply')
      or v_id_text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or p_source_key <> 'r36:engager:'||v_kind||':event:'||v_id_text||':cp' then return false; end if;
    select e.source_entity_id into v_comment_id
    from private.buklod_r36_social_impact_events e
    where e.id=v_id_text::uuid and e.actor_user_id=p_user_id
      and e.creator_user_id=p_creator_id and e.engagement_kind=v_kind
      and e.qualification_state='qualified'
      and exists(select 1 from public.comments c where c.id=e.source_entity_id and c.post_id=e.content_id);
  elsif p_source_key like 'community_comment:%' then
    v_id_text := pg_catalog.split_part(p_source_key,':',2);
    if v_id_text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or p_source_key <> 'community_comment:'||v_id_text then return false; end if;
    v_comment_id := v_id_text::uuid;
  else return false; end if;
  if v_comment_id is null or not exists(
    select 1 from public.comments c join public.community_posts post on post.id=c.post_id
    where c.id=v_comment_id and c.user_id=p_user_id and post.user_id=p_creator_id
      and not coalesce(c.is_hidden,false) and c.deleted_at is null
      and pg_catalog.char_length(pg_catalog.btrim(coalesce(c.body,'')))>=20
      and coalesce((private.buklod_r36_meaningful_text_signal_v1(c.body)->>'economic_meaningful_candidate')::boolean,false)
  ) then return false; end if;
  -- Supabase's normal READ COMMITTED requests observe the preceding locked transaction.
  -- A stronger transaction snapshot cannot safely enforce a read-then-write budget.
  if pg_catalog.current_setting('transaction_isolation') not in ('read committed','read uncommitted') then
    raise exception 'Comment BP budget requires a fresh transaction snapshot' using errcode='40001';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('buklod:comment-bp:' || p_user_id::text || ':' || v_day::text,0)
  );
  if exists(select 1 from public.buklod_points_ledger l
    where l.user_id=p_user_id and l.source_key=p_source_key) then
    return false;
  end if;
  select coalesce(sum(l.points),0),
         coalesce(sum(l.points) filter(where coalesce(e.creator_user_id,post.user_id)=p_creator_id),0)
    into v_total,v_pair
  from public.buklod_points_ledger l
  left join private.buklod_r36_social_impact_events e
    on l.activity_type in ('r36_engager_comment','r36_engager_reply') and e.id=l.source_id
  left join public.comments c
    on l.activity_type='community_comment' and c.id=l.source_id
  left join public.community_posts post on post.id=c.post_id
  where l.user_id=p_user_id and l.direction='credit'
    and l.activity_type in ('r36_engager_comment','r36_engager_reply','community_comment')
    and l.created_at>=v_start and l.created_at<v_end;
  return v_total + p_points <= 20 and v_pair + p_points <= 6;
end;
$function$;

CREATE OR REPLACE FUNCTION private.buklod_r36_meaningful_text_signal_v1(p_text text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_raw text := btrim(coalesce(p_text,''));
  v_normalized text;
  v_alnum text;
  v_words text[];
  v_repeated_same_token boolean := false;
  v_is_trivial boolean := false;
  v_reason text := 'meaningful_candidate';
begin
  if v_raw = '' then
    return jsonb_build_object(
      'economic_meaningful_candidate',false,
      'reason','blank',
      'repeat_signal',false
    );
  end if;

  v_normalized := lower(v_raw);
  v_normalized := regexp_replace(v_normalized, '[[:punct:]]+', ' ', 'g');
  v_normalized := btrim(regexp_replace(v_normalized, '[[:space:]]+', ' ', 'g'));
  v_alnum := regexp_replace(lower(v_raw), '[^[:alnum:]]', '', 'g');

  if v_alnum = '' then
    return jsonb_build_object(
      'economic_meaningful_candidate',false,
      'reason','emoji_or_punctuation_only',
      'repeat_signal',true
    );
  end if;

  v_is_trivial := v_normalized = any(array['nice','wow','up','good']);
  if v_is_trivial then
    return jsonb_build_object(
      'economic_meaningful_candidate',false,
      'reason','trivial_engagement_text',
      'repeat_signal',false,
      'normalized',v_normalized
    );
  end if;

  v_words := regexp_split_to_array(v_normalized, '[[:space:]]+');
  if coalesce(array_length(v_words,1),0) >= 2 then
    select not exists(
      select 1 from unnest(v_words) as w
      where w is distinct from v_words[1]
    ) into v_repeated_same_token;
  end if;

  if v_repeated_same_token then
    v_reason := 'repeated_token_signal_review';
  end if;

  return jsonb_build_object(
    'economic_meaningful_candidate',true,
    'reason',v_reason,
    'repeat_signal',v_repeated_same_token,
    'normalized',v_normalized,
    'note','Ambiguous non-trivial text remains a candidate; this helper does not auto-block content.'
  );
end;
$function$;

revoke all on function private.buklod_comment_bp_budget_v1(uuid,uuid,text,integer),private.buklod_r36_meaningful_text_signal_v1(text) from public,anon,authenticated,service_role;
