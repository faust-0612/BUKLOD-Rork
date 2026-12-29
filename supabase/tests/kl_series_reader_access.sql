-- Read-only checks for both the reader-only and full series schema.
begin read only;
do $$
begin
  if not (select relrowsecurity from pg_class where oid='public.kl_series_v1'::regclass)
     or has_table_privilege('anon','public.kl_series_v1','select')
     or has_table_privilege('authenticated','public.kl_series_v1','insert,update,delete')
     or not has_function_privilege('authenticated','public.kl_series_list_v1(boolean)','execute')
  then raise exception 'Unexpected series reader privileges'; end if;
end $$;
set local role anon;
do $$
declare shelf jsonb := public.kl_series_list_v1(false);
begin
  if not shelf @> '[{"season_number":1,"published":true}]'::jsonb
     or exists(select from jsonb_array_elements(shelf) item where item->>'published' is distinct from 'true')
  then raise exception 'Unexpected public shelf'; end if;
  begin
    perform public.kl_series_list_v1(true);
    raise exception 'Anonymous admin request succeeded';
  exception when raise_exception then
    if sqlerrm <> 'Admin only' then raise; end if;
  end;
end $$;
rollback;
