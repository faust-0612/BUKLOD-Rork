-- STANDBY ONLY. Run after exact CCS schema + finance QA, not automatically.
-- Production evidence: canonical referral insert stores one_time_reward_centavos
-- and reports RETURNING row; qualification engine must be verified against this amount.
-- Fail closed until release operator explicitly enables the policy.
begin;
create table buklod_ccs_private.cash_activation (
 singleton boolean primary key default true check(singleton),
 referral_enabled boolean not null default false,
 activated_at timestamptz,
 check(not referral_enabled or activated_at is not null)
);
alter table buklod_ccs_private.cash_activation enable row level security;
revoke all on buklod_ccs_private.cash_activation from public,anon,authenticated;
insert into buklod_ccs_private.cash_activation(singleton) values(true);
create function buklod_ccs_private.coordinator_referral_rate() returns trigger
language plpgsql security definer set search_path='' as $$
declare referrer_user uuid; referred_user uuid; effective_at timestamptz;
begin
 select activated_at into effective_at from buklod_ccs_private.cash_activation where singleton and referral_enabled;
 if effective_at is null or now()<effective_at then return new; end if;
 if new.status is distinct from 'PENDING' or new.one_time_reward_centavos is distinct from 2000 or new.referrer_person_id=new.referred_person_id then return new; end if;
 select current_user_id into referrer_user from private.buklod_pf_persons where person_id=new.referrer_person_id and risk_status='CLEAR';
 select current_user_id into referred_user from private.buklod_pf_persons where person_id=new.referred_person_id and risk_status='CLEAR' and recreation_count=0 and created_at>=effective_at;
 if referrer_user is null or referred_user is null or referrer_user=referred_user or coalesce(public.buklod_is_official_system_admin(referrer_user),true) or coalesce(public.buklod_is_official_system_admin(referred_user),true) then return new; end if;
 if exists(select 1 from buklod_ccs_private.appointments a where a.holder=referrer_user and a.appointed_at<=now() and buklod_ccs_private.active_holder(referrer_user,a.id)) then
  new.one_time_reward_centavos:=3000;
  new.metadata:=coalesce(new.metadata,'{}'::jsonb)||jsonb_build_object('ccs_rate_version','CCS_30_V1');
 end if;
 return new;
end $$;
revoke all on function buklod_ccs_private.coordinator_referral_rate() from public,anon,authenticated;
create trigger ccs_coordinator_referral_rate before insert on private.buklod_pf_referrals
for each row execute function buklod_ccs_private.coordinator_referral_rate();
commit;
-- Activation intentionally absent. No UPDATE to existing referrals or global policy.
