-- DEV candidate. Install only after validating the Storage upload path and RPCs in RC.
-- Defer until v5/v7 have replaced the child rows and synchronized legacy columns.
create or replace function public.buklod_lean_wall_guard_1330()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  target uuid;
  actor uuid := auth.uid();
  p public.community_posts%rowtype;
  meta jsonb;
begin
  if tg_table_name = 'community_posts' then
    if tg_op = 'UPDATE' then
      if (new.media_path,new.media_mime_type,new.media_size_bytes,new.is_reel)
         is not distinct from (old.media_path,old.media_mime_type,old.media_size_bytes,old.is_reel)
      then return null; end if;
    end if;
    target := new.id;
  else
    target := new.post_id;
  end if;
  select * into p from public.community_posts where id=target for update;
  if not found then return null; end if;
  if p.is_reel or exists (
    select 1 from public.community_post_media m where m.post_id=target and (
      m.media_position is distinct from 0 or m.media_path is null
      or m.media_path is distinct from p.media_path
      or m.media_mime_type is distinct from p.media_mime_type
      or m.media_size_bytes is distinct from p.media_size_bytes
      or m.storage_provider is distinct from 'SUPABASE' or m.external_object_key is not null
    )
  ) then raise exception 'Only one static Wall photo is allowed' using errcode='23514'; end if;
  if p.media_path is null then
    if p.media_mime_type is not null or coalesce(p.media_size_bytes,0) <> 0 then
      raise exception 'Incomplete Wall media' using errcode='23514';
    end if;
    return null; -- Text and removal still use existing RPC authorization and RLS.
  end if;
  if actor is null or not (
    (p.user_id is not distinct from actor and (
      p.media_path like actor::text || '/post-%.jpg' or
      p.media_path like actor::text || '/moment-%.jpg' or
      (p.scope_id is not null and p.media_path like 'scope/' || p.scope_id::text || '/' || actor::text || '/post-%.jpg')
    )) or (p.user_id is null and p.media_path like 'anonymous-media/%.jpg' and exists (
      select 1 from public.buklod_community_root_owners o where o.post_id=target and o.owner_id=actor
    ))
  ) then raise exception 'Invalid Wall media owner' using errcode='42501'; end if;
  if p.media_mime_type is distinct from 'image/jpeg' or coalesce(p.media_size_bytes,0) not between 1 and 102400
     or p.media_path !~ '^[a-zA-Z0-9/-]+[.]jpg$' then
    raise exception 'Wall photos must be JPEG up to 100 KiB' using errcode='23514';
  end if;
  select metadata into meta from storage.objects where bucket_id='community-media' and name=p.media_path;
  if meta->>'mimetype' is distinct from 'image/jpeg' or meta->>'size' is distinct from p.media_size_bytes::text then
    raise exception 'Missing or mismatched Wall object' using errcode='23514';
  end if;
  return null;
end $$;
revoke all on function public.buklod_lean_wall_guard_1330() from public;
create constraint trigger lean_wall_post_1330 after insert or update of media_path,media_mime_type,media_size_bytes,is_reel
on public.community_posts deferrable initially deferred for each row execute function public.buklod_lean_wall_guard_1330();
create constraint trigger lean_wall_item_1330 after insert or update on public.community_post_media
deferrable initially deferred for each row execute function public.buklod_lean_wall_guard_1330();
