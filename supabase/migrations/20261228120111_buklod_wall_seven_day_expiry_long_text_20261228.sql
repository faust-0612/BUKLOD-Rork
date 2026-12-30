-- Wall lifecycle: day-seven logical deletion, including shared ordinary posts.
-- Preserve bodies and shared/financial/academic/official records; storage drain retains its existing reference safeguards.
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
 from public.community_posts p where p.created_at<now()-interval '7 days' and not p.is_hidden and p.deleted_at is null and p.category in ('reflection','discussion','encouragement','testimony') and p.devotional_id is null and p.user_id is not null and not private.buklod_is_platform_official_v1(p.user_id)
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
 return v_count;
end $function$;
revoke all on function private.buklod_wall_expire_visible_v1(integer) from public,anon,authenticated;

-- Expand existing bounded text policy from 12,000 to 24,000 characters.
CREATE OR REPLACE FUNCTION public.update_buklod_community_post_v1(p_post_id uuid, p_body text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid:=(select auth.uid()); v_owner uuid; v_body text:=trim(coalesce(p_body,''));
begin
  if v_actor is null then raise exception 'Authentication required'; end if; select public.buklod_community_root_owner_v1(p_post_id) into v_owner; if v_owner is null then raise exception 'Post not found'; end if;
  if v_owner<>v_actor and not public.is_system_admin() then raise exception 'Only the author can edit this post'; end if;
  if char_length(v_body)<1 or char_length(v_body)>24000 or public.buklod_community_hard_block_v1(v_body) then raise exception 'This post cannot be saved'; end if;
  update public.community_posts set body=v_body,updated_at=now() where id=p_post_id and deleted_at is null;
  update public.buklod_community_post_meta set moderation_state='pending',moderation_reason=null,moderated_at=null,updated_at=now() where post_id=p_post_id;
end
$function$;

CREATE OR REPLACE FUNCTION public.create_buklod_community_living_post_v2(p_kind text, p_privacy text DEFAULT 'public'::text, p_body text DEFAULT ''::text, p_title text DEFAULT NULL::text, p_topic text DEFAULT NULL::text, p_quiet_mode boolean DEFAULT false, p_poll_options jsonb DEFAULT NULL::jsonb, p_challenge_config jsonb DEFAULT NULL::jsonb, p_context_config jsonb DEFAULT '{}'::jsonb, p_media_path text DEFAULT NULL::text, p_media_mime_type text DEFAULT NULL::text, p_media_size_bytes bigint DEFAULT NULL::bigint)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid:=(select auth.uid()); v_kind text:=lower(trim(coalesce(p_kind,'open_discussion'))); v_privacy text:=lower(trim(coalesce(p_privacy,'public')));
  v_body text:=trim(coalesce(p_body,'')); v_post_id uuid; v_media_path text:=nullif(trim(coalesce(p_media_path,'')),''); v_mime text:=lower(trim(coalesce(p_media_mime_type,'')));
begin
  if v_actor is null then raise exception 'Authentication required'; end if;
  if not exists(select 1 from public.profiles p where p.id=v_actor and p.is_active=true) then raise exception 'Active BUKLOD account required'; end if;
  if v_kind <> all(array['question','need_advice','challenge','poll','idea','encouragement','help_needed','share_a_win','decision','resource','story','open_discussion','moment']::text[]) then raise exception 'Invalid Community post type'; end if;
  if v_privacy not in ('public','anonymous') then raise exception 'Invalid Community privacy'; end if;
  if v_kind='resource' and v_privacy='anonymous' then raise exception 'Resource posts show the sharer name so file ownership stays clear'; end if;
  if char_length(v_body)>24000 then raise exception 'Community post is too long'; end if;
  if public.buklod_community_hard_block_v1(v_body) then raise exception 'This content cannot be posted'; end if;
  if v_privacy='anonymous' and (v_body ~* '\m(?:\+?63|0)?9[0-9]{9}\M' or v_body ~* '[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}') then raise exception 'Remove identifying contact details from an anonymous post'; end if;
  if v_kind='poll' and (p_poll_options is null or jsonb_typeof(p_poll_options)<>'array' or jsonb_array_length(p_poll_options)<2) then raise exception 'A poll needs at least two choices'; end if;
  if v_privacy='anonymous' then
    if v_media_path is not null then
      if (storage.foldername(v_media_path))[1] is distinct from 'anonymous-media' then raise exception 'Anonymous media must use an opaque BUKLOD path'; end if;
      if v_mime<>'image/jpeg' then raise exception 'Anonymous Community media must be a JPEG photo'; end if;
      if coalesce(p_media_size_bytes,0)<1 or p_media_size_bytes>5242880 then raise exception 'Anonymous photos are limited to 5 MB'; end if;
      if not exists(select 1 from storage.objects o where o.bucket_id='community-media' and o.name=v_media_path) then raise exception 'Anonymous Community photo was not found'; end if;
    end if;
    insert into public.community_posts(user_id,group_id,church_id,audience,category,body,media_path,media_mime_type,media_size_bytes,media_duration_seconds,is_reel,author_only)
    values(v_actor,null,null,'public','reflection',coalesce(nullif(v_body,''),'Shared a photo.'),v_media_path,nullif(v_mime,''),p_media_size_bytes,null,false,false)
    returning id into v_post_id;
    insert into public.buklod_community_root_owners(post_id,owner_id) values(v_post_id,v_actor);
    update public.community_posts set user_id=null where id=v_post_id;
  else
    select public.create_buklod_community_post_v3('public',null,'reflection',v_body,p_media_path,p_media_mime_type,p_media_size_bytes,'{}'::uuid[],null,false) into v_post_id;
  end if;
  perform public.set_buklod_community_post_meta_v1(v_post_id,v_kind,v_privacy,p_title,p_topic,coalesce(p_quiet_mode,false),p_poll_options,p_challenge_config,coalesce(p_context_config,'{}'::jsonb));
  update public.buklod_community_post_meta set moderation_state='pending',updated_at=now() where post_id=v_post_id;
  return v_post_id;
end
$function$;
