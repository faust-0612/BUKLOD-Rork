-- Read the exact stored academic snapshot; never use this as proof of retirement.
create function public.buklod_classroom_read_academic_snapshot_v1(p_snapshot_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select jsonb_build_object('snapshot_id',s.id,'created_at',s.created_at,'records',s.academic_records)
 into result from public.buklod_classroom_retirement_snapshots s
 join public.buklod_education_classrooms c on c.id=s.classroom_id
 where s.id=p_snapshot_id and s.created_by=auth.uid() and c.faculty_user_id=auth.uid();
 if not found then raise exception 'Snapshot not found or unauthorized' using errcode='42501'; end if;
 return result;
end; $$;
revoke all on function public.buklod_classroom_read_academic_snapshot_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_classroom_read_academic_snapshot_v1(uuid) to authenticated;
