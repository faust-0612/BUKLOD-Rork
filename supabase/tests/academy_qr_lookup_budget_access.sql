-- Run against an isolated database after applying the QR budget migration.
do $$
declare
  fn regprocedure := 'public.buklod_academy_qr_status_lookup_v1(uuid)'::regprocedure;
  budget regclass := 'private.buklod_academy_qr_budget_v1'::regclass;
begin
  if has_function_privilege('anon', fn, 'EXECUTE')
     or has_function_privilege('authenticated', fn, 'EXECUTE')
     or not has_function_privilege('service_role', fn, 'EXECUTE')
     or has_table_privilege('service_role', budget, 'SELECT, INSERT, UPDATE, DELETE')
     or has_table_privilege('authenticated', budget, 'SELECT, INSERT, UPDATE, DELETE')
     or has_table_privilege('anon', budget, 'SELECT, INSERT, UPDATE, DELETE') then
    raise exception 'Unexpected privilege on Academy QR budget';
  end if;
  if not exists (select 1 from pg_class where oid=budget and relrowsecurity)
     or not exists (
       select 1 from pg_proc where oid=fn and prosecdef
         and 'search_path=pg_catalog'=any(proconfig)
     ) then
    raise exception 'Academy QR lookup security configuration differs from contract';
  end if;
end
$$;
