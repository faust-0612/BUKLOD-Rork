begin;
set local statement_timeout='15s';
do $$
declare sig text;
begin
 foreach sig in array array[
 'public.buklod_classroom_link_cluster_v1(uuid,uuid)',
 'public.buklod_classroom_sync_cluster_event_v1(uuid,uuid,uuid,numeric,numeric,numeric,numeric)',
 'public.buklod_classroom_sync_released_quiz_v1(uuid,uuid,uuid,uuid)',
 'public.buklod_classroom_prepare_academic_snapshot_v1(uuid)',
 'public.buklod_classroom_read_academic_snapshot_v1(uuid)'] loop
 if has_function_privilege('anon',sig,'EXECUTE') or not has_function_privilege('authenticated',sig,'EXECUTE') then
 raise exception 'Incorrect RPC privilege: %',sig; end if;
 end loop;
 if has_table_privilege('authenticated','public.buklod_classroom_retirement_snapshots','SELECT') or
 has_table_privilege('authenticated','public.buklod_classroom_retirement_snapshots','UPDATE') or
 has_table_privilege('authenticated','public.buklod_classroom_cluster_links','INSERT') then
 raise exception 'Direct academic snapshot/link access exposed'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000099',true);
do $$
declare missing uuid:='00000000-0000-4000-8000-000000000098';
begin
 begin
 perform public.buklod_classroom_read_academic_snapshot_v1(missing);
 raise exception 'Unexpected success';
 exception when insufficient_privilege then null; end;
 begin
 perform public.buklod_classroom_prepare_academic_snapshot_v1(missing);
 raise exception 'Unexpected success';
 exception when raise_exception then
 if sqlerrm <> 'Active classroom ownership required' then raise; end if;
 end;
 begin
 perform public.buklod_classroom_link_cluster_v1(missing,missing);
 raise exception 'Unexpected success';
 exception when raise_exception then
 if sqlerrm <> 'Active classroom ownership required' then raise; end if;
 end;
end $$;
rollback;
