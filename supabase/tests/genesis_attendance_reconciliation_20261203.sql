-- Run after both migrations against a disposable database or with read-only production catalog checks.
-- No writes to attendance records or points. Test fails if unauthorized report access is allowed.
begin;
set local statement_timeout='15s';
do $$
declare n integer;
begin
 select count(*) into n from pg_proc p join pg_namespace s on s.oid=p.pronamespace
 where s.nspname='public' and p.proname='get_buklod_attendance_scope_log'
 and position('private.buklod_reconciled_attendance_rows_v1' in pg_get_functiondef(p.oid))>0;
 if n<>3 then raise exception 'Expected all 3 analytics overloads to reconcile attendance'; end if;
 if has_function_privilege('authenticated','private.buklod_reconciled_attendance_rows_v1(uuid)','EXECUTE') or has_function_privilege('anon','private.buklod_reconciled_attendance_rows_v1(uuid)','EXECUTE') then
  raise exception 'Private attendance rows exposed';
 end if;
 if has_function_privilege('anon','public.get_buklod_attendance_event_report(uuid)','EXECUTE') or has_function_privilege('anon','public.buklod_cluster_attendance_snapshot_v1(uuid)','EXECUTE') then
  raise exception 'Anonymous attendance access exposed';
 end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000099',true);
do $$ begin
 begin
  perform public.get_buklod_attendance_event_report('00000000-0000-4000-8000-000000000098');
  raise exception 'Unrelated actor was allowed';
 exception when insufficient_privilege then null; end;
 begin
  perform public.buklod_cluster_attendance_snapshot_v1('00000000-0000-4000-8000-000000000098');
  raise exception 'Unrelated actor was allowed';
 exception when insufficient_privilege then null; end;
end $$;
rollback;
