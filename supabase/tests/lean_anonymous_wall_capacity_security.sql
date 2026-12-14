-- Disposable fixture: checks the exact system-only selection/cardinality contract
-- used by buklod-community-ai. The companion JS test exercises the real signer.
begin;
create temporary table lean_capacity_fixture(feature_key text not null, scope text not null, enabled boolean);
create function pg_temp.lean_capacity_allowed() returns boolean
language sql stable as $$
 select count(*)=1 and coalesce(bool_and(enabled),false)
 from (select enabled from lean_capacity_fixture
       where feature_key='wall_photo_capacity_available' and scope='system' limit 2) as matched
$$;
do $$ begin
 if pg_temp.lean_capacity_allowed() then raise exception 'Missing flag must deny'; end if;
 insert into lean_capacity_fixture values ('wall_photo_capacity_available','group',true),('ads_interstitial','system',true);
 if pg_temp.lean_capacity_allowed() then raise exception 'Scoped or unrelated flag must not permit signing'; end if;
 insert into lean_capacity_fixture values ('wall_photo_capacity_available','system',false);
 if pg_temp.lean_capacity_allowed() then raise exception 'False system flag must deny'; end if;
 update lean_capacity_fixture set enabled=true where scope='system' and feature_key='wall_photo_capacity_available';
 if not pg_temp.lean_capacity_allowed() then raise exception 'Explicit unique true flag must permit'; end if;
 insert into lean_capacity_fixture values ('wall_photo_capacity_available','system',true);
 if pg_temp.lean_capacity_allowed() then raise exception 'Ambiguous system flags must deny'; end if;
 delete from lean_capacity_fixture where scope='system' and feature_key='wall_photo_capacity_available';
 insert into lean_capacity_fixture values ('wall_photo_capacity_available','system',null);
 if pg_temp.lean_capacity_allowed() then raise exception 'Null system flag must deny'; end if;
end $$;
rollback;
