-- DEV candidate only; do not apply to the shared production database during Genesis preview.
-- Revoke direct arbitrary-recipient notification dispatch while preserving server callers.
-- Before promotion: audit external workers, all client versions and actual trigger delivery.
begin;
revoke execute on function public.queue_notification(uuid,text,text,text,jsonb) from public,anon,authenticated;
revoke execute on function public.buklod_queue_notification_once_v1(uuid,text,text,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.queue_notification(uuid,text,text,text,jsonb) to service_role;
grant execute on function public.buklod_queue_notification_once_v1(uuid,text,text,text,jsonb,text) to service_role;
do $verify$
declare target oid; caller record;
begin
 for target in select unnest(array[
 'public.queue_notification(uuid,text,text,text,jsonb)'::regprocedure::oid,
 'public.buklod_queue_notification_once_v1(uuid,text,text,text,jsonb,text)'::regprocedure::oid
 ]) loop
  if has_function_privilege('anon',target,'EXECUTE') or has_function_privilege('authenticated',target,'EXECUTE') or not has_function_privilege('service_role',target,'EXECUTE') then
   raise exception 'Notification queue ACL invariant failed for %',target::regprocedure;
  end if;
  for caller in select p.oid,p.proowner,p.prosecdef from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname in ('public','private') and p.oid<>target and p.prosrc ~ ('\\m'||(select proname from pg_proc where oid=target)||'\\s*\\(')
  loop
   if not caller.prosecdef or not has_function_privilege(caller.proowner,target,'EXECUTE') then
    raise exception 'Notification caller requires compatibility review: %',caller.oid::regprocedure;
   end if;
  end loop;
 end loop;
end $verify$;
commit;
