-- Installs one opt-in correction. Applying the migration never edits a campaign.
-- Only the signed-in System Admin can confirm this exact change from the event.
create function public.admin_correct_mzb_anniversary_2027_prize_v1(p_expected_admin uuid)
returns jsonb
language plpgsql security definer
set search_path = ''
set lock_timeout = '4s'
as $$
declare
  v_actor uuid := auth.uid();
  v_campaign private.mzb_anniversary_2027_control%rowtype;
  v_original constant text := '10000';
  v_phone constant text := 'Infinix HOT 60i 5G';
  v_action constant text := 'mzb_anniversary_2027_prize_corrected';
  v_reason constant text := 'Owner requested the named phone model in place of the numeric entry.';
  v_metadata jsonb;
begin
  if v_actor is null or v_actor is distinct from p_expected_admin
     or public.buklod_is_system_admin() is not true then
    raise exception 'System Admin only' using errcode = '42501';
  end if;
  -- A repeatable snapshot could miss a join committed while we waited.
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Prize correction requires a fresh transaction' using errcode = '25000';
  end if;
  -- Same event key as activation/draw (exclusive), join/slot sync (shared).
  perform pg_advisory_xact_lock(20270612,2027);
  select * into v_campaign from private.mzb_anniversary_2027_control where singleton for update;
  if not found or clock_timestamp() >= timestamptz '2027-06-12 00:00:00+08' then
    raise exception 'An open MZB campaign is required' using errcode = '55000';
  end if;
  -- Either lock can wait while the administrator's access is revoked.
  if public.buklod_is_system_admin() is not true then
    raise exception 'System Admin only' using errcode = '42501';
  end if;

  if exists (select 1 from private.mzb_anniversary_2027_participants)
     or exists (select 1 from private.mzb_anniversary_2027_slots)
     or exists (select 1 from private.mzb_anniversary_2027_result) then
    raise exception 'Prize locked because participation, slots or a result exist' using errcode = '55000';
  end if;

  v_metadata := jsonb_build_object('original_prize',v_original,'corrected_prize',v_phone,
    'reason',v_reason,'corrected_by',v_actor,'activated_by',v_campaign.activated_by,
    'activation_epoch',extract(epoch from v_campaign.activated_at));

  if v_campaign.prize = v_phone and exists (
    select 1 from public.audit_logs
    where actor_id = v_actor and action = v_action and entity_type = 'mzb_anniversary'
      and entity_id = '2027' and metadata = v_metadata
  ) then
    return jsonb_build_object('corrected',true,'prize',v_phone,'idempotent_replay',true);
  end if;
  if v_campaign.prize is distinct from v_original or exists (
    select 1 from public.audit_logs where action = v_action
      and entity_type = 'mzb_anniversary' and entity_id = '2027'
  ) then
    raise exception 'Prize no longer matches the approved correction. Refresh the event.' using errcode = '55000';
  end if;

  update private.mzb_anniversary_2027_control set prize = v_phone
    where singleton and prize = v_original;
  if not found then
    raise exception 'Prize changed. Refresh the event.' using errcode = '55000';
  end if;
  -- Failure to record the original, actor and reason rolls back the prize too.
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
    values(v_actor,v_action,'mzb_anniversary','2027',v_metadata);
  return jsonb_build_object('corrected',true,'prize',v_phone,'idempotent_replay',false);
end;
$$;
revoke all on function public.admin_correct_mzb_anniversary_2027_prize_v1(uuid) from public,anon,service_role;
grant execute on function public.admin_correct_mzb_anniversary_2027_prize_v1(uuid) to authenticated;
