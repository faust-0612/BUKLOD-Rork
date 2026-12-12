-- Isolated database assertion. No invocations, draft rows or state changes.
begin;
do $$
declare path text; actor text;
begin
 foreach path in array array['public.buklod_abaka_auto_claim_v1()','public.buklod_abaka_auto_save_v1(date,uuid,jsonb)','public.buklod_abaka_auto_fail_v1(date,uuid,text)'] loop
  foreach actor in array array['anon','authenticated'] loop
   if has_function_privilege(actor,path,'execute') then
    raise exception 'ABAKA private worker operation exposed to %',actor;
   end if;
  end loop;
  if not has_function_privilege('service_role',path,'execute') then
   raise exception 'ABAKA worker role cannot execute its private operation';
  end if;
 end loop;
 foreach actor in array array['anon','authenticated','service_role'] loop
  if has_table_privilege(actor,'private.buklod_abaka_auto_runs','select,insert,update,delete')
   or has_table_privilege(actor,'private.buklod_abaka_auto_cutover_v1','select,insert,update,delete') then
    raise exception 'ABAKA worker tables directly exposed to %',actor;
  end if;
 end loop;
end $$;
rollback;
