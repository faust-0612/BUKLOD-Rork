-- Run against an isolated database with the Genesis snapshot candidate installed.
begin;
do $test$
declare
  payload jsonb := '{"localCoverage":{"state":"partial"},"items":[{"mode":"headline","localities":[{"municipality":"San Jose","province":"Antique"},{"municipality":"BUTUAN CITY","province":""}]},{"sourceId":"deped","mode":"headline","localities":[{"municipality":"San Jose","province":"Occidental Mindoro"}]}]}'::jsonb;
begin
  if not exists (select from pg_class where oid='public.buklod_government_feed_snapshot'::regclass and relrowsecurity) then
    raise exception 'Government snapshot must have row level security';
  end if;
  for role_name in 1..2 loop
    if has_table_privilege(case role_name when 1 then 'anon' else 'authenticated' end,
       'public.buklod_government_feed_snapshot','SELECT,INSERT,UPDATE,DELETE') then
      raise exception 'Member roles must not read or mutate the private raw snapshot';
    end if;
  end loop;
  if not (has_table_privilege('service_role','public.buklod_government_feed_snapshot','SELECT')
      and has_table_privilege('service_role','public.buklod_government_feed_snapshot','INSERT')
      and has_table_privilege('service_role','public.buklod_government_feed_snapshot','UPDATE')) then
    raise exception 'Snapshot writer needs bounded service-role grants';
  end if;
  execute 'set local role service_role';
  insert into public.buklod_government_feed_snapshot(id,payload) values(1,payload)
    on conflict(id) do update set payload=excluded.payload;
  if not exists(select from public.buklod_government_feed_snapshot s where s.id=1
      and s.payload #>> '{items,0,localities,0,province}'='Antique'
      and s.payload #>> '{items,0,localities,1,municipality}'='BUTUAN CITY'
      and s.payload #>> '{items,0,localities,1,province}'=''
      and s.payload #>> '{items,1,sourceId}'='deped'
      and s.payload #>> '{items,1,localities,0,province}'='Occidental Mindoro'
      and s.payload #>> '{localCoverage,state}'='partial') then
    raise exception 'Locality metadata did not round-trip';
  end if;
  execute 'reset role';
end;
$test$;
rollback;

