-- No grants, writes or worker activation during the compatibility phase.
do $compat$
declare f text; count_off int; rpc regprocedure;
begin
 if (select md5(prosrc) from pg_proc where oid=to_regprocedure('private.buklod_wall_eligible_v8(uuid,uuid,uuid)')) is distinct from 'fce588e2f7dfe5b66c6fa00ea303068e'
 or (select md5(prosrc) from pg_proc where oid=to_regprocedure('public.get_buklod_public_community_feed_v8_session(uuid,uuid,boolean,integer,integer)')) is distinct from 'f29979ce9b7c28eef515424b480617d0'
 or (select md5(prosrc) from pg_proc where oid=to_regprocedure('public.get_buklod_public_community_feed_v8_page(uuid,text,integer,integer,timestamptz,uuid)')) is distinct from 'edd81fb24399a4e11defe11233f71b76'
 then raise exception 'Wall standby body drift'; end if;
 if exists(select from private.buklod_genesis_cutover_receipt_v1 where phase in ('prepared','enabled'))
 or (select count(*) from public.saliksik_rollout where id and not member_enabled)<>1
 or (select count(*) from public.buklod_point_rules where activity_type in
 ('saliksik_discover','saliksik_investigate','saliksik_master','saliksik_series') and not is_active)<>4
 or exists(select from pg_proc where pronamespace='public'::regnamespace and left(proname,9)='saliksik_'
 and (has_function_privilege('authenticated',oid,'execute') or has_function_privilege('anon',oid,'execute')
 or has_function_privilege('service_role',oid,'execute')))
 or has_table_privilege('authenticated','public.buklod_open_discipleship_resources','insert')
 then raise exception 'Genesis standby access drift'; end if;
 foreach f in array array[/*FLAGS*/] loop
  execute format('select count(*) from private.%I where singleton and not enabled',f) into count_off;
  if count_off<>1 then raise exception 'Active or missing flag %',f; end if;
 end loop;
 foreach f in array array[/*WALL*/] loop
  rpc:=to_regprocedure(f);
  if rpc is null or has_function_privilege('authenticated',rpc,'execute')
   or has_function_privilege('anon',rpc,'execute') or has_function_privilege('service_role',rpc,'execute')
  then raise exception 'Unexpected Wall access'; end if;
 end loop;
 if (select count(distinct j.jobname) from cron.job j join (values /*JOBS*/) p(n,s,c,w)
 on j.jobname=p.n and j.schedule=p.s and rtrim(j.command,'; ')=p.c where not j.active)<>6
 then raise exception 'Standby schedule drift'; end if;
end $compat$;
