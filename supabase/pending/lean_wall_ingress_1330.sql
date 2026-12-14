-- Apply alongside the post guard only after real Storage RC tests.
-- Restrictive policies intersect existing ownership and membership policies.
-- Storage may probe INSERT with no metadata before signing. Reject known
-- moving media paths even at that stage. Metadata checks apply when present.
-- Signed service-role transfers still need separate validation at issuance.
create or replace function public.buklod_wall_upload_allowed_1330(bucket text, object_name text, meta jsonb)
returns boolean language sql immutable set search_path='' as $$
  select case
    when bucket is distinct from 'community-media' then true
    -- Public owner, legacy group/member, and current scoped owner paths.
    -- The two-segment legacy group form uses actual UUID folders so that
    -- auxiliary subfolders (resources, wall-previews, etc.) stay unaffected.
    when object_name !~* '^((scope/[^/]+/)?[^/]+/|[0-9a-f-]{36}/[0-9a-f-]{36}/)(post-|moment-|marites-|igpat-|reel-)[^/]*
      and object_name !~* '^anonymous-media/[^/]+$' then true
    when object_name ~* '/(igpat-|reel-|post-video-|post-gif-)' then false
    when object_name !~ '[.]jpg$' then false
    when meta is null or meta = '{}'::jsonb then true
    when (meta->>'size') ~ '^[1-9][0-9]{0,5}$' then
      (meta->>'size')::integer <= 102400 and (meta->>'mimetype') is not distinct from 'image/jpeg'
    else false
  end
$$;
revoke all on function public.buklod_wall_upload_allowed_1330(text,text,jsonb) from public;
grant execute on function public.buklod_wall_upload_allowed_1330(text,text,jsonb) to authenticated;
create policy lean_wall_insert_1330 on storage.objects as restrictive for insert to authenticated
with check (public.buklod_wall_upload_allowed_1330(bucket_id,name,metadata));
create policy lean_wall_update_1330 on storage.objects as restrictive for update to authenticated
with check (public.buklod_wall_upload_allowed_1330(bucket_id,name,metadata));
-- Roll back in reverse order: drop both policies on storage.objects, then the function.

      and object_name !~* '^anonymous-media/[^/]+$' then true
    when object_name ~* '/(igpat-|reel-|post-video-|post-gif-)' then false
    when object_name !~ '[.]jpg$' then false
    when meta is null or meta = '{}'::jsonb then true
    when (meta->>'size') ~ '^[1-9][0-9]{0,5}$' then
      (meta->>'size')::integer <= 102400 and (meta->>'mimetype') is not distinct from 'image/jpeg'
    else false
  end
$$;
revoke all on function public.buklod_wall_upload_allowed_1330(text,text,jsonb) from public;
grant execute on function public.buklod_wall_upload_allowed_1330(text,text,jsonb) to authenticated;
create policy lean_wall_insert_1330 on storage.objects as restrictive for insert to authenticated
with check (public.buklod_wall_upload_allowed_1330(bucket_id,name,metadata));
create policy lean_wall_update_1330 on storage.objects as restrictive for update to authenticated
with check (public.buklod_wall_upload_allowed_1330(bucket_id,name,metadata));
-- Roll back in reverse order: drop both policies on storage.objects, then the function.
