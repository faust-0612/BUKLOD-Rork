-- DEV candidate only. Do not execute against production before migration review and RC.
-- Additive v8: preserve v7 and its grants. Chronological keyset pages hydrate only selected rows.
-- Ranked discovery intentionally uses a fixed recent pool of 500 authorized rows; not a frozen score snapshot.
create or replace function public.get_buklod_public_community_feed_v8_page(
  p_location_scope_id uuid default null,
  p_mode text default 'for_you',
  p_limit integer default 40,
  p_offset integer default 0,
  p_before_created_at timestamptz default null,
  p_before_id uuid default null
)
returns table(
  id uuid,user_id uuid,author_name text,group_id uuid,church_id uuid,audience text,body text,category text,
  created_at timestamptz,media_path text,media_mime_type text,media_size_bytes bigint,reaction_counts jsonb,
  total_reactions bigint,comment_count bigint,mentions jsonb,score_total numeric,score_recency numeric,
  score_scope_relevance numeric,score_interaction_affinity numeric,score_content_preference numeric,
  score_engagement numeric,score_priority numeric,is_following_author boolean,shares_active_scope boolean
)
language plpgsql stable security definer set search_path to ''
as $function$
declare
  actor uuid := (select auth.uid());
  safe_limit integer := least(100,greatest(1,coalesce(p_limit,40)));
  safe_offset integer := greatest(0,coalesce(p_offset,0));
  ranked boolean := p_mode='for_you';
begin
  if actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if p_mode is null or p_mode not in ('for_you','latest','following') then raise exception 'Invalid feed mode'; end if;
  if not exists (select 1 from public.profiles v where v.id=actor and v.is_active=true) then return; end if;
  if (p_before_created_at is null) <> (p_before_id is null) then raise exception 'Incomplete feed cursor'; end if;
  if ranked and p_before_id is not null then raise exception 'Ranked feed requires offset'; end if;
  if not ranked and safe_offset<>0 then raise exception 'Chronological feed requires keyset cursor'; end if;
  if ranked and safe_offset>=500 then return; end if;
  if p_location_scope_id is not null then
    if not exists (select 1 from public.buklod_scopes s where s.id=p_location_scope_id and s.scope_type='LOCAL' and s.status in ('ACTIVE','RESTRICTED')) then
      raise exception 'Invalid Public Community location filter';
    end if;
    if not public.buklod_is_system_admin() and not exists (select 1 from public.buklod_scope_memberships m where m.scope_id=p_location_scope_id and m.user_id=actor and m.membership_status='ACTIVE') then
      raise exception 'Location filter is not available for this account' using errcode='42501';
    end if;
  end if;

  return query
  with weights as (
    select coalesce(max(weight) filter(where component='recency'),40)::numeric recency,
      coalesce(max(weight) filter(where component='scope_relevance'),20)::numeric scope_relevance,
      coalesce(max(weight) filter(where component='interaction_affinity'),15)::numeric interaction_affinity,
      coalesce(max(weight) filter(where component='content_preference'),10)::numeric content_preference,
      coalesce(max(weight) filter(where component='engagement'),10)::numeric engagement,
      coalesce(max(weight) filter(where component='priority'),5)::numeric priority
    from public.buklod_feed_weights
  ), actor_scopes as (
    select distinct m.scope_id from public.buklod_scope_memberships m join public.buklod_scopes s on s.id=m.scope_id
    where m.user_id=actor and m.membership_status='ACTIVE' and s.status in ('ACTIVE','RESTRICTED')
      and s.scope_type in ('CLUSTER','CHURCH','ORGANIZATION')
  ), selected as materialized (
    select cp.id, cp.user_id as stored_author, cp.created_at,
      coalesce(m.privacy,'public')='anonymous' as anonymous,
      o.owner_id as anonymous_owner
    from public.community_posts cp
    left join public.buklod_community_post_meta m on m.post_id=cp.id
    left join public.buklod_community_root_owners o on o.post_id=cp.id and m.privacy='anonymous'
    where cp.audience='public' and cp.scope_id is null and cp.deleted_at is null
      and coalesce(m.moderation_state,'approved')<>'blocked'
      and (
        (coalesce(m.privacy,'public')<>'anonymous' and cp.is_hidden=false
          and (coalesce(cp.author_only,false)=false or cp.user_id=actor)
          and exists (select 1 from public.profiles p where p.id=cp.user_id)
          and (p_location_scope_id is null or exists (select 1 from public.buklod_scope_memberships lm where lm.scope_id=p_location_scope_id and lm.user_id=cp.user_id and lm.membership_status='ACTIVE'))
          and (p_mode<>'following' or exists (select 1 from public.buklod_user_follows f where f.follower_id=actor and f.followed_user_id=cp.user_id)))
        or
        (m.privacy='anonymous' and o.owner_id is not null and coalesce(cp.is_hidden,false)=false
          and coalesce(cp.author_only,false)=false and p_mode<>'following'
          and (p_location_scope_id is null or public.buklod_scope_user_is_member_v1(p_location_scope_id,o.owner_id)))
      )
      and (p_before_id is null or (cp.created_at,cp.id)<(p_before_created_at,p_before_id))
    order by cp.created_at desc,cp.id desc
    limit (case when ranked then 500 else safe_limit end)
  ), reaction_grouped as (
    select r.post_id,r.reaction,count(*)::bigint cnt from public.reactions r join selected s on s.id=r.post_id
    group by r.post_id,r.reaction
  ), reaction_agg as (
    select r.post_id,sum(r.cnt)::bigint total_rx,jsonb_object_agg(r.reaction,r.cnt) counts from reaction_grouped r group by r.post_id
  ), comment_agg as (
    select c.post_id,count(*)::bigint total_comments from public.comments c join selected s on s.id=c.post_id
    where (case when s.anonymous then coalesce(c.is_hidden,false)=false else c.is_hidden=false end) group by c.post_id
  ), mention_agg as (
    select pm.post_id,jsonb_agg(jsonb_build_object('user_id',p.id,'full_name',p.full_name) order by p.full_name) mentions
    from public.post_mentions pm join selected s on s.id=pm.post_id and not s.anonymous
    join public.profiles p on p.id=pm.mentioned_user_id group by pm.post_id
  ), enriched as (
    select s.id,case when s.anonymous then null::uuid else s.stored_author end as user_id,
      case when s.anonymous then 'Anonymous BUKLOD Member' else coalesce(nullif(trim(a.full_name),''),'BUKLOD Member') end::text as author_name,
      cp.group_id,cp.church_id,cp.audience,cp.body,cp.category,cp.created_at,cp.media_path,cp.media_mime_type,cp.media_size_bytes::bigint,
      coalesce(r.counts,'{}'::jsonb) as reaction_counts,coalesce(r.total_rx,0)::bigint total_reactions,
      coalesce(c.total_comments,0)::bigint comment_count,coalesce(ma.mentions,'[]'::jsonb) mentions,
      s.anonymous,s.anonymous_owner,coalesce(cp.feed_priority,0)::numeric feed_priority,
      case when s.anonymous then false else exists (select 1 from public.buklod_user_follows f where f.follower_id=actor and f.followed_user_id=s.stored_author) end is_following_author,
      case when s.anonymous then false else exists (select 1 from actor_scopes mine join public.buklod_scope_memberships theirs on theirs.scope_id=mine.scope_id and theirs.user_id=s.stored_author and theirs.membership_status='ACTIVE') end shares_active_scope,
      extract(epoch from (now()-cp.created_at))/3600.0 age_hours
    from selected s join public.community_posts cp on cp.id=s.id
    left join public.profiles a on a.id=s.stored_author and not s.anonymous
    left join reaction_agg r on r.post_id=s.id left join comment_agg c on c.post_id=s.id left join mention_agg ma on ma.post_id=s.id
  ), scored as (
    select e.*,
      case when e.anonymous then greatest(0,40*exp(-e.age_hours/72.0))
        else round(least(1::numeric,greatest(0::numeric,exp(-e.age_hours/72.0)::numeric))*w.recency,2) end::numeric recency_score,
      case when e.anonymous then 7 else round(least(1::numeric,(0.35+case when e.shares_active_scope then 0.30 else 0 end+case when p_location_scope_id is not null then 0.20 else 0 end)::numeric)*w.scope_relevance,2) end::numeric scope_score,
      case when e.anonymous then case when e.anonymous_owner=actor then 13.5 else 1.5 end
        else round((case when e.user_id=actor then 0.90 when e.is_following_author then 0.85 when e.shares_active_scope then 0.65 else 0.10 end)::numeric*w.interaction_affinity,2) end::numeric affinity_score,
      case when e.anonymous then 2.5 else round(0.25*w.content_preference,2) end::numeric content_score,
      case when e.anonymous then least(10,ln(1+e.total_reactions+e.comment_count*2)/ln(21)*10)
        else round(least(1::numeric,ln(1.0+e.total_reactions::numeric+e.comment_count::numeric*2.0)/ln(21.0))*w.engagement,2) end::numeric engagement_score,
      case when e.anonymous then greatest(0,least(5,e.feed_priority/2))
        else round(least(1::numeric,greatest(0::numeric,e.feed_priority/10.0))*w.priority,2) end::numeric priority_score
    from enriched e cross join weights w
  ), final as (
    select s.*,case when s.anonymous then s.recency_score+s.scope_score+s.affinity_score+s.content_score+s.engagement_score+s.priority_score
      else round(s.recency_score+s.scope_score+s.affinity_score+s.content_score+s.engagement_score+s.priority_score,2) end::numeric total_score
    from scored s
  )
  select f.id,f.user_id,f.author_name,f.group_id,f.church_id,f.audience,f.body,f.category,f.created_at,f.media_path,f.media_mime_type,f.media_size_bytes,
    f.reaction_counts,f.total_reactions,f.comment_count,f.mentions,f.total_score,f.recency_score,f.scope_score,f.affinity_score,f.content_score,
    f.engagement_score,f.priority_score,f.is_following_author,f.shares_active_scope
  from final f
  order by case when ranked then f.total_score end desc nulls last,f.created_at desc,f.id desc
  limit safe_limit offset case when ranked then safe_offset else 0 end;
end;
$function$;
revoke all on function public.get_buklod_public_community_feed_v8_page(uuid,text,integer,integer,timestamptz,uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_buklod_public_community_feed_v8_page(uuid,text,integer,integer,timestamptz,uuid) to authenticated, service_role;
