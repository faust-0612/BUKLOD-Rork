-- #1330. Restrict only client writes into the retired private library.
-- Existing SELECT and DELETE policies and service-role restoration stay intact.
-- Rollback: DROP POLICY lean_music_no_insert ON storage.objects;
--           DROP POLICY lean_music_no_update ON storage.objects;
do $$
begin
  perform set_config('lock_timeout','250ms',true);
  if not exists (select from pg_policy where polrelid='storage.objects'::regclass and polname='lean_music_no_insert') then
    create policy lean_music_no_insert on storage.objects as restrictive
      for insert to authenticated, anon with check (bucket_id <> 'buklod-music-library');
  end if;
  if not exists (select from pg_policy where polrelid='storage.objects'::regclass and polname='lean_music_no_update') then
    create policy lean_music_no_update on storage.objects as restrictive
      for update to authenticated, anon using (bucket_id <> 'buklod-music-library')
      with check (bucket_id <> 'buklod-music-library');
  end if;
end $$;
