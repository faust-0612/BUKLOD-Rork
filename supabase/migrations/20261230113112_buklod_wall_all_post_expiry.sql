-- Universal seven-day Wall visibility. Preserve all ledger and protected source records; existing reference-safe media drain stays unchanged.
CREATE OR REPLACE FUNCTION public.can_view_community_post_v2(p_post_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1 from public.community_posts cp
    join public.profiles viewer on viewer.id=auth.uid()
    where cp.id=p_post_id and viewer.is_active=true and cp.is_hidden=false and cp.deleted_at is null
      and cp.created_at>now()-interval '168 hours'
      and (coalesce(cp.author_only,false)=false or public.buklod_community_root_owner_v1(cp.id)=auth.uid() or public.is_system_admin())
      and (
        public.buklod_community_root_owner_v1(cp.id)=auth.uid() or public.is_system_admin() or cp.audience='public'
        or (cp.audience='local' and cp.church_id is not null and viewer.church_id=cp.church_id)
        or (cp.audience='group' and cp.group_id is not null and exists(select 1 from public.group_members gm where gm.group_id=cp.group_id and gm.user_id=auth.uid() and gm.is_active=true))
        or (cp.audience='scope' and cp.scope_id is not null and public.buklod_scope_can_access_v1(cp.scope_id))
      )
  )
$function$;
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
 from public.community_posts p where p.created_at<now()-interval '7 days' and not p.is_hidden and p.deleted_at is null and p.category in ('reflection','discussion','encouragement','testimony') and p.devotional_id is null and p.user_id is not null and (not private.buklod_is_platform_official_v1(p.user_id) or coalesce(p.feed_priority,0)=0)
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
 -- Protected records remain intact, but no Wall category remains visible after 168 hours.
 if v_count=0 then
   with picked as (
     select p.id from public.community_posts p
     where p.created_at<=now()-interval '168 hours' and p.is_hidden is not true and p.deleted_at is null
     order by p.created_at,p.id limit p_limit for update of p skip locked
   ), hidden as (
     update public.community_posts p set is_hidden=true
     from picked where p.id=picked.id and p.is_hidden is not true and p.deleted_at is null
     returning p.id
   ) select count(*)::integer into v_count from hidden;
 end if;
 return v_count;
end $function$;
revoke all on function private.buklod_wall_expire_visible_v1(integer) from public,anon,authenticated;
