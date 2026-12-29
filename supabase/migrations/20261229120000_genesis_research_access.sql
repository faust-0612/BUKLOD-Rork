do $check$
declare fn regprocedure;
begin
 foreach fn in array array['public.saliksik_catalog_v1(uuid)'::regprocedure,
 'public.saliksik_my_research_r4(uuid)'::regprocedure,
 'public.buklod_academy_submit_research_v1(text,text,text,text,text,text)'::regprocedure,
 'public.saliksik_admin_list_v1()'::regprocedure,
 'public.saliksik_admin_preview_v1(uuid)'::regprocedure,
 'public.saliksik_admin_find_hash_v1(text)'::regprocedure,
 'public.saliksik_admin_original_rights_v1()'::regprocedure,
 'public.saliksik_admin_master_queue_v1()'::regprocedure] loop
  if has_function_privilege('anon',fn,'execute') or not exists(
    select 1 from pg_proc where oid=fn and prosecdef and case
    when proname like 'saliksik_admin%' then prosrc like '%NOT public.is_system_admin()%'
    when proname like 'saliksik_%' then prosrc like '%buklod_user_is_active_scope_member%' and prosrc like '%member_enabled%'
    else prosrc like '%auth.uid()%' and prosrc like '%buklod_university_config%' end
  ) then raise exception 'Missing access guard for %',fn; end if;
 end loop;
end $check$;
grant execute on function public.saliksik_catalog_v1(uuid),
  public.saliksik_my_research_r4(uuid),
  public.buklod_academy_submit_research_v1(text,text,text,text,text,text),
  public.saliksik_admin_list_v1(),
  public.saliksik_admin_preview_v1(uuid),
  public.saliksik_admin_find_hash_v1(text),
  public.saliksik_admin_original_rights_v1(),
  public.saliksik_admin_master_queue_v1() to authenticated;
