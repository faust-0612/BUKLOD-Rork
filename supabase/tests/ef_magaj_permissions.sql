-- Disposable database only. Fixture accounts ending in 1 and 2 are active member and admin.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $$
declare p jsonb; rev int;
begin
 select presentation,revision into strict p,rev from public.buklod_ef_magaj_presentation_v1;
 begin
  perform public.save_buklod_ef_magaj_presentation_v1(rev,p);
  raise exception 'Member wrote settings';
 exception when insufficient_privilege then null;
 end;
 begin
  update public.buklod_ef_magaj_presentation_v1 set revision=revision+1;
  raise exception 'Direct write allowed';
 exception when insufficient_privilege then null;
 end;
end $$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
do $$
declare p jsonb; rev int;
begin
 select presentation,revision into strict p,rev from public.buklod_ef_magaj_presentation_v1;
 p:=p || '{"title":"Integration check"}'::jsonb;
 perform public.save_buklod_ef_magaj_presentation_v1(rev,p);
 if not exists(select from public.buklod_ef_magaj_presentation_v1 where revision=rev+1 and presentation=p) then raise exception 'Admin save failed'; end if;
 begin
  perform public.save_buklod_ef_magaj_presentation_v1(rev,p);
  raise exception 'Stale write allowed';
 exception when serialization_failure then null;
 end;
end $$;
rollback;
