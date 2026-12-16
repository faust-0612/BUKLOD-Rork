-- Disposable PostgreSQL only. Demonstrate intersection with prior RLS.
begin;
create role authenticated;
create schema storage;
create table storage.objects(bucket_id text,name text,metadata jsonb);
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated;
grant select,insert,update on storage.objects to authenticated;
create policy existing_access on storage.objects for all to authenticated
using (name not like 'foreign/%') with check (name not like 'foreign/%');
insert into storage.objects values ('community-media','a/post-video-old.mp4','{}');
\ir ../pending/lean_wall_ingress_1330.sql
set local role authenticated;
do $$
declare
  n text;
  m jsonb;
  photo jsonb := '{"size":102400,"mimetype":"image/jpeg"}';
  video jsonb := '{"size":910000,"mimetype":"video/mp4"}';
begin
  if not exists(select from storage.objects where name='a/post-video-old.mp4') then
    raise exception 'Historical read denied';
  end if;
  insert into storage.objects values
    ('community-media','a/post-ok.jpg',photo),
    ('community-media','scope/c/a/post-ok.jpg',photo),
    ('community-media','a/moment-1.jpg',null),
    ('community-media','11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/post-ok.jpg',photo),
    ('community-media','a/marites-ok.jpg',photo),
    ('community-media','a/resources/post-document.pdf','{}'),
    ('community-media','a/wall-previews/post-preview.jpg',photo||'{"size":102401}'),
    ('community-media','a/profile-photo-1.jpg',photo||'{"size":102401}'),
    ('community-media','a/comment-1.mp4',video),
    ('paid-ad-media','a/post-video-ad.mp4',video),
    ('connect-files','a/post-clip.mp4',video),
    ('buklod-grade-scans','a/post-scan.pdf','{}'),
    ('buklod-music-library','a/post-hymn.mp3','{}');
  foreach n in array array['a/post-video-1.mp4','a/post-gif-1.gif','a/igpat-1.webm',
    'scope/c/a/reel-1.mp4','scope/c/a/post-video-1.jpg','foreign/post-1.jpg',
    '11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/post-video-1.mp4','11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/reel-1.webm','a/marites-1.mp4'] loop
    begin
      insert into storage.objects values ('community-media',n,null);
      raise exception 'Unexpected preflight allow %',n;
    exception when insufficient_privilege then null; end;
  end loop;
  foreach m in array array[video,photo||'{"size":102401}',photo||'{"size":0}',photo||'{"size":"bad"}',
    photo||'{"mimetype":"image/gif"}','{"size":12}'::jsonb] loop
    begin
      insert into storage.objects values ('community-media','a/post-new.jpg',m);
      raise exception 'Invalid upload accepted';
    exception when insufficient_privilege then null; end;
    begin
      insert into storage.objects values ('community-media','11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/post-new.jpg',m);
      raise exception 'Invalid legacy group upload accepted';
    exception when insufficient_privilege then null; end;
    begin
      insert into storage.objects values ('community-media','a/marites-new.jpg',m);
      raise exception 'Invalid Marites upload accepted';
    exception when insufficient_privilege then null; end;
    begin
      update storage.objects set metadata=m where name='a/post-ok.jpg';
      raise exception 'Invalid replacement accepted';
    exception when insufficient_privilege then null; end;
  end loop;
end $$;
rollback;
