-- Isolated empty PostgreSQL fixture only. Run in a disposable DB with psql.
begin;
create schema auth;
create schema storage;
create function auth.uid() returns uuid language sql as $$ select 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid $$;
create table storage.objects(bucket_id text,name text,metadata jsonb);
create table public.buklod_community_root_owners(post_id uuid,owner_id uuid);
create table public.community_posts(id uuid primary key,user_id uuid,scope_id uuid,media_path text,media_mime_type text,media_size_bytes bigint,is_reel boolean default false,body text);
create table public.community_post_media(post_id uuid,media_position smallint,media_path text,media_mime_type text,media_size_bytes bigint,storage_provider text,external_object_key text,primary key(post_id,media_position));
insert into public.community_posts(id,user_id,media_path,media_mime_type,media_size_bytes)
values (gen_random_uuid(),auth.uid(),'historic.mp4','video/mp4',999999);
\ir ../pending/lean_wall_1330.sql
update public.community_posts set body='caption' where media_path='historic.mp4';
set constraints all immediate;
do $$
declare
  pid uuid := gen_random_uuid();
  path text := auth.uid()::text || '/post-1.jpg';
begin
  insert into public.community_posts(id,user_id,body) values(pid,auth.uid(),'text');
  insert into storage.objects values('community-media',path,'{"mimetype":"image/jpeg","size":102400}');
  begin
    update public.community_posts set media_path=path,media_mime_type='image/jpeg',media_size_bytes=100 where id=pid;
    raise exception 'forged size accepted';
  exception when check_violation then null; end;
  begin
    update public.community_posts set is_reel=true where id=pid;
    raise exception 'reel accepted';
  exception when check_violation then null; end;
  begin
    update public.community_posts set media_path=path,media_mime_type='video/mp4',media_size_bytes=100 where id=pid;
    raise exception 'video accepted';
  exception when check_violation then null; end;
  begin
    update public.community_posts set media_path=path,media_mime_type='image/jpeg',media_size_bytes=102401 where id=pid;
    raise exception 'oversize accepted';
  exception when check_violation then null; end;
  begin
    update public.community_posts set media_path='other/post-1.jpg',media_mime_type='image/jpeg',media_size_bytes=102400 where id=pid;
    raise exception 'foreign path accepted';
  exception when insufficient_privilege then null; end;
  set constraints all deferred;
  insert into public.community_post_media values(pid,0,path,'image/jpeg',102400,'SUPABASE',null);
  update public.community_posts set media_path=path,media_mime_type='image/jpeg',media_size_bytes=102400 where id=pid;
  set constraints all immediate;
  begin
    insert into public.community_post_media values(pid,1,path,'image/jpeg',102400,'SUPABASE',null);
    raise exception 'second photo accepted';
  exception when check_violation then null; end;
  delete from public.community_post_media where post_id=pid;
  update public.community_posts set media_path=null,media_mime_type=null,media_size_bytes=null where id=pid;
end $$;
rollback;
