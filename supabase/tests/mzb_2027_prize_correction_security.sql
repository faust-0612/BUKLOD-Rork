-- Disposable database only. Seed profiles with the IDs below, then install the
-- original MZB migration and the correction RPC. No real campaign or member data.
begin;
do $test$
declare
  admin_id constant uuid := '10000000-0000-4000-8000-000000000001';
  member_id constant uuid := '10000000-0000-4000-8000-000000000002';
  inactive_id constant uuid := '10000000-0000-4000-8000-000000000003';
  activator_id constant uuid := '10000000-0000-4000-8000-000000000004';
  phone constant text := 'Infinix HOT 60i 5G';
  actor uuid;
  before_row jsonb;
  answer jsonb;
  scenario text;
  routine constant text := 'public.admin_correct_mzb_anniversary_2027_prize_v1(uuid)';
begin
  if current_database() not like 'mzb_prize_fixture_%'
     or exists(select 1 from private.mzb_anniversary_2027_control)
     or exists(select 1 from public.audit_logs) then
    raise exception 'Use an empty isolated MZB prize fixture';
  end if;
  if has_function_privilege('anon',routine,'execute')
     or not has_function_privilege('authenticated',routine,'execute')
     or has_table_privilege('authenticated','private.mzb_anniversary_2027_control','UPDATE') then
    raise exception 'Unexpected correction privilege';
  end if;
  foreach actor in array array[null::uuid,member_id,inactive_id] loop
    perform set_config('request.jwt.claim.sub',coalesce(actor::text,''),true);
    begin
      perform public.admin_correct_mzb_anniversary_2027_prize_v1(actor);
      raise exception 'Unauthenticated, inactive or member correction allowed';
    exception when insufficient_privilege then null;
    end;
  end loop;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  begin
    perform public.admin_correct_mzb_anniversary_2027_prize_v1(activator_id);
    raise exception 'Stale administrator identity accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_correct_mzb_anniversary_2027_prize_v1(admin_id);
    raise exception 'Correction activated a missing campaign';
  exception when sqlstate '55000' then null;
  end;

  perform set_config('request.jwt.claim.sub',activator_id::text,true);
  perform public.admin_activate_mzb_anniversary_2027_v1(
    'Fixture sponsor','10000','fixture reference only',date '2026-12-30');
  select to_jsonb(c) into before_row from private.mzb_anniversary_2027_control c;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  -- Each conflicting fixture and its call share a subtransaction, rolled back
  -- together on the expected rejection. No deletes from the event tables.
  foreach scenario in array array['participant','slot','result','different prize','unverified replay'] loop
    begin
      case scenario
        when 'participant' then
          insert into private.mzb_anniversary_2027_participants(user_id) values(member_id);
        when 'slot' then
          insert into private.mzb_anniversary_2027_slots(credit_id,user_id) values(gen_random_uuid(),member_id);
        when 'result' then
          insert into private.mzb_anniversary_2027_result(winner_user_id,winner_slot,winner_display_name,
            eligible_count,draw_seed,pool_sha256,drawn_by)
          values(member_id,1,'Fixture',1,gen_random_uuid(),'fixture',admin_id);
        when 'different prize' then
          update private.mzb_anniversary_2027_control set prize='Another model';
        when 'unverified replay' then
          update private.mzb_anniversary_2027_control set prize=phone;
      end case;
      perform public.admin_correct_mzb_anniversary_2027_prize_v1(admin_id);
      raise exception 'Correction should have stopped for %',scenario;
    exception when sqlstate '55000' then null;
    end;
  end loop;

  -- Any failed audit insert must also roll back the prize.
  begin
    alter table public.audit_logs add constraint fixture_reject_audit check(false);
    perform public.admin_correct_mzb_anniversary_2027_prize_v1(admin_id);
    raise exception 'Audit write skipped';
  exception when check_violation then null;
  end;
  if (select to_jsonb(c) from private.mzb_anniversary_2027_control c) is distinct from before_row
     or exists(select 1 from public.audit_logs) then
    raise exception 'Rejected correction changed the record';
  end if;

  answer := public.admin_correct_mzb_anniversary_2027_prize_v1(admin_id);
  if answer is distinct from jsonb_build_object('corrected',true,'prize',phone,'idempotent_replay',false)
     or (select to_jsonb(c) from private.mzb_anniversary_2027_control c)
         is distinct from jsonb_set(before_row,'{prize}',to_jsonb(phone)) then
    raise exception 'Correction changed more than the prize';
  end if;
  answer := public.admin_correct_mzb_anniversary_2027_prize_v1(admin_id);
  if answer->>'idempotent_replay' is distinct from 'true'
     or (select count(*) from public.audit_logs) <> 1
     or not exists(select 1 from public.audit_logs
       where actor_id=admin_id and action='mzb_anniversary_2027_prize_corrected'
         and entity_id='2027' and entity_type='mzb_anniversary'
         and metadata->>'original_prize'='10000' and metadata->>'corrected_prize'=phone
         and metadata->>'corrected_by'=admin_id::text and metadata->>'activated_by'=activator_id::text
         and length(metadata->>'reason')>20) then
    raise exception 'Receipt or single audit record incorrect';
  end if;
  perform set_config('request.jwt.claim.sub',member_id::text,true);
  answer := public.get_my_mzb_anniversary_2027_v1(null);
  if answer->>'prize' is distinct from phone or answer->>'phase' is distinct from 'open'
     or answer->>'authorization_reference' is distinct from before_row->>'authorization_reference'
     or answer ?| array['activated_by','corrected_by','reason','original_prize']
     or exists(select 1 from private.mzb_anniversary_2027_participants)
     or exists(select 1 from private.mzb_anniversary_2027_slots)
     or exists(select 1 from private.mzb_anniversary_2027_result)
     or exists(select 1 from public.buklod_points_ledger)
     or exists(select 1 from public.notifications) then
    raise exception 'Unexpected member snapshot or side effect';
  end if;
end
$test$;
rollback;
