-- One fixed addendum to the 2027 event. Installation publishes no notice.
-- The activation row and the zero-participant correction remain immutable here.
create table private.mzb_2027_prize_notice (
  singleton boolean primary key default true check (singleton),
  version uuid not null unique default gen_random_uuid(),
  original text not null check (original='10000'),
  proposed text not null check (proposed='Infinix HOT 60i 5G'),
  activation timestamptz not null,
  proposed_by uuid not null,
  proposed_at timestamptz not null default clock_timestamp(),
  applied_by uuid,
  applied_at timestamptz,
  check ((applied_by is null) = (applied_at is null))
);
-- Current choice for fast membership checks. Each transition is also audited.
create table private.mzb_2027_prize_choice (
  user_id uuid primary key references private.mzb_anniversary_2027_participants(user_id),
  version uuid not null references private.mzb_2027_prize_notice(version),
  choice text not null check (choice in ('accept','keep','withdraw','join')),
  receipt uuid not null,
  previous uuid,
  decided_at timestamptz not null default clock_timestamp()
);
alter table private.mzb_2027_prize_notice enable row level security;
alter table private.mzb_2027_prize_choice enable row level security;
revoke all on private.mzb_2027_prize_notice,private.mzb_2027_prize_choice from public,anon,authenticated,service_role;

-- Withdrawal is explicit and final. Keep all historical participant and slot rows.
-- The existing slot allocator and final eligibility query share this predicate.
alter function private.mzb_anniversary_2027_eligible_user(uuid) rename to mzb_2027_base_eligible_user;
create function private.mzb_anniversary_2027_eligible_user(p_user uuid)
returns boolean language sql stable set search_path='' as $$
 select private.mzb_2027_base_eligible_user(p_user) and not exists (
   select 1 from private.mzb_2027_prize_choice where user_id=p_user and choice='withdraw');
$$;

-- Silence, "keep", an inactive account without consent and an empty pool all
-- prevent application. Check again under the exclusive event lock at confirmation.
create function private.mzb_2027_prize_unanimous(p_version uuid)
returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from private.mzb_2027_prize_choice where version=p_version and choice='accept')
  and not exists(
   select 1 from private.mzb_anniversary_2027_participants p
   left join private.mzb_2027_prize_choice c on c.user_id=p.user_id and c.version=p_version
   where c.choice is null or c.choice not in ('accept','withdraw'));
$$;
revoke all on function private.mzb_anniversary_2027_eligible_user(uuid),
  private.mzb_2027_prize_unanimous(uuid) from public,anon,authenticated,service_role;

-- Reuse the original authenticated, bounded RPCs. Never let a legacy join
-- silently enroll someone under terms they did not see.
alter function public.get_my_mzb_anniversary_2027_v1(bigint) set schema private;
alter function public.join_my_mzb_anniversary_2027_v1() set schema private;
revoke all on function private.get_my_mzb_anniversary_2027_v1(bigint),
  private.join_my_mzb_anniversary_2027_v1() from public,anon,authenticated,service_role;

create function public.join_my_mzb_anniversary_2027_v1()
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='4s' as $$
begin
 if auth.uid() is null then raise exception 'Sign in first' using errcode='42501'; end if;
 perform pg_advisory_xact_lock_shared(20270612,2027);
 if current_setting('transaction_isolation')<>'read committed'
    or exists(select 1 from private.mzb_2027_prize_notice where applied_at is not null) then
   raise exception 'Refresh the event and review the new prize before joining' using errcode='55000';
 end if;
 return private.join_my_mzb_anniversary_2027_v1();
end $$;

create function public.get_my_mzb_anniversary_2027_v1(p_before_slot bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 snapshot jsonb; notice private.mzb_2027_prize_notice%rowtype;
 mine private.mzb_2027_prize_choice%rowtype;
 admin boolean; details jsonb;
begin
 if auth.uid() is null then raise exception 'Sign in first' using errcode='42501'; end if;
 -- Original snapshot holds the shared event lock until the end of this transaction.
 snapshot:=private.get_my_mzb_anniversary_2027_v1(p_before_slot);
 if snapshot->>'prize' is distinct from '10000' then return snapshot; end if;
 admin:=public.buklod_is_system_admin();
 if admin then
   snapshot:=snapshot || jsonb_build_object('has_participants',
     exists(select 1 from private.mzb_anniversary_2027_participants));
 end if;
 select * into notice from private.mzb_2027_prize_notice where singleton;
 if not found then return snapshot; end if;
 select * into mine from private.mzb_2027_prize_choice where user_id=auth.uid();
 details:=jsonb_build_object('version',notice.version,'original',notice.original,'proposed',notice.proposed,
   'applied',notice.applied_at is not null,'choice',mine.choice,'receipt',mine.receipt);
 if admin and notice.applied_at is null then
   details:=details || jsonb_build_object('unanimous',private.mzb_2027_prize_unanimous(notice.version));
 end if;
 if notice.applied_at is not null and
    (snapshot->>'joined'='false' or mine.choice in ('accept','join')) then
   snapshot:=snapshot || jsonb_build_object('prize',notice.proposed);
 end if;
 return snapshot || jsonb_build_object('prize_notice',details);
end $$;

-- The version pins the exact notice. The preceding receipt prevents delayed
-- retries on another device from undoing a later decision.
create function public.save_my_mzb_2027_prize_choice_v1(
 p_expected_actor uuid,p_action text,p_notice uuid,p_previous uuid)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='4s' as $$
declare
 actor uuid:=auth.uid();
 campaign private.mzb_anniversary_2027_control%rowtype;
 notice private.mzb_2027_prize_notice%rowtype;
 mine private.mzb_2027_prize_choice%rowtype;
 receipt_id uuid:=gen_random_uuid();
 replay boolean:=false;
 admin_action boolean:=p_action in ('propose','apply');
begin
 if actor is null or actor is distinct from p_expected_actor
    or (admin_action and public.buklod_is_system_admin() is not true) then
   raise exception 'Account or permission changed' using errcode='42501';
 end if;
 if current_setting('transaction_isolation')<>'read committed' then
   raise exception 'A fresh transaction is required' using errcode='25000';
 end if;
 if p_action is null or p_action not in ('propose','apply','accept','keep','withdraw','join') then
   raise exception 'Unknown prize decision' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(20270612,2027);
 select * into campaign from private.mzb_anniversary_2027_control where singleton for update;
 if not found or campaign.prize is distinct from '10000'
    or clock_timestamp()>=timestamptz '2027-06-12 00:00:00+08'
    or exists(select 1 from private.mzb_anniversary_2027_result)
    or not exists(select 1 from private.mzb_anniversary_2027_participants) then
   raise exception 'Prize review is unavailable for this event' using errcode='55000';
 end if;
 if admin_action and public.buklod_is_system_admin() is not true then
   raise exception 'System Admin only' using errcode='42501';
 end if;
 select * into notice from private.mzb_2027_prize_notice where singleton;
 if (admin_action and p_previous is not null)
   or (p_action='propose' and p_notice is not null)
   or (p_action<>'propose' and (notice.version is null or p_notice is distinct from notice.version))
   or (notice.version is not null and campaign.activated_at is distinct from notice.activation) then
   raise exception 'Refresh the current prize notice' using errcode='55000';
 end if;
 if p_action='propose' then
   if notice.version is null then
     insert into private.mzb_2027_prize_notice(original,proposed,activation,proposed_by)
       values(campaign.prize,'Infinix HOT 60i 5G',campaign.activated_at,actor) returning * into notice;
   elsif notice.proposed_by=actor then replay:=true;
   else raise exception 'Notice already exists' using errcode='55000';
   end if;
 elsif p_action='apply' then
   if notice.applied_by=actor then replay:=true;
   elsif notice.applied_at is not null or trim(campaign.authorization_reference) ~* '^no need'
      or not private.mzb_2027_prize_unanimous(notice.version) then
     raise exception 'Application requires verified clearance and every remaining entrant’s acceptance' using errcode='55000';
   else
     update private.mzb_2027_prize_notice set applied_at=clock_timestamp(),applied_by=actor where singleton;
   end if;
 else
   select * into mine from private.mzb_2027_prize_choice where user_id=actor;
   if public.buklod_is_system_admin() or private.mzb_2027_base_eligible_user(actor) is not true then
     raise exception 'Active eligible member only' using errcode='42501';
   end if;
   if mine.choice=p_action and mine.previous is not distinct from p_previous then
     replay:=true; receipt_id:=mine.receipt;
   elsif mine.receipt is distinct from p_previous or mine.choice='withdraw'
      or (notice.applied_at is not null) is distinct from (p_action='join') then
     raise exception 'Decision changed. Refresh the event.' using errcode='55000';
   else
     if p_action='join' then
       if exists(select 1 from private.mzb_anniversary_2027_participants where user_id=actor) then
         raise exception 'Already joined' using errcode='55000';
       end if;
       perform private.join_my_mzb_anniversary_2027_v1();
     elsif not exists(select 1 from private.mzb_anniversary_2027_participants where user_id=actor) then
       raise exception 'Existing participant only' using errcode='42501';
     end if;
     insert into private.mzb_2027_prize_choice(user_id,version,choice,receipt,previous)
       values(actor,notice.version,p_action,receipt_id,p_previous)
       on conflict(user_id) do update set choice=excluded.choice,receipt=excluded.receipt,
          previous=excluded.previous,decided_at=clock_timestamp();
   end if;
 end if;
 if admin_action then receipt_id:=notice.version; end if;
 if not replay then
   insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
    values(actor,'mzb_2027_prize_'||p_action,'mzb_anniversary','2027',
      jsonb_build_object('original_prize',notice.original,'proposed_prize',notice.proposed,
       'reason','Owner requested the phone model after participation began',
       'activated_by',campaign.activated_by,'activation_epoch',extract(epoch from notice.activation),
       'actor',actor,'notice',notice.version,'decision',p_action,'receipt',receipt_id,'previous',p_previous));
 end if;
 return jsonb_build_object('decision',p_action,'version',notice.version,'receipt',receipt_id,'idempotent_replay',replay);
end $$;
revoke all on function public.save_my_mzb_2027_prize_choice_v1(uuid,text,uuid,uuid),
 public.get_my_mzb_anniversary_2027_v1(bigint),public.join_my_mzb_anniversary_2027_v1()
 from public,anon,service_role;
grant execute on function public.save_my_mzb_2027_prize_choice_v1(uuid,text,uuid,uuid),
 public.get_my_mzb_anniversary_2027_v1(bigint),public.join_my_mzb_anniversary_2027_v1()
 to authenticated;
notify pgrst,'reload schema';
