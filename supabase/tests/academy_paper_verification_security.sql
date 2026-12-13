-- Apply in disposable Academy database only; no production documents are used.
begin;
do $$
begin
 if not exists (select from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='public' and c.relname='buklod_university_awards' and c.relrowsecurity) then
  raise exception 'Academy awards must use row-level security';
 end if;
 if has_table_privilege('anon', 'public.buklod_university_awards', 'SELECT')
    or exists (select from pg_attribute
      where attrelid='public.buklod_university_awards'::regclass and attnum>0
        and not attisdropped and has_column_privilege('anon',attrelid,attnum,'SELECT')) then
  raise exception 'Public QR must not grant direct access to award records';
 end if;
 if not exists (select from pg_policies
   where schemaname='public' and tablename='buklod_university_awards'
     and policyname='buklod_university_awards_read' and roles=array['authenticated']::name[]
     and cmd='SELECT' and position('user_id' in qual)>0 and position('auth.uid()' in qual)>0) then
  raise exception 'Missing owner-only read policy on Academy awards';
 end if;
 if (select count(*) from storage.buckets
     where id in ('buklod-university-issuer','buklod-university-papers') and public=false)<>2 then
  raise exception 'QR verification must not make either Academy bucket public';
 end if;
end $$;
rollback;
