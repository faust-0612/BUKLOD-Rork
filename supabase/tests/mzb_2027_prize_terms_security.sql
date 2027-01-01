-- Run only in the empty disposable mzb_prize_fixture database used for #1390.
-- The fixture supplies active admin/member profiles ending 1 and 2.
begin;
do $test$
declare
 admin_id constant uuid:='10000000-0000-4000-8000-000000000001';
 member_id constant uuid:='10000000-0000-4000-8000-000000000002';
 other_id constant uuid:='10000000-0000-4000-8000-000000000005';
 newcomer constant uuid:='10000000-0000-4000-8000-000000000006';
 rpc constant text:='public.save_my_mzb_2027_prize_choice_v1(uuid,text,uuid,uuid)';
 version_id uuid; accepted uuid; kept uuid; snapshot jsonb; receipt jsonb;
 original jsonb; original_entries jsonb; saved_slot jsonb; relation text;
begin
 if current_database() not like 'mzb_prize_fixture_%'
    or exists(select 1 from private.mzb_anniversary_2027_control)
    or exists(select 1 from public.audit_logs) then raise exception 'Empty fixture required'; end if;
 foreach relation in array array['private.mzb_2027_prize_notice','private.mzb_2027_prize_choice'] loop
  if has_table_privilege('authenticated',relation,'SELECT,INSERT,UPDATE,DELETE')
     or has_table_privilege('anon',relation,'SELECT,INSERT,UPDATE,DELETE')
     or not (select relrowsecurity from pg_class where oid=relation::regclass)
    then raise exception 'Private consent table leaked'; end if;
 end loop;
 if has_function_privilege('anon',rpc,'execute') or has_function_privilege('service_role',rpc,'execute')
    or not has_function_privilege('authenticated',rpc,'execute')
    or has_function_privilege('authenticated','private.join_my_mzb_anniversary_2027_v1()','execute')
    or has_function_privilege('authenticated','private.get_my_mzb_anniversary_2027_v1(bigint)','execute')
    then raise exception 'Unexpected RPC grants'; end if;
 insert into public.profiles(id,role,is_active) values(other_id,'member',true),(newcomer,'member',true);
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 -- Exercise the known placeholder separately. Roll back the whole scenario,
 -- including its synthetic campaign, before exercising other decisions.
 begin
  perform public.admin_activate_mzb_anniversary_2027_v1('Fixture sponsor','10000','No need - fixture',date '2026-12-30');
  perform set_config('request.jwt.claim.sub',member_id::text,true);
  perform public.join_my_mzb_anniversary_2027_v1();
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  version_id:=(public.save_my_mzb_2027_prize_choice_v1(admin_id,'propose',null,null)->>'version')::uuid;
  perform set_config('request.jwt.claim.sub',member_id::text,true);
  perform public.save_my_mzb_2027_prize_choice_v1(member_id,'accept',version_id,null);
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  begin
   perform public.save_my_mzb_2027_prize_choice_v1(admin_id,'apply',version_id,null);
   raise exception 'Placeholder allowed despite missing evidence';
  exception when sqlstate '55000' then null; end;
  raise exception 'Rollback fixture only' using errcode='ZX001';
 exception when sqlstate 'ZX001' then null; end;
 perform public.admin_activate_mzb_anniversary_2027_v1('Fixture sponsor','10000','Fixture reference',date '2026-12-30');
 select to_jsonb(c) into original from private.mzb_anniversary_2027_control c;
 perform set_config('request.jwt.claim.sub',member_id::text,true);
 perform public.join_my_mzb_anniversary_2027_v1();
 begin
  perform public.save_my_mzb_2027_prize_choice_v1(member_id,'propose',null,null);
  raise exception 'Member published terms';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 begin
  perform public.admin_correct_mzb_anniversary_2027_prize_v1(admin_id);
  raise exception '#1390 allowed after a participant';
 exception when sqlstate '55000' then null; end;
 receipt:=public.save_my_mzb_2027_prize_choice_v1(admin_id,'propose',null,null);
 version_id:=(receipt->>'version')::uuid;
 if not (public.save_my_mzb_2027_prize_choice_v1(admin_id,'propose',null,null)->>'idempotent_replay')::boolean
    or exists(select 1 from private.mzb_2027_prize_choice) then raise exception 'Notice created consent'; end if;
 begin
  perform public.save_my_mzb_2027_prize_choice_v1(admin_id,'apply',version_id,null);
  raise exception 'Silence accepted';
 exception when sqlstate '55000' then null; end;
 perform set_config('request.jwt.claim.sub',member_id::text,true);
 snapshot:=public.get_my_mzb_anniversary_2027_v1(null);
 if snapshot->>'prize' is distinct from '10000' or snapshot#>>'{prize_notice,choice}' is not null
    or snapshot#>>'{prize_notice,proposed}' is distinct from 'Infinix HOT 60i 5G'
    or snapshot->'prize_notice' ?| array['unanimous','proposed_by','actor'] then raise exception 'Unsafe notice'; end if;
 begin
  perform public.save_my_mzb_2027_prize_choice_v1(other_id,'accept',version_id,null);
  raise exception 'Wrong account accepted';
 exception when insufficient_privilege then null; end;
 begin
  perform public.save_my_mzb_2027_prize_choice_v1(member_id,'accept',gen_random_uuid(),null);
  raise exception 'Different notice accepted';
 exception when sqlstate '55000' then null; end;
 begin
  alter table public.audit_logs add constraint fail_accept check(action<>'mzb_2027_prize_accept');
  perform public.save_my_mzb_2027_prize_choice_v1(member_id,'accept',version_id,null);
  raise exception 'Audit failure ignored';
 exception when check_violation then null; end;
 if exists(select 1 from private.mzb_2027_prize_choice) then raise exception 'Orphan consent'; end if;
 receipt:=public.save_my_mzb_2027_prize_choice_v1(member_id,'accept',version_id,null);
 accepted:=(receipt->>'receipt')::uuid;
 if public.save_my_mzb_2027_prize_choice_v1(member_id,'accept',version_id,null)->>'receipt' is distinct from accepted::text
    or public.get_my_mzb_anniversary_2027_v1(null)->>'prize' is distinct from '10000' then
    raise exception 'Duplicate or automatic application'; end if;
 kept:=(public.save_my_mzb_2027_prize_choice_v1(member_id,'keep',version_id,accepted)->>'receipt')::uuid;
 begin
  perform public.save_my_mzb_2027_prize_choice_v1(member_id,'accept',version_id,null);
  raise exception 'Stale retry overrode revocation';
 exception when sqlstate '55000' then null; end;
 if private.mzb_2027_prize_unanimous(version_id) then raise exception 'Revocation ignored'; end if;
 perform public.save_my_mzb_2027_prize_choice_v1(member_id,'accept',version_id,kept);
 perform set_config('request.jwt.claim.sub',other_id::text,true);
 begin
  perform public.save_my_mzb_2027_prize_choice_v1(other_id,'accept',version_id,null);
  raise exception 'Non-participant consent';
 exception when insufficient_privilege then null; end;
 perform public.join_my_mzb_anniversary_2027_v1();
 if private.mzb_2027_prize_unanimous(version_id)
   or public.get_my_mzb_anniversary_2027_v1(null)#>>'{prize_notice,receipt}' is not null then
   raise exception 'New join inherited prior consent'; end if;
 insert into private.mzb_anniversary_2027_slots(credit_id,user_id) values(gen_random_uuid(),other_id);
 select to_jsonb(s) into saved_slot from private.mzb_anniversary_2027_slots s;
 select jsonb_agg(p order by user_id) into original_entries from private.mzb_anniversary_2027_participants p;
 perform public.save_my_mzb_2027_prize_choice_v1(other_id,'withdraw',version_id,null);
 if private.mzb_anniversary_2027_eligible_user(other_id) or not private.mzb_2027_prize_unanimous(version_id)
    then raise exception 'Voluntary withdrawal ignored'; end if;
 begin
  perform public.join_my_mzb_anniversary_2027_v1();
  raise exception 'Withdrawal reversed by old join';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 perform public.save_my_mzb_2027_prize_choice_v1(admin_id,'apply',version_id,null);
 perform public.save_my_mzb_2027_prize_choice_v1(admin_id,'apply',version_id,null);
 if (select to_jsonb(c) from private.mzb_anniversary_2027_control c) is distinct from original
    or (select jsonb_agg(p order by user_id) from private.mzb_anniversary_2027_participants p) is distinct from original_entries
    or (select to_jsonb(s) from private.mzb_anniversary_2027_slots s) is distinct from saved_slot
    or (select count(*) from public.audit_logs)<>6
    or exists(select 1 from public.audit_logs where metadata->>'original_prize' is distinct from '10000'
       or metadata->>'notice' is distinct from version_id::text or metadata->>'actor' is distinct from actor_id::text)
    then raise exception 'History or audit changed'; end if;
 perform set_config('request.jwt.claim.sub',member_id::text,true);
 if public.get_my_mzb_anniversary_2027_v1(null)->>'prize' is distinct from 'Infinix HOT 60i 5G'
    then raise exception 'Accepted addendum missing'; end if;
 perform set_config('request.jwt.claim.sub',other_id::text,true);
 if public.get_my_mzb_anniversary_2027_v1(null)->>'prize' is distinct from '10000'
    then raise exception 'Withdrawing member was assigned new terms'; end if;
 perform set_config('request.jwt.claim.sub',newcomer::text,true);
 begin
  perform public.join_my_mzb_anniversary_2027_v1();
  raise exception 'Legacy client joined without accepting';
 exception when sqlstate '55000' then null; end;
 perform public.save_my_mzb_2027_prize_choice_v1(newcomer,'join',version_id,null);
 perform public.save_my_mzb_2027_prize_choice_v1(newcomer,'join',version_id,null);
 if (select count(*) from public.audit_logs)<>7
    or (select count(*) from private.mzb_anniversary_2027_participants)<>3
    or exists(select 1 from private.mzb_anniversary_2027_result)
    or exists(select 1 from public.notifications) or exists(select 1 from public.buklod_points_ledger)
    then raise exception 'Unexpected side effect or duplicate'; end if;
end $test$;
rollback;
