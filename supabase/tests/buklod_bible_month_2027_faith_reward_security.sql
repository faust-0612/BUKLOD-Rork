-- Run against an isolated migrated database. No writes to points or cash.
begin;
do $$
declare v_count int; v_total bigint; v_actor uuid := '10000000-0000-4000-8000-000000000099';
begin
 if has_table_privilege('anon','private.buklod_bible_month_2027_results','select')
    or has_table_privilege('authenticated','private.buklod_bible_month_2027_results','insert')
    or has_function_privilege('authenticated','private.buklod_bible_month_2027_rankings()','execute')
    or has_function_privilege('authenticated','private.buklod_bible_month_2027_awards()','execute')
    or has_function_privilege('anon','public.get_my_buklod_bible_month_2027_v1()','execute')
    or has_function_privilege('anon','public.admin_publish_buklod_bible_month_2027_v1(uuid)','execute') then
  raise exception 'Private prize snapshot or RPC ACL leaked';
 end if;
 if not exists(select 1 from pg_class where oid='private.buklod_bible_month_2027_results'::regclass and relrowsecurity) then
  raise exception 'Prize snapshot RLS missing';
 end if;
 select count(*),coalesce(sum(amount_centavos),0) into v_count,v_total
 from private.buklod_bible_month_2027_awards();
 if v_count>8 or v_total>150000 or exists(
  select 1 from private.buklod_bible_month_2027_rankings() r
  where r.total_bp<=0 or public.buklod_is_official_system_admin(r.user_id)) then
  raise exception 'Invalid prize selection or protected admin included';
 end if;
 perform set_config('request.jwt.claim.sub',v_actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',v_actor,'role','authenticated')::text,true);
 begin
  perform public.admin_publish_buklod_bible_month_2027_v1(null);
  raise exception 'Non-admin was allowed to publish';
 exception when insufficient_privilege then null;
 end;
 if now()<timestamptz '2027-01-01 00:00:00+08' and exists(select 1 from private.buklod_bible_month_2027_rankings()) then
  raise exception 'Pre-January results leaked into competition';
 end if;
end $$;
rollback;
