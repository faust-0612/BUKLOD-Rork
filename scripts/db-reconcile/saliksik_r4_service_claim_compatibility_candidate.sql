-- Incremental correction: keep SALIKSIK rollout and reward controls unchanged.
begin;
set local lock_timeout='2s';
set local statement_timeout='15s';
do $pre$
begin
 if not exists(select 1 from public.saliksik_rollout where id and not member_enabled) then raise exception 'SALIKSIK not in standby';end if;
 if strpos(pg_get_functiondef('public.saliksik_internal_service_r4()'::regprocedure),'current_setting(''request.jwt.claim.role'',true)')=0 then raise exception 'Unexpected service guard baseline';end if;
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and left(p.proname,9)='saliksik_' and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute') or has_function_privilege('service_role',p.oid,'execute'))) then raise exception 'Unexpected SALIKSIK standby ACL';end if;
end $pre$;
create or replace function public.saliksik_internal_service_r4()
returns boolean language sql stable security invoker set search_path='' as $fn$
 select coalesce(auth.role(),'')='service_role';
$fn$;
revoke all on function public.saliksik_internal_service_r4() from public,anon,authenticated,service_role;
do $verify$
begin
 perform set_config('request.jwt.claim.role','',true);
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 if not public.saliksik_internal_service_r4() then raise exception 'JSON service JWT rejected';end if;
 perform set_config('request.jwt.claims','{"role":"authenticated"}',true);
 if public.saliksik_internal_service_r4() then raise exception 'Member claim accepted';end if;
 perform set_config('request.jwt.claims','{"role":"anon"}',true);
 if public.saliksik_internal_service_r4() then raise exception 'Anonymous claim accepted';end if;
 perform set_config('request.jwt.claim.role','service_role',true);
 perform set_config('request.jwt.claims','{}',true);
 if not public.saliksik_internal_service_r4() then raise exception 'Legacy service JWT rejected';end if;
 perform set_config('request.jwt.claim.role','',true);
 if public.saliksik_internal_service_r4() then raise exception 'Missing claim accepted';end if;
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and left(p.proname,9)='saliksik_' and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute') or has_function_privilege('service_role',p.oid,'execute'))) then raise exception 'Standby ACL changed';end if;
end $verify$;
commit;
