-- DEV only. Deploy before enabling the matching JS candidate. No new tables,
-- balance writes, approval changes, or alternate audience/visibility grants.
-- Revert client first. Disable these two RPCs on rollback, retain receipt
-- columns for a later retry. Do not drop receipts or reinsert deleted content.
begin;

-- The authoritative entities are soft-deleted. Keep a scoped operation key
-- and immutable request digest on the row so an ambiguous response can be
-- recovered even after the author edits the post. No body copy is needed.
alter table public.community_posts add column if not exists wall_operation uuid,
  add column if not exists wall_fingerprint bytea;
alter table public.comments add column if not exists wall_operation uuid,
  add column if not exists wall_fingerprint bytea;
create unique index if not exists wall_once_post_1384 on public.community_posts(user_id, wall_operation)
  where wall_operation is not null;
create unique index if not exists wall_once_comment_1384 on public.comments(user_id, wall_operation)
  where wall_operation is not null;

-- Direct table APIs cannot assign or change a receipt. The private writer
-- sets the columns immediately after canonical creation, in the same tx.
create or replace function private.buklod_wall_guard_receipt_1384() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if tg_op='INSERT' then
    if new.wall_operation is not null or new.wall_fingerprint is not null then
      raise exception 'Cannot assign a Wall receipt' using errcode='42501';
    end if;
  elsif (new.wall_operation,new.wall_fingerprint) is distinct from (old.wall_operation,old.wall_fingerprint) then
    if old.wall_operation is not null or new.wall_operation is null or new.wall_fingerprint is null
       or pg_catalog.octet_length(new.wall_fingerprint)<>32
       or current_user in ('anon','authenticated','service_role') or new.user_id is distinct from auth.uid() then
      raise exception 'Cannot change a Wall receipt' using errcode='42501';
    end if;
  elsif old.wall_operation is not null and old.user_id is distinct from new.user_id then
    raise exception 'Cannot transfer a Wall receipt' using errcode='42501';
  end if;
  return new;
end $$;
revoke all on function private.buklod_wall_guard_receipt_1384() from public,anon,authenticated,service_role;
create trigger wall_once_post_guard_1384 before insert or update of wall_operation,wall_fingerprint,user_id
  on public.community_posts for each row execute function private.buklod_wall_guard_receipt_1384();
create trigger wall_once_comment_guard_1384 before insert or update of wall_operation,wall_fingerprint,user_id
  on public.comments for each row execute function private.buklod_wall_guard_receipt_1384();

-- One replacement for the existing per-page "my reactions" read. Only expose
-- an aggregate, the caller's own choice and canonical options for visible posts.
create or replace function private.buklod_wall_choices_1384(p_owner uuid,p_ids uuid[])
returns table(post_id uuid,reaction text,poll jsonb)
language sql stable security definer set search_path='' as $$
  select p.id,r.reaction::text,
    case when m.kind in ('poll','decision') and m.moderation_state is distinct from 'blocked'
         and jsonb_typeof(m.poll_options)='array' and jsonb_array_length(m.poll_options) between 2 and 8
      then public.get_buklod_community_poll_v1(p.id) else null end
  from (select distinct i from unnest(p_ids[1:50]) i) wanted
  join public.community_posts p on p.id=wanted.i
  left join public.reactions r on r.post_id=p.id and r.user_id=p_owner
  left join public.buklod_community_post_meta m on m.post_id=p.id
  where p_owner=auth.uid() and public.can_view_community_post_v2(p.id)
    and p.created_at>now()-interval '168 hours'
    and m.moderation_state is distinct from 'blocked'
$$;
create or replace function public.buklod_wall_choices_1384(p_owner uuid,p_ids uuid[])
returns table(post_id uuid,reaction text,poll jsonb)
language sql stable security invoker set search_path='' as $$
  select * from private.buklod_wall_choices_1384(p_owner,p_ids)
$$;

create or replace function private.buklod_wall_apply_1384(p_owner uuid,p_operation uuid,p_action jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  verb text:=p_action->>'kind';
  post uuid:=(p_action->>'postId')::uuid;
  parent uuid:=(p_action->>'parentId')::uuid;
  target uuid:=(p_action->>'commentId')::uuid;
  scope_key uuid:=(p_action->>'scopeId')::uuid;
  audience text:=p_action->>'audience';
  category text:=p_action->>'category';
  group_key uuid:=(p_action->>'groupId')::uuid;
  body text:=btrim(coalesce(p_action->>'body',''));
  mentions uuid[];
  photo_size bigint:=(p_action->>'photoBytes')::bigint;
  path text;
  mime text;
  meta jsonb;
  digest bytea;
  recorded bytea;
  created uuid;
  desired text:=p_action->>'desired';
  prior text;
  actual text;
  option_id smallint;
  choices jsonb;
  ack jsonb;
begin
  if actor is null or actor is distinct from p_owner or p_operation is null or not exists(
    select 1 from public.profiles where id=actor and is_active
  ) then raise exception 'Active original account required' using errcode='42501'; end if;
  if jsonb_typeof(p_action) is distinct from 'object' or octet_length(p_action::text)>105000
     or verb is null or verb not in ('post','comment','reaction','vote')
     or (verb<>'post' and photo_size is not null) then
    raise exception 'Invalid Wall action' using errcode='22023';
  end if;
  if scope_key is not null and public.buklod_scope_social_can_access(scope_key) is not true then
    raise exception 'Community membership required' using errcode='42501';
  end if;
  if verb<>'post' and (post is null or public.can_view_community_post_v2(post) is not true
    or (scope_key is not null and public.buklod_scope_wall_has_post_v1(scope_key,post) is not true)
    or not exists(select 1 from public.community_posts p
      left join public.buklod_community_post_meta m on m.post_id=p.id
      where p.id=post and p.created_at>now()-interval '168 hours' and p.deleted_at is null and not p.is_hidden
        and (scope_key is not null or p.scope_id is null) and m.moderation_state is distinct from 'blocked')) then
    raise exception 'Wall post no longer available' using errcode='42501';
  end if;
  ack:=jsonb_build_object('owner',actor,'operation',p_operation,'kind',verb,'ack',true);
  if verb in ('post','comment') then
    if char_length(body)>(case when verb='post' then 24000 else 2000 end)
       or (body='' and photo_size is null) or body like '[[BUKLOD_COMMENT_MEDIA:%'
       or public.buklod_community_hard_block_v1(body)
       or (p_action ? 'mentions' and (jsonb_typeof(p_action->'mentions') is distinct from 'array'
           or jsonb_array_length(p_action->'mentions')>100)) then
      raise exception 'Check Wall content' using errcode='22023';
    end if;
    mentions:=array(select value::uuid from jsonb_array_elements_text(p_action->'mentions'));
    digest:=pg_catalog.sha256(pg_catalog.convert_to(jsonb_build_array(actor,p_operation,p_action)::text,'UTF8'));
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text||':'||p_operation::text,1384));
    if verb='post' then
      select p.id,p.wall_fingerprint into created,recorded from public.community_posts p
        where p.user_id=actor and p.wall_operation=p_operation;
    else
      select c.id,c.wall_fingerprint into created,recorded from public.comments c
        where c.user_id=actor and c.wall_operation=p_operation;
    end if;
    if created is not null then
      if recorded is distinct from digest then raise exception 'Wall operation conflict' using errcode='22023'; end if;
      return ack||jsonb_build_object('id',created,'duplicate',true);
    end if;
    if verb='post' then
      if audience is null or audience not in ('scope','public','local','group')
        or (scope_key is not null)<>(audience='scope') or (group_key is not null)<>(audience='group')
        or category is null or category not in ('reflection','discussion','testimony','encouragement')
        or (audience='local' and not exists(select 1 from public.profiles p
           where p.id=actor and p.church_id=(p_action->>'churchId')::uuid)) then
        raise exception 'Wall audience changed' using errcode='42501';
      end if;
      if photo_size is not null then
        if photo_size not between 1 and 102400 or
          (select count(*)=1 and bool_and(enabled is true) from public.feature_flags
            where feature_key='wall_photo_capacity_available' and scope='system') is not true then
          raise exception 'Wall photo capacity paused' using errcode='42501';
        end if;
        path:=case when scope_key is null then '' else 'scope/'||scope_key::text||'/' end||
          actor::text||'/post-'||p_operation::text||'.jpg';
        select o.metadata into meta from storage.objects o where o.bucket_id='community-media' and o.name=path;
        if not found then
          return jsonb_build_object('owner',actor,'operation',p_operation,'upload',path,'ack',false);
        end if;
        mime:='image/jpeg';
        if meta->>'mimetype' is distinct from mime or meta->>'size' is distinct from photo_size::text then
          raise exception 'Wall photo mismatch' using errcode='22023';
        end if;
      end if;
      if scope_key is null then
        created:=public.create_buklod_community_post_v3(audience,group_key,category,body,path,mime,photo_size,mentions,null,false);
      else
        created:=public.buklod_scope_social_create_post_v1(scope_key,body,category,path,mime,photo_size,null,false);
      end if;
      if path is not null and public.set_buklod_post_media_v7(created,jsonb_build_array(jsonb_build_object(
        'media_path',path,'media_mime_type',mime,'media_size_bytes',photo_size))) is distinct from 1 then
        raise exception 'Wall media attachment failed';
      end if;
      update public.community_posts set wall_operation=p_operation,wall_fingerprint=digest
        where id=created and user_id=actor and wall_operation is null;
    else
      if parent is not null and not exists(select 1 from public.comments c where c.id=parent and c.post_id=post
        and c.deleted_at is null and c.is_hidden=false) then
        raise exception 'Reply no longer available' using errcode='42501';
      end if;
      if scope_key is null then
        created:=public.add_buklod_post_comment_v4(post,body,parent);
      else
        created:=public.buklod_scope_social_add_comment_v1(scope_key,post,body,parent);
      end if;
      update public.comments set wall_operation=p_operation,wall_fingerprint=digest
        where id=created and post_id=post and user_id=actor and wall_operation is null;
    end if;
    if not found or created is null then raise exception 'Missing Wall receipt'; end if;
    if cardinality(mentions)>0 then
      perform public.notify_buklod_community_mentions_v1(case when verb='post' then created else post end,mentions,verb);
    end if;
    return ack||jsonb_build_object('id',created,'duplicate',false);
  end if;

  -- Canonical reaction APIs toggle. Replaying a toggle after a lost ACK would
  -- undo the original intent. Serialize this actor/target, compare and set,
  -- and refuse to overwrite a different choice made on another device.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    actor::text||':'||verb||':'||coalesce(target,post)::text,1384));
  if not (p_action ? 'before' and p_action ? 'desired') then
    raise exception 'Missing previous choice' using errcode='22023';
  end if;
  if verb='vote' then
    if scope_key is not null or target is not null or jsonb_typeof(p_action->'desired') is distinct from 'number' then
      raise exception 'Invalid poll' using errcode='22023';
    end if;
    choices:=public.get_buklod_community_poll_v1(post);
    option_id:=desired::smallint;
    if choices is null or choices->'options' is distinct from p_action->'options'
       or option_id not between 0 and jsonb_array_length(choices->'options')-1 then
      raise exception 'Poll choices changed' using errcode='22023';
    end if;
    prior:=choices->>'my_vote';
    if prior is distinct from desired then
      if prior is distinct from (p_action->>'before') then
        raise exception 'Choice changed elsewhere' using errcode='22023';
      end if;
      perform public.vote_buklod_community_poll_v1(post,option_id);
      choices:=public.get_buklod_community_poll_v1(post);
    end if;
    if (choices->>'my_vote') is distinct from desired then raise exception 'Vote not confirmed'; end if;
    return ack||jsonb_build_object('id',post,'poll',choices);
  end if;
  if target is null then
    select r.reaction into prior from public.reactions r where r.post_id=post and r.user_id=actor order by r.created_at desc limit 1;
  else
    if not exists(select 1 from public.comments c where c.id=target and c.post_id=post and not c.is_hidden and c.deleted_at is null) then
      raise exception 'Comment unavailable' using errcode='42501';
    end if;
    select r.reaction into prior from public.comment_reactions r where r.comment_id=target and r.user_id=actor limit 1;
  end if;
  if prior is distinct from desired then
    if prior is distinct from (p_action->>'before') then raise exception 'Reaction changed elsewhere' using errcode='22023'; end if;
    if target is not null then actual:=public.set_buklod_comment_reaction_v1(target,coalesce(desired,prior));
    elsif scope_key is not null then actual:=public.buklod_scope_social_set_reaction_v1(scope_key,post,coalesce(desired,prior));
    else actual:=public.set_buklod_post_reaction_v3(post,coalesce(desired,prior)); end if;
    if actual is distinct from desired then raise exception 'Reaction not confirmed'; end if;
  end if;
  return ack||jsonb_build_object('id',coalesce(target,post),'reaction',desired);
end $$;

create or replace function public.buklod_wall_apply_1384(p_owner uuid,p_operation uuid,p_action jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select private.buklod_wall_apply_1384(p_owner,p_operation,p_action)
$$;
revoke all on function private.buklod_wall_choices_1384(uuid,uuid[]), public.buklod_wall_choices_1384(uuid,uuid[]),
  private.buklod_wall_apply_1384(uuid,uuid,jsonb), public.buklod_wall_apply_1384(uuid,uuid,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function private.buklod_wall_choices_1384(uuid,uuid[]), public.buklod_wall_choices_1384(uuid,uuid[]),
  private.buklod_wall_apply_1384(uuid,uuid,jsonb), public.buklod_wall_apply_1384(uuid,uuid,jsonb) to authenticated;
commit;
