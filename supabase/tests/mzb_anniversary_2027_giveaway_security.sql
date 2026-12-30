-- Run on an isolated migrated database. Does not activate events or award money.
begin;
do $$
declare v_actor uuid:='10000000-0000-4000-8000-000000000099'; v_func text; v_table text;
begin
 foreach v_table in array array['mzb_anniversary_2027_control','mzb_anniversary_2027_participants','mzb_anniversary_2027_slots','mzb_anniversary_2027_result'] loop
  if has_table_privilege('anon','private.'||v_table,'SELECT') or has_table_privilege('authenticated','private.'||v_table,'SELECT,INSERT,UPDATE,DELETE')
   or not exists(select 1 from pg_class where oid=to_regclass('private.'||v_table) and relrowsecurity) then
   raise exception 'Private event table ACL/RLS leaked: %',v_table;
  end if;
 end loop;
 foreach v_func in array array['public.admin_activate_mzb_anniversary_2027_v1(text,text,text,date)',
  'public.join_my_mzb_anniversary_2027_v1()','public.get_my_mzb_anniversary_2027_v1(bigint)',
  'public.admin_draw_mzb_anniversary_2027_v1()','public.claim_my_mzb_anniversary_2027_v1(text,text,text)',
  'public.admin_get_mzb_anniversary_2027_claim_v1()','public.get_mzb_anniversary_2027_status_v1()'] loop
  if has_function_privilege('anon',v_func,'EXECUTE') or not has_function_privilege('authenticated',v_func,'EXECUTE')
   then raise exception 'Invalid RPC ACL: %',v_func; end if;
 end loop;
 if has_function_privilege('authenticated','private.mzb_anniversary_2027_eligible_credits(uuid)','EXECUTE')
  or has_function_privilege('authenticated','private.mzb_anniversary_2027_sync_slots(uuid)','EXECUTE') then
  raise exception 'Internal slot RPC exposed';
 end if;
 perform set_config('request.jwt.claim.sub',v_actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',v_actor,'role','authenticated')::text,true);
 begin
  perform public.admin_activate_mzb_anniversary_2027_v1('Fake sponsor','Fake prize','fake-reference','2026-12-30');
  raise exception 'Non-admin activated campaign';
 exception when insufficient_privilege then null;
 end;
 begin
  perform public.admin_draw_mzb_anniversary_2027_v1();
  raise exception 'Non-admin drew winner';
 exception when insufficient_privilege then null;
 end;
 begin
  perform public.claim_my_mzb_anniversary_2027_v1('Fake Name','09123456789','Not an actual address');
  raise exception 'Non-winner claimed prize';
 exception when insufficient_privilege then null;
 end;
 begin
  perform public.admin_get_mzb_anniversary_2027_claim_v1();
  raise exception 'Non-admin read shipping details';
 exception when insufficient_privilege then null;
 end;
 if not exists(select 1 from private.mzb_anniversary_2027_control where singleton) then
  if public.get_mzb_anniversary_2027_status_v1() or (public.get_my_mzb_anniversary_2027_v1(null)->>'phase') <> 'pending' then
   raise exception 'Unverified giveaway not hidden';
  end if;
 end if;
end $$;
rollback;
