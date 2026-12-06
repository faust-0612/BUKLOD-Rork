-- DEV candidate: no historical point deductions, no existing referral graph rewrite.
-- Serialize rare graph writes. A complete recursive ancestor walk with UNION
-- terminates even for pre-existing cycles; no fixed depth bypass.
create or replace function private.buklod_referral_graph_guard_v1()
returns trigger language plpgsql security definer set search_path='' as $graph$
declare v_child uuid; v_parent uuid; v_cycle boolean;
begin
  if TG_TABLE_SCHEMA='public' and TG_TABLE_NAME='buklod_referrals' then
    v_child:=new.referred_id; v_parent:=new.referrer_id;
    if TG_OP='UPDATE' then
      if new.referred_id is not distinct from old.referred_id and new.referrer_id is not distinct from old.referrer_id then return new; end if;
      raise exception 'Referral attribution is immutable' using errcode='42501';
    end if;
  elsif TG_TABLE_SCHEMA='private' and TG_TABLE_NAME='buklod_pf_referrals' then
    v_child:=new.referred_person_id; v_parent:=new.referrer_person_id;
    if TG_OP='UPDATE' then
      if new.referred_person_id is not distinct from old.referred_person_id and new.referrer_person_id is not distinct from old.referrer_person_id then return new; end if;
      raise exception 'Referral attribution is immutable' using errcode='42501';
    end if;
  else raise exception 'Unsupported referral source';
  end if;
  if v_child is null or v_parent is null or v_child=v_parent then raise exception 'Invalid referral relationship' using errcode='23514'; end if;
  if current_setting('transaction_isolation') not in ('read committed','read uncommitted') then raise exception 'Referral graph requires fresh snapshot' using errcode='40001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('buklod:referral-graph:'||TG_TABLE_SCHEMA||':'||TG_TABLE_NAME,0));
  if TG_TABLE_SCHEMA='public' then
    with recursive ancestors(id) as (
      select v_parent union select r.referrer_id from public.buklod_referrals r join ancestors a on r.referred_id=a.id
    ) select exists(select 1 from ancestors where id=v_child) into v_cycle;
  else
    with recursive ancestors(id) as (
      select v_parent union select r.referrer_person_id from private.buklod_pf_referrals r join ancestors a on r.referred_person_id=a.id
    ) select exists(select 1 from ancestors where id=v_child) into v_cycle;
  end if;
  if v_cycle then raise exception 'Circular referral relationship is not allowed' using errcode='23514'; end if;
  return new;
end;
$graph$;
revoke all on function private.buklod_referral_graph_guard_v1() from public,anon,authenticated,service_role;
drop trigger if exists buklod_referral_graph_guard_v1 on public.buklod_referrals;
create trigger buklod_referral_graph_guard_v1 before insert or update of referred_id,referrer_id on public.buklod_referrals for each row execute function private.buklod_referral_graph_guard_v1();
drop trigger if exists buklod_referral_graph_guard_v1 on private.buklod_pf_referrals;
create trigger buklod_referral_graph_guard_v1 before insert or update of referred_person_id,referrer_person_id on private.buklod_pf_referrals for each row execute function private.buklod_referral_graph_guard_v1();

-- Retain existing code format and callers. Avoid infinite loop when another
-- request has already created a code for the same account.
create or replace function public.buklod_ensure_referral_code_v1(p_user_id uuid)
returns text language plpgsql security definer set search_path='' as $code$
declare v_code text; v_existing text;
begin
  if p_user_id is null then return null; end if;
  select referral_code into v_existing from public.buklod_user_referral_codes where user_id=p_user_id;
  if found then return v_existing; end if;
  for i in 1..16 loop
    v_code:=upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
    insert into public.buklod_user_referral_codes(user_id,referral_code)
      values(p_user_id,v_code) on conflict do nothing returning referral_code into v_existing;
    if found then return v_existing; end if;
    select referral_code into v_existing from public.buklod_user_referral_codes where user_id=p_user_id;
    if found then return v_existing; end if;
  end loop;
  raise exception 'Referral code temporarily unavailable; retry' using errcode='40001';
end;
$code$;

do $patch$
declare v_def text; v_anchor text;
begin
  -- Qualification must date the same distinct activities used in the count.
  -- Exclude future-dated source events from all qualification counts/timestamps.
  v_def:=pg_get_functiondef('private.buklod_r38_refresh_referral_state_v1(uuid)'::regprocedure);
  if position('group by e.source_table,e.source_id' in v_def)=0 then
    v_anchor:=$a$    select e.occurred_at,
           row_number() over(order by e.occurred_at,e.id) as rn
    from private.buklod_achievement_events_v2 e
    where e.user_id=v_ref.referred_id
      and e.occurred_at>=v_ref.created_at
      and e.event_type in ('community_post','devotion_completed','reading_completed','lesson_completed')$a$;
    if (length(v_def)-length(replace(v_def,v_anchor,'')))/length(v_anchor)<>1 then raise exception 'R38 threshold source drift'; end if;
    v_def:=replace(v_def,v_anchor,$a$    select min(e.occurred_at) as occurred_at,
           row_number() over(order by min(e.occurred_at),e.source_table,e.source_id) as rn
    from private.buklod_achievement_events_v2 e
    where e.user_id=v_ref.referred_id
      and e.occurred_at>=v_ref.created_at
      and e.event_type in ('community_post','devotion_completed','reading_completed','lesson_completed')
      and e.source_table is not null and e.source_id is not null
    group by e.source_table,e.source_id$a$);
    v_anchor:='e.occurred_at>=v_ref.created_at';
    if (length(v_def)-length(replace(v_def,v_anchor,'')))/length(v_anchor)<>3 then raise exception 'R38 time filter source drift'; end if;
    v_def:=replace(v_def,v_anchor,v_anchor||' and e.occurred_at<=now()');
    execute v_def;
  end if;
  -- Existing BCU source keys are unique; serialize milestone delta calculations
  -- across same-user same-day events before reading existing BP/BCU totals.
  v_def:=pg_get_functiondef('private.buklod_r36_settle_engager_event_v1(uuid,text)'::regprocedure);
  if position('buklod:engager-settle:' in v_def)=0 then
    v_anchor:=$a$  v_day := (v_event.occurred_at at time zone v_tz)::date;$a$;
    if (length(v_def)-length(replace(v_def,v_anchor,'')))/length(v_anchor)<>1 then raise exception 'BCU settlement source drift'; end if;
    execute replace(v_def,v_anchor,v_anchor||$a$
  if current_setting('transaction_isolation') not in ('read committed','read uncommitted') then
    raise exception 'Engager settlement requires fresh snapshot' using errcode='40001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('buklod:engager-settle:'||v_event.actor_user_id::text||':'||v_day::text,0));$a$);
  end if;
end;
$patch$;
