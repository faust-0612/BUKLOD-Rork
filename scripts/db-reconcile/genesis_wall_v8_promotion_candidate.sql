-- Coordinated Genesis rollout candidate. Stage only after review; grants remain OFF.
-- Publish Genesis MAIN only after the cutover transaction and matching rollback have been authorized.
begin;
create schema if not exists private;
create table if not exists private.buklod_wall_feed_sessions_v8 (
  id uuid primary key default gen_random_uuid(),
  actor uuid not null,
  location_id uuid,
  post_ids uuid[] not null check (cardinality(post_ids)<=500),
  created_at timestamptz not null default now()
);
alter table private.buklod_wall_feed_sessions_v8 enable row level security;
revoke all on private.buklod_wall_feed_sessions_v8 from public, anon, authenticated, service_role;
create index if not exists buklod_wall_feed_sessions_v8_actor_created_idx on private.buklod_wall_feed_sessions_v8(actor,created_at desc);
create index if not exists buklod_wall_feed_sessions_v8_created_idx on private.buklod_wall_feed_sessions_v8(created_at);

-- A single eligibility predicate is used for both candidate creation and page read.
-- No owner identifiers leave this internal function for anonymous posts.
create or replace function private.buklod_wall_eligible_v8(p_post uuid,p_actor uuid,p_location uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select p_actor is not null and p_actor=(select auth.uid()) and exists(
    select 1 from public.community_posts p
    left join public.buklod_community_post_meta m on m.post_id=p.id
    left join public.buklod_community_root_owners o on o.post_id=p.id
    where p.id=p_post and p.audience='public' and p.scope_id is null
      and p.deleted_at is null and p.is_hidden=false
      -- Wall-specific rows only; preserve independent Today’s Best/Reels surfaces and v7.
      and not coalesce(p.is_reel,false)
      and strpos(coalesce(p.body,''),chr(8203)||chr(8204)||chr(8205)||chr(8288))=0
      and strpos(coalesce(p.media_path,''),'marites-')=0
      and coalesce(m.moderation_state,'approved')<>'blocked'
      and coalesce(m.privacy,'public') in ('public','anonymous')
      and (not coalesce(p.author_only,false) or
           (coalesce(m.privacy,'public')<>'anonymous' and p.user_id=p_actor))
      and (coalesce(m.privacy,'public')<>'anonymous' or o.owner_id is not null)
      and public.can_view_community_post_v2(p.id)
      and (p_location is null or public.buklod_scope_user_is_member_v1(
        p_location,case when m.privacy='anonymous' then o.owner_id else p.user_id end))
  )
$$;
revoke all on function private.buklod_wall_eligible_v8(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create or replace function public.get_buklod_public_community_feed_v8_session(
  p_location_scope_id uuid default null,p_session_id uuid default null,
  p_rotate boolean default false,p_limit integer default 40,p_offset integer default 0)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  v_actor uuid := (select auth.uid());
  page_limit integer := greatest(1,least(coalesce(p_limit,40),100));
  page_offset integer := greatest(0,least(coalesce(p_offset,0),500));
  session_id uuid;
  ids uuid[];
  previous_ids uuid[] := '{}'::uuid[];
  seed uuid := gen_random_uuid();
  candidates jsonb;
  chosen uuid;
  chosen_owner uuid;
  last_owner uuid;
  selected uuid[] := '{}'::uuid[];
  lanes text[] := array['trending','fresh','discovery','relevant','trending','fresh','discovery','trending','fresh','discovery','relevant','trending','fresh','discovery','trending','fresh','discovery','relevant','trending','rediscovery'];
  lane text;
  i integer;
  novel integer := 0;
  target integer := 0;
  top_window integer := least(page_limit,10);
  consumed integer := 0;
  page_rows jsonb;
begin
  if v_actor is null or not exists(select 1 from public.profiles v where v.id=v_actor and v.is_active=true) then
    raise exception 'Authentication required' using errcode='42501';
  end if;
  if p_location_scope_id is not null and (
    not exists(select 1 from public.buklod_scopes s where s.id=p_location_scope_id and s.scope_type='LOCAL' and s.status in ('ACTIVE','RESTRICTED'))
    or (not public.buklod_is_system_admin() and not public.buklod_scope_user_is_member_v1(p_location_scope_id,v_actor))
  ) then raise exception 'Location filter unavailable' using errcode='42501'; end if;
  if p_session_id is not null then
    select s.id,s.post_ids into session_id,ids
      from private.buklod_wall_feed_sessions_v8 s
      where s.id=p_session_id and s.actor=v_actor and s.location_id is not distinct from p_location_scope_id
        and s.created_at>now()-interval '30 minutes';
    if session_id is null and not coalesce(p_rotate,false) then
      raise exception 'Wall feed session expired; refresh required' using errcode='22023';
    end if;
    previous_ids:=coalesce(ids[1:10],'{}'::uuid[]);
  end if;
  if session_id is null or coalesce(p_rotate,false) then
    if page_offset<>0 then raise exception 'New feed requires offset zero' using errcode='22023'; end if;
    -- Serialize creation per account; cap storage and clean expired snapshots.
    perform pg_advisory_xact_lock(hashtextextended(v_actor::text,8218));
    -- Only costly snapshot creation is throttled; existing pages remain readable.
    -- Keep the last four snapshots so the throttle cannot be bypassed by pruning.
    if (select count(*) from private.buklod_wall_feed_sessions_v8 s
        where s.actor=v_actor and s.created_at>clock_timestamp()-interval '10 seconds')>=4 then
      raise exception 'Please retry Wall refresh shortly' using errcode='PT429';
    end if;
    -- Opportunistic global expiry maintenance, bounded and nonblocking across accounts.
    -- No member content is deleted; only expired private snapshot IDs are removed.
    delete from private.buklod_wall_feed_sessions_v8 s where s.id in (
      select expired.id from private.buklod_wall_feed_sessions_v8 expired
      where expired.created_at<=clock_timestamp()-interval '30 minutes'
      order by expired.created_at,expired.id limit 100 for update skip locked
    );
    delete from private.buklod_wall_feed_sessions_v8 s where s.actor=v_actor and
      (s.created_at<=now()-interval '30 minutes' or s.id in (
        select old.id from private.buklod_wall_feed_sessions_v8 old where old.actor=v_actor
        order by old.created_at desc,old.id desc offset 3));
    -- Two bounded discovery windows. No full-table random sort.
    -- The older window rotates within the next 5,000 recent candidates.
    with recent as materialized (
      select p.id,p.created_at from public.community_posts p
      where p.audience='public' and p.scope_id is null and p.is_hidden=false and p.deleted_at is null
        and private.buklod_wall_eligible_v8(p.id,v_actor,p_location_scope_id)
      order by p.created_at desc,p.id desc limit 350
    ), older as materialized (
      select p.id,p.created_at from public.community_posts p
      where p.audience='public' and p.scope_id is null and p.is_hidden=false and p.deleted_at is null
        and private.buklod_wall_eligible_v8(p.id,v_actor,p_location_scope_id)
        and not exists(select 1 from recent r where r.id=p.id)
      order by p.created_at desc,p.id desc
      limit 150 offset case when (select count(*) from recent)<350 then 0 else
        (abs(hashtextextended(seed::text,19)%34)*150)::integer end
    ), fallback_older as materialized (
      select p.id,p.created_at from public.community_posts p
      where (select count(*) from older)<150
        and p.audience='public' and p.scope_id is null and p.is_hidden=false and p.deleted_at is null
        and private.buklod_wall_eligible_v8(p.id,v_actor,p_location_scope_id)
        and not exists(select 1 from recent r where r.id=p.id)
        and not exists(select 1 from older o where o.id=p.id)
      order by p.created_at desc,p.id desc limit (150-(select count(*) from older))
    ), pool as materialized (
      select * from recent union all select * from older union all select * from fallback_older
    ), owners as materialized (
      select p.id,p.created_at,case when m.privacy='anonymous' then o.owner_id else cp.user_id end owner_id
      from pool p join public.community_posts cp on cp.id=p.id
      left join public.buklod_community_post_meta m on m.post_id=p.id
      left join public.buklod_community_root_owners o on o.post_id=p.id
    ), interactions as (
      select r.post_id,r.user_id from public.reactions r join owners o on o.id=r.post_id
      where r.user_id<>o.owner_id and r.created_at>now()-interval '14 days'
      union
      select c.post_id,c.user_id from public.comments c join owners o on o.id=c.post_id
      where c.user_id<>o.owner_id and c.is_hidden=false and c.deleted_at is null
        and length(trim(c.body))>=20 and c.created_at>now()-interval '14 days'
    ), engagement as (
      select i.post_id,count(*) n from interactions i join public.profiles a on a.id=i.user_id and a.is_active=true group by i.post_id
    )
    select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'owner',o.owner_id,
      'age',greatest(0,extract(epoch from (now()-o.created_at))/3600),
      'eng',coalesce(e.n,0),
      'relevant',exists(select 1 from public.buklod_user_follows f where f.follower_id=v_actor and f.followed_user_id=o.owner_id),
      'prior',o.id=any(previous_ids))), '[]'::jsonb)
    into candidates from owners o left join engagement e on e.post_id=o.id;

    target:=least(3,top_window,(select count(*)::integer from jsonb_array_elements(candidates) c where not (c->>'prior')::boolean));
    for i in 1..jsonb_array_length(candidates) loop
      lane:=lanes[1+((i-1)%cardinality(lanes))];
      -- Weighted deterministic choice without replacement. Prior top window gets a soft penalty.
      -- Distinct recent active non-self engagement is a fraud-resistant proxy, NOT verified impressions.
      with remaining as (
        select (c->>'id')::uuid id,(c->>'owner')::uuid owner_id,(c->>'age')::numeric age,
          (c->>'eng')::numeric eng,(c->>'relevant')::boolean relevant,(c->>'prior')::boolean prior
        from jsonb_array_elements(candidates) c
        where not ((c->>'id')::uuid=any(selected))
          and not (i<=top_window and novel<target and top_window-i+1<=target-novel and (c->>'prior')::boolean)
      ), weighted as (
        select x.*,case lane when 'trending' then case when eng>0 then (1+ln(1+eng))*exp(-age/336) else 0 end
          when 'fresh' then case when age<=72 then exp(-age/48) else 0 end
          when 'discovery' then case when not prior then 1 else 0 end
          when 'relevant' then case when relevant then 1 else 0 end
          else case when age>=72 and eng>0 then (1+ln(1+eng))*exp(-age/336) else 0 end end weight
        from remaining x
      )
      select w.id,w.owner_id into chosen,chosen_owner from weighted w
      order by case when w.owner_id=last_owner then 1 else 0 end,
        case when w.weight>0 then 0 else 1 end,
        -ln((abs(hashtextextended(seed::text||':'||i::text||':'||w.id::text,23)%1000000000)+1)::numeric/1000000001)
          / (greatest(0.001,case when w.weight>0 then w.weight else 1+ln(1+w.eng) end)*
             case when i<=top_window and w.prior then 0.25 else 1 end),
        w.id limit 1;
      if chosen is null then exit; end if;
      selected:=array_append(selected,chosen);
      last_owner:=chosen_owner;
      if i<=top_window and not(chosen=any(previous_ids)) then novel:=novel+1; end if;
    end loop;
    insert into private.buklod_wall_feed_sessions_v8(actor,location_id,post_ids)
      values(v_actor,p_location_scope_id,selected) returning id,post_ids into session_id,ids;
  end if;
  -- Read the next visible rows, scanning past revoked/deleted rows without duplicates.
  -- Consume through the last returned ordinal, or the end if fewer than page_limit remain.
  with authorized as materialized (
    select u.id,u.ord from unnest(ids) with ordinality u(id,ord)
    where u.ord>page_offset and private.buklod_wall_eligible_v8(u.id,v_actor,p_location_scope_id)
    order by u.ord limit page_limit
  ), page as (
    select a.ord,p.id,case when m.privacy='anonymous' then null::uuid else p.user_id end user_id,
      case when m.privacy='anonymous' then 'Anonymous BUKLOD Member' else coalesce(nullif(trim(pr.full_name),''),'BUKLOD Member') end author_name,
      p.group_id,p.church_id,p.audience,p.body,p.category,p.created_at,p.media_path,p.media_mime_type,p.media_size_bytes,p.is_reel,
      coalesce(rx.counts,'{}'::jsonb) reaction_counts,coalesce(rx.total,0) total_reactions,
      coalesce(cm.n,0) comment_count,case when m.privacy='anonymous' then '[]'::jsonb else coalesce(mentions.items,'[]'::jsonb) end mentions,
      case when m.privacy='anonymous' then false else exists(select 1 from public.buklod_user_follows f where f.follower_id=v_actor and f.followed_user_id=p.user_id) end is_following_author,
      false shares_active_scope
    from authorized a join public.community_posts p on p.id=a.id
    left join public.buklod_community_post_meta m on m.post_id=p.id
    left join public.profiles pr on pr.id=p.user_id
    left join lateral (select jsonb_object_agg(t.reaction,t.n) counts,sum(t.n)::bigint total from
      (select r.reaction,count(*) n from public.reactions r where r.post_id=p.id group by r.reaction) t) rx on true
    left join lateral (select count(*) n from public.comments c where c.post_id=p.id and c.is_hidden=false and c.deleted_at is null) cm on true
    left join lateral (select jsonb_agg(jsonb_build_object('user_id',pr2.id,'full_name',pr2.full_name) order by pr2.full_name) items
      from public.post_mentions pm join public.profiles pr2 on pr2.id=pm.mentioned_user_id where pm.post_id=p.id) mentions on true
  )
  select coalesce(jsonb_agg(to_jsonb(p)-'ord' order by p.ord),'[]'::jsonb),
    case when count(*)<page_limit then cardinality(ids) else max(p.ord)::integer end
    into page_rows,consumed from page p;
  return jsonb_build_object('session_id',session_id,'rows',page_rows,'next_offset',greatest(page_offset,coalesce(consumed,page_offset)),
    'has_more',coalesce(consumed,0)<cardinality(ids));
end;
$$;
revoke all on function public.get_buklod_public_community_feed_v8_session(uuid,uuid,boolean,integer,integer) from public,anon,authenticated,service_role;

-- Chronological pages use the same post-authorization predicate as ranked snapshots.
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
    if not public.buklod_is_system_admin() and not public.buklod_scope_user_is_member_v1(p_location_scope_id,actor) then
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
    where cp.audience='public' and cp.scope_id is null and cp.deleted_at is null and cp.is_hidden=false
      and private.buklod_wall_eligible_v8(cp.id,actor,p_location_scope_id)
      and (p_mode<>'following' or (coalesce(m.privacy,'public')<>'anonymous' and exists (
        select 1 from public.buklod_user_follows f where f.follower_id=actor and f.followed_user_id=cp.user_id
      )))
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
    where (case when s.anonymous then coalesce(c.is_hidden,false)=false else c.is_hidden=false end) and c.deleted_at is null group by c.post_id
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
commit;
