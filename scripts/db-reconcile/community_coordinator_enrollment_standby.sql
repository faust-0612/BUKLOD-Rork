-- Standby automatic enrollment adapter; no scheduling or activation in this file.
-- Capture first AUTO_ADDRESS barangay membership, then reconcile once identity is linked.
begin;
alter table buklod_ccs_private.cash_activation add column territorial_enabled boolean not null default false;
alter table buklod_ccs_private.cash_activation add constraint ccs_territorial_activation_check check(not territorial_enabled or activated_at is not null);
create table buklod_ccs_private.signup_candidates (
 user_id uuid primary key references auth.users(id), barangay_id uuid not null references public.buklod_scopes(id),
 signup_at timestamptz not null, captured_at timestamptz not null default now(),
 status text not null default 'PENDING' check(status in ('PENDING','CREDITED','EXCLUDED','REVIEW')),
 reason text, checked_at timestamptz
);
create table buklod_ccs_private.signup_seats (
 user_id uuid not null references buklod_ccs_private.signup_candidates(user_id),
 appointment_id uuid not null references buklod_ccs_private.appointments(id),
 holder uuid not null references auth.users(id), scope_id uuid not null references public.buklod_scopes(id),
 level text not null, amount_centavos integer not null,
 primary key(user_id,level),
 check((level='BARANGAY' and amount_centavos=100) or (level='MUNICIPALITY_CITY' and amount_centavos=50) or (level='PROVINCE' and amount_centavos=30))
);
create index ccs_signup_candidates_pending on buklod_ccs_private.signup_candidates(checked_at,captured_at) where status='PENDING';
alter table buklod_ccs_private.signup_candidates enable row level security;
alter table buklod_ccs_private.signup_seats enable row level security;
revoke all on buklod_ccs_private.signup_candidates,buklod_ccs_private.signup_seats from public,anon,authenticated;
create function buklod_ccs_private.capture_signup_location() returns trigger
language plpgsql security definer set search_path='' as $$
declare effective_at timestamptz; signup timestamptz; town uuid; province uuid; inserted uuid; address_key text;
begin
 if new.membership_source is distinct from 'AUTO_ADDRESS' or new.membership_status is distinct from 'ACTIVE' then return new; end if;
 select activated_at into effective_at from buklod_ccs_private.cash_activation where singleton and territorial_enabled;
 if effective_at is null then return new; end if;
 select created_at into signup from auth.users where id=new.user_id;
 if signup is null or signup<effective_at or signup>now() or signup<now()-interval '7 days' then return new; end if;
 if coalesce(public.buklod_is_official_system_admin(new.user_id),true) then return new; end if;
 -- Reject scope-admin fabricated AUTO_ADDRESS rows for someone else.
 if auth.uid() is distinct from new.user_id then return new; end if;
 select 'barangay|'||public.buklod_normalize_geo_piece(a.country)||'|'||public.buklod_normalize_geo_piece(a.province)||'|'||public.buklod_normalize_geo_piece(a.city_municipality)||'|'||public.buklod_normalize_geo_piece(a.barangay) into address_key
 from public.buklod_user_addresses a where a.user_id=new.user_id and a.address_completed=true;
 if address_key is null then return new; end if;
 select parent_scope_id into town from public.buklod_scopes where id=new.scope_id and scope_type='LOCAL' and geo_level='BARANGAY' and geo_key=address_key;
 if town is null then return new; end if;
 select parent_scope_id into province from public.buklod_scopes where id=town and scope_type='LOCAL' and geo_level='MUNICIPALITY_CITY';
 if province is null or not exists(select 1 from public.buklod_scopes where id=province and scope_type='LOCAL' and geo_level='PROVINCE') then return new; end if;
 insert into buklod_ccs_private.signup_candidates(user_id,barangay_id,signup_at) values(new.user_id,new.scope_id,signup) on conflict(user_id) do nothing returning user_id into inserted;
 if inserted is null then return new; end if;
 insert into buklod_ccs_private.signup_seats(user_id,appointment_id,holder,scope_id,level,amount_centavos)
 select new.user_id,a.id,a.holder,a.scope_id,x.level,x.cents
 from (values(new.scope_id,'BARANGAY',100),(town,'MUNICIPALITY_CITY',50),(province,'PROVINCE',30)) x(scope_id,level,cents)
 join buklod_ccs_private.appointments a on a.scope_id=x.scope_id
 where a.appointed_at<=signup and a.expires_at>signup and a.holder<>new.user_id
 and not coalesce(public.buklod_is_official_system_admin(a.holder),true) and buklod_ccs_private.active_holder(a.holder,a.id);
 return new;
end $$;
revoke all on function buklod_ccs_private.capture_signup_location() from public,anon,authenticated;
create trigger ccs_capture_signup_location after insert or update of membership_status on public.buklod_scope_memberships
for each row execute function buklod_ccs_private.capture_signup_location();
-- Bounded private worker. Account confirmation and canonical identity are required.
-- No automatic payouts. Ambiguous/recreated/risk identities cannot generate credits.
create function buklod_ccs_private.process_signup_candidates(p_limit integer default 100) returns integer
language plpgsql security definer set search_path='' as $$
declare c buklod_ccs_private.signup_candidates%rowtype; identity_row record; n integer:=0; inserted uuid; identity_count integer;
begin
 if not exists(select 1 from buklod_ccs_private.cash_activation where singleton and territorial_enabled and activated_at<=now()) then return 0; end if;
 for c in select * from buklod_ccs_private.signup_candidates where status='PENDING' and (checked_at is null or checked_at<now()-interval '5 minutes')
 order by checked_at nulls first,captured_at limit greatest(1,least(coalesce(p_limit,100),500)) for update skip locked
 loop
  update buklod_ccs_private.signup_candidates set checked_at=now() where user_id=c.user_id;
  select count(*) into identity_count from private.buklod_pf_persons p where p.current_user_id=c.user_id;
  if identity_count=0 then
   if c.captured_at<now()-interval '30 days' then update buklod_ccs_private.signup_candidates set status='REVIEW',reason='IDENTITY_LINK_TIMEOUT' where user_id=c.user_id; end if;
   continue;
  end if;
  if identity_count<>1 then update buklod_ccs_private.signup_candidates set status='REVIEW',reason='MULTIPLE_CANONICAL_IDENTITIES' where user_id=c.user_id;continue;end if;
  select p.person_id,p.risk_status,p.recreation_count,p.created_at into identity_row
  from private.buklod_pf_persons p where p.current_user_id=c.user_id;
  if not found then continue; end if;
  if identity_row.risk_status is distinct from 'CLEAR' or identity_row.recreation_count is distinct from 0 or identity_row.created_at is null or identity_row.created_at<c.signup_at or coalesce(public.buklod_is_official_system_admin(c.user_id),true) then
   update buklod_ccs_private.signup_candidates set status='REVIEW',reason='IDENTITY_INELIGIBLE_OR_AMBIGUOUS' where user_id=c.user_id;continue;
  end if;
  if not exists(select 1 from auth.users u where u.id=c.user_id and (u.email_confirmed_at is not null or u.phone_confirmed_at is not null)) or not exists(select 1 from public.profiles p where p.id=c.user_id and p.is_active=true) then
   if c.captured_at<now()-interval '30 days' then update buklod_ccs_private.signup_candidates set status='REVIEW',reason='ACCOUNT_CONFIRMATION_TIMEOUT' where user_id=c.user_id;end if;
   continue;
  end if;
  inserted:=null;
  insert into buklod_ccs_private.territorial_enrollments(person_id,enrolled_user,barangay_id,verified_signup_at)
  values(identity_row.person_id,c.user_id,c.barangay_id,c.signup_at)
  on conflict(person_id) do nothing returning person_id into inserted;
  if inserted is null then
   update buklod_ccs_private.signup_candidates set status='EXCLUDED',reason='CANONICAL_PERSON_ALREADY_RECORDED' where user_id=c.user_id;continue;
  end if;
  insert into buklod_ccs_private.territorial_credits(person_id,appointment_id,holder,scope_id,level,amount_centavos)
  select inserted,s.appointment_id,s.holder,s.scope_id,s.level,s.amount_centavos from buklod_ccs_private.signup_seats s where s.user_id=c.user_id;
  update buklod_ccs_private.signup_candidates set status='CREDITED' where user_id=c.user_id;
  n:=n+1;
 end loop;
 return n;
end $$;
revoke all on function buklod_ccs_private.process_signup_candidates(integer) from public,anon,authenticated;
-- Aggregate-only operational status; no member identity, payment or flag mutation.
create function public.buklod_ccs_admin_enrollment_health_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) then raise exception 'Forbidden' using errcode='42501'; end if;
 return jsonb_build_object(
 'territorial_enabled',coalesce((select territorial_enabled from buklod_ccs_private.cash_activation where singleton),false),
 'referral_enabled',coalesce((select referral_enabled from buklod_ccs_private.cash_activation where singleton),false),
 'pending',(select count(*) from buklod_ccs_private.signup_candidates where status='PENDING'),
 'review',(select count(*) from buklod_ccs_private.signup_candidates where status='REVIEW'),
 'credited',(select count(*) from buklod_ccs_private.signup_candidates where status='CREDITED'),
 'excluded',(select count(*) from buklod_ccs_private.signup_candidates where status='EXCLUDED'));
end $$;
revoke all on function public.buklod_ccs_admin_enrollment_health_v1() from public,anon,authenticated;
grant execute on function public.buklod_ccs_admin_enrollment_health_v1() to authenticated;
-- Retry only after corrected evidence; worker repeats all qualification checks.
create function public.buklod_ccs_admin_retry_enrollment_v1(p_user uuid,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); n text:=btrim(p_reason);
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) or p_user is null or p_user=u then raise exception 'Forbidden' using errcode='42501';end if;
 if n is null or char_length(n) not between 10 and 2000 then raise exception 'Review reason required';end if;
 update buklod_ccs_private.signup_candidates set status='PENDING',checked_at=null,reason=null where user_id=p_user and status='REVIEW';
 if not found then raise exception 'Candidate not in review';end if;
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'ENROLLMENT_RETRY',p_user);
end $$;
revoke all on function public.buklod_ccs_admin_retry_enrollment_v1(uuid,text) from public,anon,authenticated;
grant execute on function public.buklod_ccs_admin_retry_enrollment_v1(uuid,text) to authenticated;
commit;
-- Production scheduler intentionally NOT installed; verify real registration and funding first.
