-- DEV DRAFT: do not execute on production. Generate a real migration after isolated PostgreSQL verification.
-- V8 is additive; existing v7 clients and Following/Latest are untouched.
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
revoke all on private.buklod_wall_feed_sessions_v8 from public, anon, authenticated;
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
revoke all on function private.buklod_wall_eligible_v8(uuid,uuid,uuid) from public,anon,authenticated;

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
revoke all on function public.get_buklod_public_community_feed_v8_session(uuid,uuid,boolean,integer,integer) from public,anon;
grant execute on function public.get_buklod_public_community_feed_v8_session(uuid,uuid,boolean,integer,integer) to authenticated;
commit;
