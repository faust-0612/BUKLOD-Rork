-- P0 permission-only lockdown; keep all function bodies and legitimate server execution unchanged.
revoke execute on function public.credit_community_social_points_v2(uuid,text,text,uuid) from public,anon,authenticated;
revoke execute on function public.reconcile_ministry_service_points_v2(uuid) from public,anon,authenticated;
revoke execute on function public.reconcile_weekly_consistency_v2(uuid,date) from public,anon,authenticated;
revoke execute on function public.reconcile_stage_completion_points(uuid) from public,anon;
do $verify$
declare r record; n integer:=0;
begin
 for r in select p.oid,p.proname,md5(p.prosrc) body_hash from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname in ('credit_community_social_points_v2','reconcile_ministry_service_points_v2','reconcile_weekly_consistency_v2','reconcile_stage_completion_points') loop
  n:=n+1;
  if has_function_privilege('anon',r.oid,'execute') or not has_function_privilege('service_role',r.oid,'execute') or not has_function_privilege('postgres',r.oid,'execute') or has_function_privilege('authenticated',r.oid,'execute') is distinct from (r.proname='reconcile_stage_completion_points') then raise exception 'Unexpected point permission for %',r.proname; end if;
 end loop;
 if n<>4 then raise exception 'Expected exactly four targeted RPC signatures'; end if;
end $verify$;
