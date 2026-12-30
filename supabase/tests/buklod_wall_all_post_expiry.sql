begin;
do $checks$ declare before_count bigint; before_points bigint; after_count bigint; after_points bigint; begin
 select count(*),coalesce(sum(points),0) into before_count,before_points from public.buklod_points_ledger;
 perform private.buklod_wall_expire_visible_v1(250);
 select count(*),coalesce(sum(points),0) into after_count,after_points from public.buklod_points_ledger;
 if before_count<>after_count or before_points<>after_points then raise exception 'BP changed'; end if;
 if exists(select 1 from public.community_posts where created_at<=now()-interval '168 hours' and deleted_at is null and is_hidden is not true) then raise exception 'Expired Wall remains visible'; end if;
 if has_function_privilege('authenticated','private.buklod_wall_expire_visible_v1(integer)','execute') or has_function_privilege('anon','private.buklod_wall_expire_visible_v1(integer)','execute') then raise exception 'Expiry executor exposed'; end if;
end $checks$;
rollback;
