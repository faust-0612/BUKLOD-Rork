-- Run in disposable PostgreSQL only.
begin;
create role authenticated;
create role anon;
create schema storage;
create table storage.objects(bucket_id text,name text);
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated,anon;
grant select,insert,update on storage.objects to authenticated,anon;
create policy fixture_admin on storage.objects for all to authenticated using (true) with check (true);
insert into storage.objects values ('buklod-music-library','existing');
\ir ../migrations/20261214173500_retire_hosted_music_uploads.sql
\ir ../migrations/20261214173500_retire_hosted_music_uploads.sql
set local role authenticated;
do $$
begin
  begin
    insert into storage.objects values ('buklod-music-library','new');
    raise exception 'legacy upload accepted';
  exception when insufficient_privilege then null; end;
  update storage.objects set name='overwrite' where name='existing';
  if found then raise exception 'library changed'; end if;
  if not exists(select from storage.objects where name='existing') then raise exception 'archive read lost'; end if;
  insert into storage.objects values ('paid-ad-media','ad'),('profile-status-media','profile'),('community-media','photo');
  update storage.objects set name='updated' where name='ad';
  if not found then raise exception 'unrelated write blocked'; end if;
  begin
    update storage.objects set bucket_id='buklod-music-library' where name='profile';
    raise exception 'move into library accepted';
  exception when insufficient_privilege then null; end;
end $$;
set local role anon;
do $$ begin
  if exists(select from storage.objects) then raise exception 'read permissions expanded'; end if;
end $$;
rollback;
