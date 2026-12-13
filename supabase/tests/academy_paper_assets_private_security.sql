-- Run in the isolated Academy schema with fixture buckets and no real documents.
begin;
do $$
begin
 if (select count(*) from storage.buckets where id in ('buklod-university-issuer','buklod-university-papers') and public is false)<>2 then
  raise exception 'Academy issuer and paper buckets must both remain private';
 end if;
 if not exists(
   select from pg_policies where schemaname='storage' and tablename='objects'
   and policyname='buklod_academy_signature_admin_read' and cmd='SELECT'
   and roles=array['authenticated']::name[]
   and position('academy/signatory.png' in qual)>0
   and position('is_system_admin()' in qual)>0
 ) then raise exception 'Missing private Academy signature policy';end if;
end $$;
rollback;
