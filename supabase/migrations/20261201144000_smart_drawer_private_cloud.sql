-- Personal Drawer, independent of Bahay.
begin;
create table public.buklod_smart_drawer_items (
 user_id uuid not null references auth.users(id) on delete cascade,
 id text not null check (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
 revision bigint not null default 1 check (revision > 0),
 updated_at timestamptz not null default now(),
 item jsonb,
 primary key (user_id,id),
 check (item is null or (jsonb_typeof(item)='object' and
 item->>'userId' is not null and item->>'userId'=user_id::text and
 item->>'id' is not null and item->>'id'=id and
 coalesce(item->>'status','') in ('ACTIVE','DONE','ARCHIVED','RECENTLY_REMOVED') and
 pg_column_size(item)<=1048576))
);
-- Preserve immutable identity and tombstones at the database boundary, not only in UI.
create function public.buklod_smart_drawer_enforce_revision_v1() returns trigger
language plpgsql security invoker set search_path = '' as $
begin
 if TG_OP='INSERT' then
  if NEW.revision<>1 or NEW.item is null then
   raise exception 'Drawer insert must create a live revision 1' using errcode='23514';
  end if;
 else
  if NEW.user_id is distinct from OLD.user_id or NEW.id is distinct from OLD.id then
   raise exception 'Drawer identity is immutable' using errcode='23514';
  end if;
  if OLD.item is null then
   raise exception 'Drawer tombstone cannot be restored' using errcode='23514';
  end if;
  if NEW.revision<>OLD.revision+1 then
   raise exception 'Drawer revision conflict' using errcode='40001';
  end if;
  if NEW.item is null and OLD.item->>'status'<>'RECENTLY_REMOVED' then
   raise exception 'Move Drawer item to Recently Removed first' using errcode='23514';
  end if;
 end if;
 NEW.updated_at=clock_timestamp();
 return NEW;
end;
$;
revoke all on function public.buklod_smart_drawer_enforce_revision_v1() from public,anon,authenticated;
create trigger smart_drawer_enforce_revision before insert or update
on public.buklod_smart_drawer_items for each row execute function public.buklod_smart_drawer_enforce_revision_v1();
alter table public.buklod_smart_drawer_items enable row level security;
revoke all on public.buklod_smart_drawer_items from public,anon,authenticated;
grant select,insert,update on public.buklod_smart_drawer_items to authenticated;
create policy smart_drawer_own_read on public.buklod_smart_drawer_items for select to authenticated using ((select auth.uid())=user_id);
create policy smart_drawer_own_insert on public.buklod_smart_drawer_items for insert to authenticated with check ((select auth.uid())=user_id);
create policy smart_drawer_own_update on public.buklod_smart_drawer_items for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('buklod-personal-drawer','buklod-personal-drawer',false,15728640,
array['application/pdf','image/jpeg','image/png','image/webp','image/gif','image/heic','image/heif','image/bmp','image/avif','image/jpg','application/octet-stream']);
create policy smart_drawer_asset_read on storage.objects for select to authenticated using (bucket_id='buklod-personal-drawer' and (storage.foldername(name))[1]=(select auth.uid())::text and name ~ '^[a-zA-Z0-9_-]{1,128}/[a-zA-Z0-9_-]{1,128}/[a-zA-Z0-9_-]{1,128});
create policy smart_drawer_asset_insert on storage.objects for insert to authenticated with check (bucket_id='buklod-personal-drawer' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy smart_drawer_asset_delete on storage.objects for delete to authenticated using (bucket_id='buklod-personal-drawer' and (storage.foldername(name))[1]=(select auth.uid())::text);
commit;
);
create policy smart_drawer_asset_insert on storage.objects for insert to authenticated with check (bucket_id='buklod-personal-drawer' and (storage.foldername(name))[1]=(select auth.uid())::text and name ~ '^[a-zA-Z0-9_-]{1,128}/[a-zA-Z0-9_-]{1,128}/[a-zA-Z0-9_-]{1,128});
create policy smart_drawer_asset_delete on storage.objects for delete to authenticated using (bucket_id='buklod-personal-drawer' and (storage.foldername(name))[1]=(select auth.uid())::text);
commit;
);
create policy smart_drawer_asset_delete on storage.objects for delete to authenticated using (bucket_id='buklod-personal-drawer' and (storage.foldername(name))[1]=(select auth.uid())::text and name ~ '^[a-zA-Z0-9_-]{1,128}/[a-zA-Z0-9_-]{1,128}/[a-zA-Z0-9_-]{1,128});
commit;
);
commit;
