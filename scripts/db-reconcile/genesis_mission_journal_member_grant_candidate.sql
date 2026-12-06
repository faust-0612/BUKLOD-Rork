-- Defense in depth. The existing SECURITY DEFINER implementation already
-- "Authentication required" guards null auth.uid(); preserve member behavior.
-- Review and rehearse before production application. No rows are modified.
do $$
declare
  goal regprocedure := to_regprocedure('public.submit_formation_mission_journal_v1(jsonb)');
  d text;
begin
  if goal is null then raise exception 'Mission Journal submit RPC is missing';end if;
  d:=pg_get_functiondef(goal);
  if strpos(d,'auth.uid()')=0 or strpos(d,'Authentication required')=0
    or not has_function_privilege('authenticated',goal,'execute')
  then raise exception 'Mission Journal contract drift'; end if;
end;
$$;
revoke execute on function public.submit_formation_mission_journal_v1(jsonb) from public,anon;
grant execute on function public.submit_formation_mission_journal_v1(jsonb) to authenticated,service_role;
do $$
begin
  if has_function_privilege('anon','public.submit_formation_mission_journal_v1(jsonb)','execute')
    or not has_function_privilege('authenticated','public.submit_formation_mission_journal_v1(jsonb)','execute')
  then raise exception 'Mission Journal role guard did not hold';end if;
end;
$$;
