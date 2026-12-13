-- Catalog-only guard. Run after applying the reviewed Academy QR budget migration.
do $$
declare
  fn regprocedure := 'public.buklod_academy_qr_status_lookup_v1(uuid)'::regprocedure;
  tab regclass := 'private.buklod_academy_qr_budget_v1'::regclass;
begin
  if not has_function_privilege('service_role', fn, 'execute')
     or has_function_privilege('anon', fn, 'execute')
     or has_function_privilege('authenticated', fn, 'execute')
     or has_table_privilege('service_role', tab, 'select,insert,update,delete')
     or has_table_privilege('anon', tab, 'select,insert,update,delete')
     or has_table_privilege('authenticated', tab, 'select,insert,update,delete')
  then raise exception 'Academy QR ingress database roles are not isolated'; end if;
end
$$;
