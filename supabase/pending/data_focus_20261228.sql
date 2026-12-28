-- Owner-approved data focus: protect Wall text and retain only needed alerts.
-- Intentionally leaves financial, academic, security, reward ledgers and music alone.
-- Retain photo-only expiry and all legacy eligibility protections; never clear body text.
CREATE OR REPLACE FUNCTION private.buklod_wall_expire_visible_v1(p_limit integer DEFAULT 100)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_count integer;
begin
 if p_limit is null or p_limit<1 or p_limit>250 then raise exception 'invalid expiry batch'; end if;
 with picked as materialized (
 select p.id,p.created_at,encode(sha256(convert_to(p.body,'UTF8')),'hex') digest,char_length(p.body) chars
 from public.community_posts p where p.created_at<now()-interval '7 days' and not p.is_hidden and p.deleted_at is null and p.updated_at<now()-interval '7 days' and p.body = '' and (p.media_path is not null or exists (select 1 from public.community_post_media m where m.post_id=p.id)) and p.category in ('reflection','discussion','encouragement','testimony') and p.devotional_id is null and p.user_id is not null and not private.buklod_is_platform_official_v1(p.user_id)
and not exists(select 1 from private.buklod_official_wall_audit_v1 a where a.post_id=p.id)
and not exists(select 1 from public.buklod_education_classroom_comments c where c.post_id=p.id)
and not exists(select 1 from public.buklod_community_moderation_events m where m.content_id=p.id)
and not exists(select 1 from public.buklod_community_post_meta m where m.post_id=p.id)
and not exists(select 1 from public.buklod_community_reward_pot_awards a where a.post_id=p.id)
and not exists(select 1 from public.weekly_recognition_publications r where r.post_id=p.id)
and not exists(select 1 from public.buklod_community_resources r where r.post_id=p.id)
and not exists(select 1 from public.buklod_community_resource_refs r where r.post_id=p.id)
and not exists(select 1 from public.buklod_community_dugtongs d where d.root_post_id=p.id)
and not exists(select 1 from public.buklod_community_challenge_members c where c.post_id=p.id)
and not exists(select 1 from public.buklod_community_poll_votes c where c.post_id=p.id)
and not exists(select 1 from public.community_post_internal_shares s where s.source_post_id=p.id or s.target_post_id=p.id)
and not exists(select 1 from private.buklod_community_qmp_events e where e.content_id=p.id and e.state not in ('QUALIFIED','DISQUALIFIED','REVERSED'))
and not exists(select 1 from private.buklod_community_qmp_events e join private.buklod_community_qmp_review_requests r on r.event_id=e.id where e.content_id=p.id and r.status in ('REQUESTED','UNDER_REVIEW'))
 and not exists(select 1 from private.buklod_wall_expired_source_v1 e where e.post_id=p.id)
 order by p.created_at,p.id limit p_limit for update of p skip locked
 ), retired as (
 update public.community_posts p set is_hidden=true
 from picked x where p.id=x.id and not p.is_hidden and p.deleted_at is null and p.created_at=x.created_at
 returning p.id
 ), evidence as (
 insert into private.buklod_wall_expired_source_v1(post_id,original_created_at,body_sha256,original_body_chars)
 select x.id,x.created_at,x.digest,x.chars from picked x join retired r on r.id=x.id
 returning post_id
 )
 select count(*)::integer into v_count from evidence;
 return v_count;
end $function$
;
revoke all on function private.buklod_wall_expire_visible_v1(integer) from public, anon, authenticated;

-- Ordinary Wall posts do not fan out push alerts. Official scope announcements still can.
CREATE OR REPLACE FUNCTION public.notify_new_community_post()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor_name text;
  member_record record;
  post_excerpt text;
  post_summary text;
begin
  if new.category is distinct from 'announcement' then return new; end if;
  -- Plain-text, bounded preview; never include media URLs or attachment keys.
  post_excerpt := btrim(regexp_replace(coalesce(new.body, ''), '[[:space:]]+', ' ', 'g'));
  if post_excerpt <> '' then
    post_summary := left(post_excerpt, 120) ||
      case when char_length(post_excerpt) > 120 then '…' else '' end;
  elsif coalesce(new.media_mime_type, '') like 'video/%' then
    post_summary := 'Shared a video';
  elsif coalesce(new.media_path, '') <> '' then
    post_summary := 'Shared a photo';
  else
    post_summary := 'Shared a post';
  end if;

  -- New exact-scope posts use scope_id rather than legacy group_id.
  -- Never notify for local/public/hidden/author-only rows here.
  if new.group_id is null then
    if new.audience is distinct from 'scope'
       or new.scope_id is null
       or new.is_hidden is distinct from false
       or new.deleted_at is not null
       or coalesce(new.author_only, false) then
      return new;
    end if;

    -- Exact scope only: no Organization/Cluster parent-child inheritance.
    if not exists (
      select 1 from public.buklod_scopes s
      where s.id = new.scope_id
        and s.status = 'ACTIVE'
        and s.scope_type in ('ORGANIZATION', 'CLUSTER')
    ) then
      return new;
    end if;

    select coalesce(nullif(p.full_name, ''), 'A BUKLOD member')
      into actor_name
    from public.profiles p
    where p.id = new.user_id;

    for member_record in
      select m.user_id
      from public.buklod_scope_memberships m
      join public.profiles recipient
        on recipient.id = m.user_id
       and recipient.is_active = true
      where m.scope_id = new.scope_id
        and m.membership_status = 'ACTIVE'
        and m.user_id <> new.user_id
        and not exists (
          select 1
          from public.notifications n
          where n.user_id = m.user_id
            and n.kind = 'community_post'
            and n.data ->> 'post_id' = new.id::text
        )
    loop
      perform public.queue_notification(
        member_record.user_id,
        'New post from ' || left(actor_name, 80),
        post_summary,
        'community_post',
        jsonb_build_object(
          'post_id', new.id,
          'scope_id', new.scope_id,
          'actor_id', new.user_id
        )
      );
    end loop;

    return new;
  end if;

  -- Legacy group path is intentionally unchanged.
  select coalesce(nullif(p.full_name, ''), 'A BUKLOD member')
    into actor_name
  from public.profiles p
  where p.id = new.user_id;

  for member_record in
    select gm.user_id
    from public.group_members gm
    where gm.group_id = new.group_id
      and gm.is_active = true
      and gm.user_id <> new.user_id
  loop
    perform public.queue_notification(
      member_record.user_id,
      'New post from ' || left(actor_name, 80),
      post_summary,
      'community_post',
      jsonb_build_object(
        'post_id', new.id,
        'group_id', new.group_id,
        'actor_id', new.user_id
      )
    );
  end loop;

  return new;
end;
$function$
;

-- Reuse the existing BEFORE INSERT filter so low-value notifications do not consume rows or push calls.
CREATE OR REPLACE FUNCTION private.buklod_faith_notification_opt_out_guard_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if lower(new.kind) in ('community_birthday','community_cluster_welcome','community_rank_up','community_reaction') then return null; end if;
  if lower(new.kind) ~ '^(formation_|devotional_|prayer_|bible_|faith_|daily_bible_)'
     and not exists (
       select 1 from public.buklod_user_preferences p
       where p.user_id = new.user_id and p.show_faith_content is true
     )
  then
    return null;
  end if;
  return new;
end;
$function$
;
revoke all on function private.buklod_faith_notification_opt_out_guard_v1() from public, anon, authenticated;

-- The legacy daily job remains responsible for old hidden media, cron history and cache.
-- Add a bounded-by-age history rule without a new scheduled job; date-specific faith reminders are stale after 7 days.
do $block$
declare j record;
begin
  select jobid,command into j from cron.job where jobname='buklod-disposable-retention-daily-v1';
  if not found then raise exception 'Expected existing retention job not found'; end if;
  if position('buklod_important_notifications_history_v2' in j.command)=0 then
    perform cron.alter_job(j.jobid,command:=j.command || $append$
-- buklod_important_notifications_history_v2
delete from public.notifications n where n.kind in ('devotional_reminder','formation_daily_reading_reminder','formation_lesson_reminder','community_post','community_reaction','community_birthday','community_cluster_welcome','community_character_reward','community_rank_up') and n.created_at < now()-interval '7 days'
and not exists(select 1 from public.buklod_classroom_notification_keys k where k.notification_id=n.id)
and not exists(select 1 from public.buklod_classroom_web_push_deliveries d where d.notification_id=n.id)
and not exists(select 1 from private.buklod_s2_promo_deliveries_2026 s where s.notification_id=n.id);
$append$);
  end if;
end $block$;

-- Preserve old award/points/collectibles/Shards history. Prevent new game mutations from existing clients.
revoke execute on function public.start_my_buklod_kingdom_mastery_v1(text),
 public.finish_my_buklod_kingdom_mastery_v1(uuid,jsonb),
 public.buy_my_buklod_kingdom_item_v1(text)
from public, anon, authenticated;
