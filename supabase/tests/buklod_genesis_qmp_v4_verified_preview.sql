-- Load tests/fixtures/genesis-qmp-v4-disposable-schema.sql and the held draft first.
begin;
insert into public.profiles(id,is_active) values ('00000000-0000-0000-0000-000000000001',true);
insert into private.buklod_community_settlement_periods(id,starts_at,ends_at,status)
values ('00000000-0000-0000-0000-000000000010',now()-interval '1 day',now()+interval '1 day','OPEN');
insert into private.buklod_community_qmp_accounts(user_id,settlement_period_id,qualified_qmp)
values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000010',20);
insert into public.buklod_points_ledger(id,user_id,direction,points,created_at)
values
 ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001','credit',300,now()),
 ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000001','credit',150,now());

do $test$
declare preview jsonb;
begin
 if has_table_privilege('authenticated','private.buklod_genesis_qmp_milestone_credits','INSERT')
    or has_function_privilege('anon','public.get_my_buklod_qmp_v4_bonus_preview()','EXECUTE') then
   raise exception 'Unexpected client write or anonymous access';
 end if;
 preview:=public.get_my_buklod_qmp_v4_bonus_preview();
 if (preview->>'current_earned_bp')::integer is distinct from 0 then
   raise exception 'Unverified credits entered milestone calculation';
 end if;
 insert into private.buklod_genesis_qmp_milestone_credits(ledger_id)
 values ('00000000-0000-0000-0000-000000000012');
 preview:=public.get_my_buklod_qmp_v4_bonus_preview();
 if (preview->>'current_earned_bp')::integer is distinct from 150
    or (preview->>'milestone_bonus_qmp')::integer is distinct from 5
    or (preview->>'capped_preview_bonus_qmp')::integer is distinct from 3
    or (preview->>'cash_effect')::boolean is distinct from false then
   raise exception 'Verified credit or preview cap was incorrect: %',preview;
 end if;
 update private.buklod_genesis_qmp_milestone_credits set revoked_at=now();
 preview:=public.get_my_buklod_qmp_v4_bonus_preview();
 if (preview->>'current_earned_bp')::integer is distinct from 0 then
   raise exception 'Revoked credit entered milestone calculation';
 end if;
end
$test$;
rollback;
