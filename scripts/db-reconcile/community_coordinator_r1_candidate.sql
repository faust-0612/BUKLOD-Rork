-- CCS R1 candidate; intentionally outside auto-applied migrations.
begin;
create schema if not exists buklod_ccs_private;
revoke all on schema buklod_ccs_private from public, anon, authenticated;
create table buklod_ccs_private.applications (
 id uuid primary key, applicant uuid not null references auth.users(id),
 scope_id uuid not null references public.buklod_scopes(id),
 statement text not null check (char_length(statement) between 10 and 2000),
 status text not null default 'PENDING' check(status in ('PENDING','APPROVED','DECLINED','WITHDRAWN')),
 created_at timestamptz not null default now(), decided_at timestamptz, decided_by uuid,
 decision_note text
);
create unique index ccs_one_pending_application on buklod_ccs_private.applications(applicant,scope_id) where status='PENDING';
create table buklod_ccs_private.appointments (
 id uuid primary key default gen_random_uuid(), application_id uuid unique not null references buklod_ccs_private.applications(id),
 holder uuid not null references auth.users(id), scope_id uuid not null references public.buklod_scopes(id),
 status text not null default 'ACTIVE' check(status in ('ACTIVE','LEAVE','RESIGNED','EXPIRED','REVOKED')),
 appointed_at timestamptz not null default now(), expires_at timestamptz not null,
 appointed_by uuid not null, check(expires_at>appointed_at)
);
create unique index ccs_one_seat on buklod_ccs_private.appointments(scope_id) where status in ('ACTIVE','LEAVE');
create unique index ccs_one_holder on buklod_ccs_private.appointments(holder) where status in ('ACTIVE','LEAVE');
create table buklod_ccs_private.cases (
 id uuid primary key, appointment_id uuid not null references buklod_ccs_private.appointments(id),
 owner_id uuid not null references auth.users(id),
 category text not null check(category in ('WELFARE','PROTECTION','LEAVE','SUPPORT','APPEAL','RESIGNATION')),
 message text not null check(char_length(message) between 10 and 4000),
 status text not null default 'OPEN' check(status in ('OPEN','RESOLVED','DECLINED')),
 created_at timestamptz not null default now(), reviewed_by uuid, reviewed_at timestamptz, resolution text
);
create index ccs_case_owner on buklod_ccs_private.cases(owner_id,created_at desc);
create index ccs_application_owner on buklod_ccs_private.applications(applicant,created_at desc);
create table buklod_ccs_private.audit (
 id bigint generated always as identity primary key, actor uuid not null, action text not null, record_id uuid not null, happened_at timestamptz not null default now()
);
alter table buklod_ccs_private.applications enable row level security;
alter table buklod_ccs_private.appointments enable row level security;
alter table buklod_ccs_private.cases enable row level security;
alter table buklod_ccs_private.audit enable row level security;
revoke all on all tables in schema buklod_ccs_private from public, anon, authenticated;
create function public.buklod_ccs_apply_v1(p_id uuid,p_scope uuid,p_statement text) returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); s text:=btrim(p_statement); existing buklod_ccs_private.applications%rowtype;
begin
 if u is null or p_id is null or s is null or char_length(s) not between 10 and 2000 then raise exception 'Invalid application' using errcode='22023'; end if;
 if not exists(select 1 from public.buklod_scopes where id=p_scope and scope_type='LOCAL' and geo_level in ('BARANGAY','MUNICIPALITY_CITY','PROVINCE','REGION')) then raise exception 'Invalid geographic scope' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ccs:'||u::text,0));
 select * into existing from buklod_ccs_private.applications where id=p_id;
 if found then
  if existing.applicant=u and existing.scope_id=p_scope and existing.statement=s then return p_id; end if;
  raise exception 'Request conflict' using errcode='23505';
 end if;
 if not exists(select 1 from public.buklod_scope_memberships where user_id=u and scope_id=p_scope and membership_status='ACTIVE') then raise exception 'Active location membership required' using errcode='42501'; end if;
 if (select count(*) from buklod_ccs_private.applications where applicant=u and created_at>now()-interval '1 day')>=5 then raise exception 'Daily application limit'; end if;
 insert into buklod_ccs_private.applications(id,applicant,scope_id,statement) values(p_id,u,p_scope,s);
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'APPLY',p_id);
 return p_id;
end $$;
create function public.buklod_ccs_decide_v1(p_id uuid,p_approve boolean,p_note text) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); a buklod_ccs_private.applications%rowtype; n text:=btrim(p_note);
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) then raise exception 'Forbidden' using errcode='42501'; end if;
 if p_approve is null or n is null or char_length(n) not between 5 and 2000 then raise exception 'Decision reason required'; end if;
 select * into a from buklod_ccs_private.applications where id=p_id for update;
 if not found or a.applicant=u then raise exception 'Forbidden' using errcode='42501'; end if;
 if a.status<>'PENDING' then raise exception 'Already decided'; end if;
 if p_approve then
  if not exists(select 1 from public.buklod_scopes where id=a.scope_id and scope_type='LOCAL' and geo_level in ('BARANGAY','MUNICIPALITY_CITY','PROVINCE','REGION')) then raise exception 'Invalid geographic scope'; end if;
  if not exists(select 1 from public.buklod_scope_memberships where user_id=a.applicant and scope_id=a.scope_id and membership_status='ACTIVE') then raise exception 'Active location membership required' using errcode='42501'; end if;
  update buklod_ccs_private.appointments set status='EXPIRED' where (holder=a.applicant or scope_id=a.scope_id) and status in ('ACTIVE','LEAVE') and expires_at<=now();
  insert into buklod_ccs_private.appointments(application_id,holder,scope_id,expires_at,appointed_by) values(a.id,a.applicant,a.scope_id,now()+interval '1 year',u);
 end if;
 update buklod_ccs_private.applications set status=case when p_approve then 'APPROVED' else 'DECLINED' end,decided_at=now(),decided_by=u,decision_note=n where id=a.id;
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,case when p_approve then 'APPROVE' else 'DECLINE' end,p_id);
end $$;
create function public.buklod_ccs_case_v1(p_id uuid,p_appointment uuid,p_category text,p_message text) returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); m text:=btrim(p_message); c buklod_ccs_private.cases%rowtype;
begin
 if u is null or p_id is null or m is null or char_length(m) not between 10 and 4000 or p_category is null or p_category not in ('WELFARE','PROTECTION','LEAVE','SUPPORT','APPEAL','RESIGNATION') then raise exception 'Invalid request'; end if;
 if not exists(select 1 from buklod_ccs_private.appointments a where a.id=p_appointment and a.holder=u and (p_category in ('APPEAL','PROTECTION','SUPPORT') or (a.status in ('ACTIVE','LEAVE') and a.expires_at>now()))) then raise exception 'Forbidden' using errcode='42501'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ccs:'||u::text,0));
 select * into c from buklod_ccs_private.cases where id=p_id;
 if found then
  if c.owner_id=u and c.appointment_id=p_appointment and c.category=p_category and c.message=m then return p_id; end if;
  raise exception 'Request conflict' using errcode='23505';
 end if;
 if (select count(*) from buklod_ccs_private.cases where owner_id=u and created_at>now()-interval '1 day')>=10 then raise exception 'Daily request limit'; end if;
 insert into buklod_ccs_private.cases(id,appointment_id,owner_id,category,message) values(p_id,p_appointment,u,p_category,m);
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'CASE_OPEN',p_id);
 return p_id;
end $$;
create function public.buklod_ccs_resolve_v1(p_id uuid,p_accept boolean,p_note text) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); c buklod_ccs_private.cases%rowtype; n text:=btrim(p_note);
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) then raise exception 'Forbidden' using errcode='42501'; end if;
 if p_accept is null or n is null or char_length(n) not between 5 and 2000 then raise exception 'Resolution required'; end if;
 select * into c from buklod_ccs_private.cases where id=p_id for update;
 if not found or c.owner_id=u then raise exception 'Forbidden' using errcode='42501'; end if;
 if c.status<>'OPEN' then raise exception 'Already reviewed'; end if;
 if c.category in ('PROTECTION','APPEAL') then raise exception 'Independent protection workflow required' using errcode='42501'; end if;
 if p_accept and c.category in ('LEAVE','RESIGNATION') then
  update buklod_ccs_private.appointments set status=case when c.category='LEAVE' then 'LEAVE' else 'RESIGNED' end where id=c.appointment_id and holder=c.owner_id and status in ('ACTIVE','LEAVE') and expires_at>now();
  if not found then raise exception 'Appointment no longer active'; end if;
 end if;
 update buklod_ccs_private.cases set status=case when p_accept then 'RESOLVED' else 'DECLINED' end,reviewed_by=u,reviewed_at=now(),resolution=n where id=p_id;
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,case when p_accept then 'CASE_RESOLVED' else 'CASE_DECLINED' end,p_id);
end $$;
create function public.buklod_ccs_home_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); admin boolean;
begin
 if u is null then raise exception 'Forbidden' using errcode='42501'; end if;
 admin:=coalesce(public.buklod_is_system_admin(),false);
 return jsonb_build_object('admin',admin,
 'applications',coalesce((select jsonb_agg(to_jsonb(x)) from (select a.id,a.scope_id,s.name as territory,a.status,a.created_at,a.decision_note,a.statement from buklod_ccs_private.applications a join public.buklod_scopes s on s.id=a.scope_id where a.applicant=u order by a.created_at desc limit 50)x),'[]'::jsonb),
 'appointments',coalesce((select jsonb_agg(to_jsonb(x)) from (select a.id,s.name as territory,s.geo_level,case when a.expires_at<=now() and a.status in ('ACTIVE','LEAVE') then 'EXPIRED' else a.status end as status,a.expires_at from buklod_ccs_private.appointments a join public.buklod_scopes s on s.id=a.scope_id where a.holder=u order by a.appointed_at desc limit 50)x),'[]'::jsonb),
 'cases',coalesce((select jsonb_agg(to_jsonb(x)) from (select id,category,status,created_at,resolution from buklod_ccs_private.cases where owner_id=u order by created_at desc limit 50)x),'[]'::jsonb),
 'review_applications',case when admin then coalesce((select jsonb_agg(to_jsonb(x)) from (select a.id,a.applicant,a.statement,s.name as territory,a.created_at from buklod_ccs_private.applications a join public.buklod_scopes s on s.id=a.scope_id where a.status='PENDING' and a.applicant<>u order by a.created_at limit 50)x),'[]'::jsonb) else '[]'::jsonb end,
 'review_cases',case when admin then coalesce((select jsonb_agg(to_jsonb(x)) from (select id,owner_id,category,message,created_at from buklod_ccs_private.cases where status='OPEN' and owner_id<>u and category not in ('PROTECTION','APPEAL') order by created_at limit 50)x),'[]'::jsonb) else '[]'::jsonb end);
end $$;
revoke all on function public.buklod_ccs_apply_v1(uuid,uuid,text),public.buklod_ccs_decide_v1(uuid,boolean,text),public.buklod_ccs_case_v1(uuid,uuid,text,text),public.buklod_ccs_resolve_v1(uuid,boolean,text),public.buklod_ccs_home_v1() from public,anon,authenticated;
grant execute on function public.buklod_ccs_apply_v1(uuid,uuid,text),public.buklod_ccs_decide_v1(uuid,boolean,text),public.buklod_ccs_case_v1(uuid,uuid,text,text),public.buklod_ccs_resolve_v1(uuid,boolean,text),public.buklod_ccs_home_v1() to authenticated;
-- Marketing-first: coordinator campaigns are independent of financial referral attribution.
create table buklod_ccs_private.campaigns (
 id uuid primary key, appointment_id uuid not null references buklod_ccs_private.appointments(id),
 owner_id uuid not null references auth.users(id), scope_id uuid not null references public.buklod_scopes(id),
 kind text not null check(kind in ('PROMOTION','ONBOARDING','PARTNERSHIP','COMMUNITY_EVENT','DIGITAL_CAMPAIGN')),
 title text not null check(char_length(title) between 5 and 120),
 plan text not null check(char_length(plan) between 10 and 2000),
 status text not null default 'PLANNED' check(status in ('PLANNED','SUBMITTED','VERIFIED','RETURNED','CANCELLED')),
 outcome text check(char_length(outcome)<=2000), review_note text,
 scheduled_at timestamptz, venue text check(char_length(venue)<=160), partnership_stage text check(partnership_stage in ('PROSPECT','CONTACTED','DISCUSSION','AGREED','CLOSED')),
 check(partnership_stage is null or kind='PARTNERSHIP'),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), reviewed_by uuid
);
create index ccs_campaign_owner on buklod_ccs_private.campaigns(owner_id,created_at desc);
create index ccs_campaign_review on buklod_ccs_private.campaigns(status,created_at);
alter table buklod_ccs_private.campaigns enable row level security;
revoke all on buklod_ccs_private.campaigns from public,anon,authenticated;
create function buklod_ccs_private.active_holder(p_holder uuid,p_appointment uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from buklod_ccs_private.appointments a join public.buklod_scope_memberships m on m.scope_id=a.scope_id and m.user_id=a.holder and m.membership_status='ACTIVE'
 where a.id=p_appointment and a.holder=p_holder and a.status='ACTIVE' and a.expires_at>now())
$$;
create function public.buklod_ccs_campaign_create_v1(p_id uuid,p_appointment uuid,p_kind text,p_title text,p_plan text) returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); t text:=btrim(p_title); p text:=btrim(p_plan); c buklod_ccs_private.campaigns%rowtype; s uuid;
begin
 if u is null or not buklod_ccs_private.active_holder(u,p_appointment) then raise exception 'Active appointment required' using errcode='42501'; end if;
 if p_id is null or p_kind is null or p_kind not in ('PROMOTION','ONBOARDING','PARTNERSHIP','COMMUNITY_EVENT','DIGITAL_CAMPAIGN') or t is null or char_length(t) not between 5 and 120 or p is null or char_length(p) not between 10 and 2000 then raise exception 'Invalid campaign'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ccs:'||u::text,0));
 select * into c from buklod_ccs_private.campaigns where id=p_id;
 if found then
  if c.owner_id=u and c.appointment_id=p_appointment and c.kind=p_kind and c.title=t and c.plan=p then return p_id; end if;
  raise exception 'Request conflict' using errcode='23505';
 end if;
 if (select count(*) from buklod_ccs_private.campaigns where owner_id=u and created_at>now()-interval '1 day')>=5 then raise exception 'Daily campaign limit'; end if;
 select scope_id into s from buklod_ccs_private.appointments where id=p_appointment;
 insert into buklod_ccs_private.campaigns(id,appointment_id,owner_id,scope_id,kind,title,plan) values(p_id,p_appointment,u,s,p_kind,t,p);
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'CAMPAIGN_CREATE',p_id);
 return p_id;
end $$;
create function public.buklod_ccs_campaign_submit_v1(p_id uuid,p_outcome text) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); c buklod_ccs_private.campaigns%rowtype; n text:=btrim(p_outcome);
begin
 select * into c from buklod_ccs_private.campaigns where id=p_id for update;
 if u is null or not found or c.owner_id<>u or not buklod_ccs_private.active_holder(u,c.appointment_id) then raise exception 'Forbidden' using errcode='42501'; end if;
 if n is null or char_length(n) not between 10 and 2000 then raise exception 'Outcome required'; end if;
 if c.status='SUBMITTED' and c.outcome=n then return; end if;
 if c.status not in ('PLANNED','RETURNED') then raise exception 'Campaign not editable'; end if;
 update buklod_ccs_private.campaigns set status='SUBMITTED',outcome=n,review_note=null,reviewed_by=null,updated_at=now() where id=p_id;
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'CAMPAIGN_SUBMIT',p_id);
end $$;
create function public.buklod_ccs_campaign_review_v1(p_id uuid,p_accept boolean,p_note text) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); c buklod_ccs_private.campaigns%rowtype; n text:=btrim(p_note);
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) then raise exception 'Forbidden' using errcode='42501'; end if;
 select * into c from buklod_ccs_private.campaigns where id=p_id for update;
 if not found or c.owner_id=u then raise exception 'Forbidden' using errcode='42501'; end if;
 if p_accept is null or n is null or char_length(n) not between 5 and 2000 or c.status<>'SUBMITTED' then raise exception 'Invalid review'; end if;
 update buklod_ccs_private.campaigns set status=case when p_accept then 'VERIFIED' else 'RETURNED' end,review_note=n,reviewed_by=u,updated_at=now() where id=p_id;
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'CAMPAIGN_REVIEW',p_id);
end $$;
create function public.buklod_ccs_campaigns_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); admin boolean;
begin
 if u is null then raise exception 'Forbidden' using errcode='42501'; end if;
 admin:=coalesce(public.buklod_is_system_admin(),false);
 return jsonb_build_object(
 'mine',coalesce((select jsonb_agg(to_jsonb(x)) from (select id,appointment_id,kind,title,plan,status,outcome,review_note,scheduled_at,venue,partnership_stage from buklod_ccs_private.campaigns where owner_id=u order by created_at desc limit 50)x),'[]'::jsonb),
 'review',case when admin then coalesce((select jsonb_agg(to_jsonb(x)) from (select c.id,c.kind,c.title,c.plan,c.outcome,c.scheduled_at,c.venue,c.partnership_stage,s.name as territory from buklod_ccs_private.campaigns c join public.buklod_scopes s on s.id=c.scope_id where c.status='SUBMITTED' and c.owner_id<>u order by c.created_at limit 50)x),'[]'::jsonb) else '[]'::jsonb end);
end $$;
revoke all on function buklod_ccs_private.active_holder(uuid,uuid) from public,anon,authenticated;
revoke all on function public.buklod_ccs_campaign_create_v1(uuid,uuid,text,text,text),public.buklod_ccs_campaign_submit_v1(uuid,text),public.buklod_ccs_campaign_review_v1(uuid,boolean,text),public.buklod_ccs_campaigns_v1() from public,anon,authenticated;
grant execute on function public.buklod_ccs_campaign_create_v1(uuid,uuid,text,text,text),public.buklod_ccs_campaign_submit_v1(uuid,text),public.buklod_ccs_campaign_review_v1(uuid,boolean,text),public.buklod_ccs_campaigns_v1() to authenticated;
-- Administrative marketing incentives. No AdMob, BP or QMP ledger mutations.
create table buklod_ccs_private.territorial_enrollments (
 person_id uuid primary key,
 enrolled_user uuid not null references auth.users(id),
 barangay_id uuid not null references public.buklod_scopes(id),
 verified_signup_at timestamptz not null,
 recorded_at timestamptz not null default now()
);
create table buklod_ccs_private.territorial_payments (
 id uuid primary key, holder uuid not null references auth.users(id),
 amount_centavos bigint not null check(amount_centavos>0),
 external_ref text unique not null check(char_length(external_ref) between 5 and 120),
 recorded_by uuid not null, recorded_at timestamptz not null default now()
);
-- Reserved manual settlement batches and evidence-backed funding records.
create table buklod_ccs_private.funding_receipts (
 id uuid primary key default gen_random_uuid(), amount_centavos bigint not null check(amount_centavos between 1 and 1000000000),
 funding_ref text unique not null check(char_length(funding_ref) between 5 and 120),
 recorded_by uuid not null, created_at timestamptz not null default now()
);
create table buklod_ccs_private.payout_reservations (
 id uuid primary key default gen_random_uuid(), holder uuid not null references auth.users(id),
 amount_centavos bigint not null check(amount_centavos>0), status text not null default 'OPEN' check(status in ('OPEN','PAID','CANCELLED')),
 prepared_by uuid not null, created_at timestamptz not null default now(), closed_at timestamptz, close_reason text
);
create unique index ccs_one_open_reservation on buklod_ccs_private.payout_reservations(holder) where status='OPEN';
alter table buklod_ccs_private.funding_receipts enable row level security;
alter table buklod_ccs_private.payout_reservations enable row level security;
revoke all on buklod_ccs_private.funding_receipts,buklod_ccs_private.payout_reservations from public,anon,authenticated;
create table buklod_ccs_private.territorial_credits (
 id uuid primary key default gen_random_uuid(),
 person_id uuid not null references buklod_ccs_private.territorial_enrollments(person_id),
 appointment_id uuid not null references buklod_ccs_private.appointments(id),
 holder uuid not null references auth.users(id), scope_id uuid not null references public.buklod_scopes(id),
 level text not null check(level in ('BARANGAY','MUNICIPALITY_CITY','PROVINCE')),
 amount_centavos integer not null,
 status text not null default 'ACCRUED' check(status in ('ACCRUED','RESERVED','PAID','VOID','PAID_REVIEW')),
 payment_id uuid references buklod_ccs_private.territorial_payments(id),
 reservation_id uuid references buklod_ccs_private.payout_reservations(id),
 created_at timestamptz not null default now(),
 unique(person_id,level),
 check((level='BARANGAY' and amount_centavos=100) or (level='MUNICIPALITY_CITY' and amount_centavos=50) or (level='PROVINCE' and amount_centavos=30))
);
create index ccs_territorial_holder on buklod_ccs_private.territorial_credits(holder,status);
alter table buklod_ccs_private.territorial_enrollments enable row level security;
alter table buklod_ccs_private.territorial_payments enable row level security;
alter table buklod_ccs_private.territorial_credits enable row level security;
revoke all on buklod_ccs_private.territorial_enrollments,buklod_ccs_private.territorial_payments,buklod_ccs_private.territorial_credits from public,anon,authenticated;
-- Only the future trusted verified-enrollment pipeline may invoke this private function.
-- Never grant to authenticated, anon or a client. Canonical person ID and first verified
-- signup timestamp must come from server reconciliation, not profile fields or GPS.
create function buklod_ccs_private.record_verified_enrollment(p_person uuid,p_user uuid,p_barangay uuid,p_signup timestamptz) returns integer
language plpgsql security definer set search_path='' as $$
declare b uuid; m uuid; p uuid; n integer; e buklod_ccs_private.territorial_enrollments%rowtype;
begin
 if p_person is null or p_user is null or p_signup is null or p_signup>now() or p_signup<now()-interval '7 days' then raise exception 'Invalid verified enrollment'; end if;
 select s.id,s.parent_scope_id into b,m from public.buklod_scopes s where s.id=p_barangay and s.scope_type='LOCAL' and s.geo_level='BARANGAY';
 select s.parent_scope_id into p from public.buklod_scopes s where s.id=m and s.scope_type='LOCAL' and s.geo_level='MUNICIPALITY_CITY';
 if b is null or m is null or p is null or not exists(select 1 from public.buklod_scopes s where s.id=p and s.scope_type='LOCAL' and s.geo_level='PROVINCE') then raise exception 'Unresolved geographic hierarchy'; end if;
 if not exists(select 1 from public.buklod_scope_memberships where user_id=p_user and scope_id=b and membership_status='ACTIVE') then raise exception 'Verified location membership required'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ccs-enroll:'||p_person::text,0));
 select * into e from buklod_ccs_private.territorial_enrollments where person_id=p_person;
 if found then
  if e.enrolled_user=p_user and e.barangay_id=b and e.verified_signup_at=p_signup then return 0; end if;
  raise exception 'Enrollment already recorded; review required';
 end if;
 insert into buklod_ccs_private.territorial_enrollments(person_id,enrolled_user,barangay_id,verified_signup_at) values(p_person,p_user,b,p_signup);
 insert into buklod_ccs_private.territorial_credits(person_id,appointment_id,holder,scope_id,level,amount_centavos)
 select p_person,a.id,a.holder,a.scope_id,x.level,x.cents
 from (values (b,'BARANGAY',100),(m,'MUNICIPALITY_CITY',50),(p,'PROVINCE',30)) x(scope_id,level,cents)
 join buklod_ccs_private.appointments a on a.scope_id=x.scope_id
 where a.status='ACTIVE' and a.appointed_at<=p_signup and a.expires_at>p_signup and a.holder<>p_user
 and buklod_ccs_private.active_holder(a.holder,a.id);
 get diagnostics n=row_count;
 return n;
end $$;
revoke all on function buklod_ccs_private.record_verified_enrollment(uuid,uuid,uuid,timestamptz) from public,anon,authenticated;
-- Record an already completed external transfer only; never initiates payment.
create function public.buklod_ccs_record_territorial_payment_v1(p_id uuid,p_holder uuid,p_credit_ids uuid[],p_amount_centavos bigint,p_external_ref text) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); ref text:=btrim(p_external_ref); n integer; cents bigint; existing buklod_ccs_private.territorial_payments%rowtype;
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) or p_holder is null or p_holder=u then raise exception 'Forbidden' using errcode='42501'; end if;
 if p_id is null or p_credit_ids is null or cardinality(p_credit_ids) not between 1 and 500 or p_amount_centavos is null or p_amount_centavos<=0 or ref is null or char_length(ref) not between 5 and 120 then raise exception 'Invalid payment'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ccs-territorial-funding',0));
 select * into existing from buklod_ccs_private.territorial_payments where id=p_id;
 if found then
  if existing.holder=p_holder and existing.amount_centavos=p_amount_centavos and existing.external_ref=ref and (select count(*) from buklod_ccs_private.territorial_credits where payment_id=p_id and id=any(p_credit_ids))=cardinality(p_credit_ids) and (select count(*) from buklod_ccs_private.territorial_credits where payment_id=p_id)=cardinality(p_credit_ids) then return; end if;
  raise exception 'Payment conflict';
 end if;
 if not exists(select 1 from buklod_ccs_private.payout_reservations where id=p_id and holder=p_holder and status='OPEN' and amount_centavos=p_amount_centavos) then raise exception 'Funded reservation required'; end if;
 if (select count(*) from buklod_ccs_private.territorial_credits where reservation_id=p_id and status='RESERVED')<>cardinality(p_credit_ids) then raise exception 'Incomplete reserved batch'; end if;
 select count(*),coalesce(sum(amount_centavos),0) into n,cents from
 (select id,amount_centavos from buklod_ccs_private.territorial_credits where id=any(p_credit_ids) and holder=p_holder and status='RESERVED' and reservation_id=p_id for update) locked;
 if n<>cardinality(p_credit_ids) or cents<>p_amount_centavos then raise exception 'Credit selection or amount mismatch'; end if;
 if exists(select 1 from buklod_ccs_private.welfare_assistance where settlement_ref=upper(btrim(p_external_ref))) then raise exception 'Payment reference already used for welfare';end if;
 insert into buklod_ccs_private.territorial_payments(id,holder,amount_centavos,external_ref,recorded_by) values(p_id,p_holder,p_amount_centavos,ref,u);
 update buklod_ccs_private.territorial_credits set status='PAID',payment_id=p_id where id=any(p_credit_ids);
 update buklod_ccs_private.payout_reservations set status='PAID',closed_at=now() where id=p_id;
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'TERRITORIAL_PAYMENT_RECORDED',p_id);
end $$;
create function public.buklod_ccs_territorial_balance_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null then raise exception 'Forbidden' using errcode='42501'; end if;
 return jsonb_build_object('accrued_centavos',coalesce((select sum(amount_centavos) from buklod_ccs_private.territorial_credits where holder=u and status='ACCRUED'),0),
 'reserved_centavos',coalesce((select sum(amount_centavos) from buklod_ccs_private.territorial_credits where holder=u and status='RESERVED'),0),
 'paid_centavos',coalesce((select sum(amount_centavos) from buklod_ccs_private.territorial_credits where holder=u and status='PAID'),0),
 'under_review_centavos',coalesce((select sum(amount_centavos) from buklod_ccs_private.territorial_credits where holder=u and status='PAID_REVIEW'),0));
end $$;
revoke all on function public.buklod_ccs_record_territorial_payment_v1(uuid,uuid,uuid[],bigint,text),public.buklod_ccs_territorial_balance_v1() from public,anon,authenticated;
grant execute on function public.buklod_ccs_record_territorial_payment_v1(uuid,uuid,uuid[],bigint,text),public.buklod_ccs_territorial_balance_v1() to authenticated;
-- Manual payout review: list bounded batches without exposing new-member identity.
create function public.buklod_ccs_admin_payout_queue_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) then raise exception 'Forbidden' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(to_jsonb(q)) from (
 select holder,count(*) as credit_count,sum(amount_centavos) as amount_centavos
 from buklod_ccs_private.territorial_credits where status in ('ACCRUED','RESERVED') and holder<>u
 group by holder order by holder limit 100) q),'[]'::jsonb);
end $$;
create function public.buklod_ccs_admin_payout_batch_v1(p_holder uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); batch uuid; ids uuid[]; cents bigint; funded bigint; spent bigint; held bigint;
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) or p_holder is null or p_holder=u then raise exception 'Forbidden' using errcode='42501'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ccs-territorial-funding',0));
 select id into batch from buklod_ccs_private.payout_reservations where holder=p_holder and status='OPEN';
 if batch is null then
  select array_agg(id order by created_at,id),coalesce(sum(amount_centavos),0) into ids,cents
  from (select id,amount_centavos,created_at from buklod_ccs_private.territorial_credits where holder=p_holder and status='ACCRUED' order by created_at,id limit 500 for update)x;
  if cents=0 then raise exception 'No available credits'; end if;
  select coalesce(sum(amount_centavos),0) into funded from buklod_ccs_private.funding_receipts;
  select coalesce(sum(amount_centavos),0) into spent from buklod_ccs_private.territorial_payments;
  select coalesce(sum(amount_centavos),0) into held from buklod_ccs_private.payout_reservations where status='OPEN';
  if cents>funded-spent-held then raise exception 'Insufficient recorded funding'; end if;
  insert into buklod_ccs_private.payout_reservations(holder,amount_centavos,prepared_by) values(p_holder,cents,u) returning id into batch;
  update buklod_ccs_private.territorial_credits set status='RESERVED',reservation_id=batch where id=any(ids);
  insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'PAYOUT_RESERVED',batch);
 end if;
 return (select jsonb_build_object('batch_id',batch,'credit_ids',coalesce(jsonb_agg(id order by created_at,id),'[]'::jsonb),'amount_centavos',coalesce(sum(amount_centavos),0),'credit_count',count(*))
 from buklod_ccs_private.territorial_credits where reservation_id=batch and status='RESERVED');
end $$;
create function public.buklod_ccs_admin_record_funding_v1(p_amount_centavos bigint,p_ref text) returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); f text:=upper(btrim(p_ref)); rec buklod_ccs_private.funding_receipts%rowtype;
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) then raise exception 'Forbidden' using errcode='42501'; end if;
 if p_amount_centavos is null or p_amount_centavos not between 1 and 1000000000 or f is null or char_length(f) not between 5 and 120 then raise exception 'Invalid funding evidence'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ccs-territorial-funding',0));
 select * into rec from buklod_ccs_private.funding_receipts where funding_ref=f;
 if found then
  if rec.amount_centavos=p_amount_centavos then return rec.id; end if;
  raise exception 'Funding reference conflict';
 end if;
 if exists(select 1 from buklod_ccs_private.welfare_funding where funding_ref=f) then raise exception 'Receipt already used for welfare funds';end if;
 insert into buklod_ccs_private.funding_receipts(amount_centavos,funding_ref,recorded_by) values(p_amount_centavos,f,u) returning * into rec;
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'FUNDING_RECORDED',rec.id);
 return rec.id;
end $$;
create function public.buklod_ccs_admin_funding_summary_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); f bigint; s bigint; h bigint;
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) then raise exception 'Forbidden' using errcode='42501'; end if;
 select coalesce(sum(amount_centavos),0) into f from buklod_ccs_private.funding_receipts;
 select coalesce(sum(amount_centavos),0) into s from buklod_ccs_private.territorial_payments;
 select coalesce(sum(amount_centavos),0) into h from buklod_ccs_private.payout_reservations where status='OPEN';
 return jsonb_build_object('recorded_centavos',f,'paid_centavos',s,'reserved_centavos',h,'available_centavos',f-s-h);
end $$;
create function public.buklod_ccs_admin_cancel_batch_v1(p_id uuid,p_reason text,p_confirm_no_transfer boolean) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); rec buklod_ccs_private.payout_reservations%rowtype; reason text:=btrim(p_reason);
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) or p_confirm_no_transfer is distinct from true or reason is null or char_length(reason) not between 10 and 1000 then raise exception 'Confirmation and reason required' using errcode='42501'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ccs-territorial-funding',0));
 select * into rec from buklod_ccs_private.payout_reservations where id=p_id for update;
 if not found or rec.holder=u then raise exception 'Forbidden' using errcode='42501'; end if;
 if rec.status='CANCELLED' then return; end if;
 if rec.status<>'OPEN' then raise exception 'Reservation already settled'; end if;
 update buklod_ccs_private.territorial_credits set status='ACCRUED',reservation_id=null where reservation_id=p_id and status='RESERVED';
 update buklod_ccs_private.payout_reservations set status='CANCELLED',closed_at=now(),close_reason=reason where id=p_id;
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'PAYOUT_RESERVATION_CANCELLED',p_id);
end $$;
revoke all on function public.buklod_ccs_admin_record_funding_v1(bigint,text),public.buklod_ccs_admin_funding_summary_v1(),public.buklod_ccs_admin_cancel_batch_v1(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.buklod_ccs_admin_record_funding_v1(bigint,text),public.buklod_ccs_admin_funding_summary_v1(),public.buklod_ccs_admin_cancel_batch_v1(uuid,text,boolean) to authenticated;
create function public.buklod_ccs_admin_void_credit_v1(p_id uuid,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); c buklod_ccs_private.territorial_credits%rowtype; reason text:=btrim(p_reason);
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) or reason is null or char_length(reason) not between 10 and 1000 then raise exception 'Forbidden or invalid reason' using errcode='42501'; end if;
 select * into c from buklod_ccs_private.territorial_credits where id=p_id for update;
 if not found or c.holder=u then raise exception 'Forbidden' using errcode='42501'; end if;
 if c.status in ('VOID','PAID_REVIEW') then return; end if;
 if c.status='RESERVED' then raise exception 'Reconcile the reserved batch before invalidation'; end if;
 update buklod_ccs_private.territorial_credits set status=case when c.status='PAID' then 'PAID_REVIEW' else 'VOID' end where id=p_id;
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'TERRITORIAL_CREDIT_INVALIDATED',p_id);
 insert into buklod_ccs_private.credit_review_notes(credit_id,actor,reason) values(p_id,u,reason);
end $$;
create table buklod_ccs_private.credit_review_notes (
 id bigint generated always as identity primary key,
 credit_id uuid not null references buklod_ccs_private.territorial_credits(id),
 actor uuid not null, reason text not null, created_at timestamptz not null default now()
);
alter table buklod_ccs_private.credit_review_notes enable row level security;
revoke all on buklod_ccs_private.credit_review_notes from public,anon,authenticated;
revoke all on function public.buklod_ccs_admin_payout_queue_v1(),public.buklod_ccs_admin_payout_batch_v1(uuid),public.buklod_ccs_admin_void_credit_v1(uuid,text) from public,anon,authenticated;
grant execute on function public.buklod_ccs_admin_payout_queue_v1(),public.buklod_ccs_admin_payout_batch_v1(uuid),public.buklod_ccs_admin_void_credit_v1(uuid,text) to authenticated;
-- Owner can view own completed manual payment records, without recipient PII.
create function public.buklod_ccs_my_payments_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null then raise exception 'Forbidden' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(to_jsonb(q)) from (select id,amount_centavos,external_ref,recorded_at from buklod_ccs_private.territorial_payments where holder=u order by recorded_at desc limit 50)q),'[]'::jsonb);
end $$;
revoke all on function public.buklod_ccs_my_payments_v1() from public,anon,authenticated;
grant execute on function public.buklod_ccs_my_payments_v1() to authenticated;
-- Voluntary exit and leave return do not depend on a supervisor approving resignation.
create function public.buklod_ccs_withdraw_application_v1(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); a buklod_ccs_private.applications%rowtype;
begin
 select * into a from buklod_ccs_private.applications where id=p_id for update;
 if u is null or not found or a.applicant<>u then raise exception 'Forbidden' using errcode='42501'; end if;
 if a.status='WITHDRAWN' then return; end if;
 if a.status<>'PENDING' then raise exception 'Application already decided'; end if;
 update buklod_ccs_private.applications set status='WITHDRAWN',decided_at=now(),decided_by=u,decision_note='Voluntarily withdrawn' where id=p_id;
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'APPLICATION_WITHDRAWN',p_id);
end $$;
create function public.buklod_ccs_self_status_v1(p_id uuid,p_action text,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); a buklod_ccs_private.appointments%rowtype; n text:=btrim(p_reason);
begin
 select * into a from buklod_ccs_private.appointments where id=p_id for update;
 if u is null or not found or a.holder<>u then raise exception 'Forbidden' using errcode='42501'; end if;
 if p_action is null or p_action not in ('RETURN','RESIGN') or n is null or char_length(n) not between 5 and 1000 then raise exception 'Invalid status request'; end if;
 if p_action='RESIGN' and a.status='RESIGNED' then return; end if;
 if p_action='RETURN' and a.status='ACTIVE' and a.expires_at>now() then return; end if;
 if a.status not in ('ACTIVE','LEAVE') or a.expires_at<=now() then raise exception 'Appointment no longer active'; end if;
 if p_action='RETURN' and (a.status<>'LEAVE' or not exists(select 1 from public.buklod_scope_memberships where user_id=u and scope_id=a.scope_id and membership_status='ACTIVE')) then raise exception 'Active location membership required'; end if;
 update buklod_ccs_private.appointments set status=case when p_action='RETURN' then 'ACTIVE' else 'RESIGNED' end where id=p_id;
 insert into buklod_ccs_private.appointment_status_notes(appointment_id,actor,action,reason) values(p_id,u,p_action,n);
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'SELF_'||p_action,p_id);
end $$;
create table buklod_ccs_private.appointment_status_notes (
 id bigint generated always as identity primary key, appointment_id uuid not null references buklod_ccs_private.appointments(id),
 actor uuid not null, action text not null, reason text not null, created_at timestamptz not null default now()
);
alter table buklod_ccs_private.appointment_status_notes enable row level security;
revoke all on buklod_ccs_private.appointment_status_notes from public,anon,authenticated;
revoke all on function public.buklod_ccs_withdraw_application_v1(uuid),public.buklod_ccs_self_status_v1(uuid,text,text) from public,anon,authenticated;
grant execute on function public.buklod_ccs_withdraw_application_v1(uuid),public.buklod_ccs_self_status_v1(uuid,text,text) to authenticated;
-- Aggregate marketing dashboard: no member identities or private welfare cases.
create function public.buklod_ccs_marketing_dashboard_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); administrator boolean;
begin
 if u is null then raise exception 'Forbidden' using errcode='42501'; end if;
 administrator:=coalesce(public.buklod_is_system_admin(),false);
 return (with recursive territory(id) as (
 select s.id from public.buklod_scopes s where s.scope_type='LOCAL' and (administrator or exists(select 1 from buklod_ccs_private.appointments a where a.holder=u and a.scope_id=s.id and buklod_ccs_private.active_holder(u,a.id)))
 union
 select s.id from public.buklod_scopes s join territory t on s.parent_scope_id=t.id where s.scope_type='LOCAL'
 ), coverage as (
 select s.geo_level,count(*) as total_scopes,count(*) filter(where exists(select 1 from buklod_ccs_private.appointments a where a.scope_id=s.id and buklod_ccs_private.active_holder(a.holder,a.id))) as active_seats
 from public.buklod_scopes s join territory t on t.id=s.id where s.geo_level in ('BARANGAY','MUNICIPALITY_CITY','PROVINCE','REGION') group by s.geo_level
 ), campaign_counts as (
 select c.status,count(*) as count from buklod_ccs_private.campaigns c join territory t on t.id=c.scope_id group by c.status
 )
 select jsonb_build_object('coverage',coalesce((select jsonb_agg(to_jsonb(coverage)) from coverage),'[]'::jsonb),
 'campaigns',coalesce((select jsonb_agg(to_jsonb(campaign_counts)) from campaign_counts),'[]'::jsonb)));
end $$;
revoke all on function public.buklod_ccs_marketing_dashboard_v1() from public,anon,authenticated;
grant execute on function public.buklod_ccs_marketing_dashboard_v1() to authenticated;
-- Marketing schedule and partnership tracking; no unsolicited outreach or personal contact collection.
create function public.buklod_ccs_campaign_schedule_v1(p_id uuid,p_at timestamptz,p_venue text) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); c buklod_ccs_private.campaigns%rowtype; v text:=nullif(btrim(p_venue),'');
begin
 select * into c from buklod_ccs_private.campaigns where id=p_id for update;
 if u is null or not found or c.owner_id<>u or not buklod_ccs_private.active_holder(u,c.appointment_id) then raise exception 'Forbidden' using errcode='42501'; end if;
 if c.status not in ('PLANNED','RETURNED') or p_at is null or p_at<now() or p_at>now()+interval '1 year' or char_length(v)>160 then raise exception 'Invalid schedule'; end if;
 if c.scheduled_at=p_at and c.venue is not distinct from v then return; end if;
 update buklod_ccs_private.campaigns set scheduled_at=p_at,venue=v,updated_at=now() where id=p_id;
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'CAMPAIGN_SCHEDULE',p_id);
end $$;
create function public.buklod_ccs_partnership_stage_v1(p_id uuid,p_stage text) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); c buklod_ccs_private.campaigns%rowtype;
begin
 select * into c from buklod_ccs_private.campaigns where id=p_id for update;
 if u is null or not found or c.owner_id<>u or not buklod_ccs_private.active_holder(u,c.appointment_id) then raise exception 'Forbidden' using errcode='42501'; end if;
 if c.kind<>'PARTNERSHIP' or c.status not in ('PLANNED','RETURNED') or p_stage is null or p_stage not in ('PROSPECT','CONTACTED','DISCUSSION','AGREED','CLOSED') then raise exception 'Invalid partnership stage'; end if;
 if c.partnership_stage=p_stage then return; end if;
 update buklod_ccs_private.campaigns set partnership_stage=p_stage,updated_at=now() where id=p_id;
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'PARTNERSHIP_STAGE',p_id);
end $$;
revoke all on function public.buklod_ccs_campaign_schedule_v1(uuid,timestamptz,text),public.buklod_ccs_partnership_stage_v1(uuid,text) from public,anon,authenticated;
grant execute on function public.buklod_ccs_campaign_schedule_v1(uuid,timestamptz,text),public.buklod_ccs_partnership_stage_v1(uuid,text) to authenticated;
-- Opt-in welfare check-ins: no penalty, rank or compensation changes.
create table buklod_ccs_private.welfare_preferences (
 holder uuid primary key references auth.users(id), enabled boolean not null default false,
 changed_at timestamptz not null default now(), last_checkin_at timestamptz
);
alter table buklod_ccs_private.welfare_preferences enable row level security;
revoke all on buklod_ccs_private.welfare_preferences from public,anon,authenticated;
create function public.buklod_ccs_welfare_preference_v1(p_enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or p_enabled is null or not exists(select 1 from buklod_ccs_private.appointments where holder=u) then raise exception 'Forbidden' using errcode='42501'; end if;
 insert into buklod_ccs_private.welfare_preferences(holder,enabled) values(u,p_enabled)
 on conflict(holder) do update set enabled=excluded.enabled,changed_at=case when buklod_ccs_private.welfare_preferences.enabled<>excluded.enabled then now() else buklod_ccs_private.welfare_preferences.changed_at end;
end $$;
create function public.buklod_ccs_welfare_checkin_v1() returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null then raise exception 'Forbidden' using errcode='42501'; end if;
 update buklod_ccs_private.welfare_preferences set last_checkin_at=now() where holder=u and enabled;
 if not found then raise exception 'Check-ins are not enabled'; end if;
end $$;
create function public.buklod_ccs_welfare_status_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); pref buklod_ccs_private.welfare_preferences%rowtype; days integer;
begin
 if u is null then raise exception 'Forbidden' using errcode='42501'; end if;
 select * into pref from buklod_ccs_private.welfare_preferences where holder=u;
 if not found or not pref.enabled then return jsonb_build_object('enabled',false,'due_days',0); end if;
 days:=greatest(0,floor(extract(epoch from now()-greatest(pref.changed_at,coalesce(pref.last_checkin_at,pref.changed_at)))/86400)::integer);
 return jsonb_build_object('enabled',true,'due_days',case when days>=14 then 14 when days>=7 then 7 else 0 end);
end $$;
revoke all on function public.buklod_ccs_welfare_preference_v1(boolean),public.buklod_ccs_welfare_checkin_v1(),public.buklod_ccs_welfare_status_v1() from public,anon,authenticated;
grant execute on function public.buklod_ccs_welfare_preference_v1(boolean),public.buklod_ccs_welfare_checkin_v1(),public.buklod_ccs_welfare_status_v1() to authenticated;
-- Consent-based, revocable BUKLOD credential. Not a government ID.
create table buklod_ccs_private.appointment_credentials (
 appointment_id uuid primary key references buklod_ccs_private.appointments(id),
 verification_code uuid unique not null default gen_random_uuid(),
 enabled boolean not null default true, issued_at timestamptz not null default now()
);
alter table buklod_ccs_private.appointment_credentials enable row level security;
revoke all on buklod_ccs_private.appointment_credentials from public,anon,authenticated;
create function public.buklod_ccs_issue_credential_v1(p_appointment uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); code uuid;
begin
 if u is null or not buklod_ccs_private.active_holder(u,p_appointment) then raise exception 'Active appointment required' using errcode='42501'; end if;
 perform 1 from buklod_ccs_private.appointments where id=p_appointment and holder=u for update;
 if not buklod_ccs_private.active_holder(u,p_appointment) then raise exception 'Appointment inactive'; end if;
 insert into buklod_ccs_private.appointment_credentials(appointment_id) values(p_appointment)
 on conflict(appointment_id) do update set enabled=true,verification_code=case when buklod_ccs_private.appointment_credentials.enabled then buklod_ccs_private.appointment_credentials.verification_code else gen_random_uuid() end,issued_at=case when buklod_ccs_private.appointment_credentials.enabled then buklod_ccs_private.appointment_credentials.issued_at else now() end
 returning verification_code into code;
 return code;
end $$;
create function public.buklod_ccs_revoke_credential_v1(p_appointment uuid) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or not exists(select 1 from buklod_ccs_private.appointments where id=p_appointment and holder=u) then raise exception 'Forbidden' using errcode='42501'; end if;
 perform 1 from buklod_ccs_private.appointments where id=p_appointment and holder=u for update;
 update buklod_ccs_private.appointment_credentials set enabled=false where appointment_id=p_appointment;
end $$;
create function public.buklod_ccs_verify_credential_v1(p_code uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); result jsonb;
begin
 if u is null then raise exception 'Sign in required' using errcode='42501'; end if;
 select jsonb_build_object('valid',true,'display_name',coalesce(nullif(btrim(p.full_name),''),'BUKLOD Coordinator'),'territory',s.name,'geo_level',s.geo_level,'expires_at',a.expires_at,'appointed_at',a.appointed_at,'issuer','BUKLOD','credential_type','COMMUNITY_COORDINATOR')
 into result from buklod_ccs_private.appointment_credentials c join buklod_ccs_private.appointments a on a.id=c.appointment_id
 join public.buklod_scopes s on s.id=a.scope_id join public.profiles p on p.id=a.holder
 where c.verification_code=p_code and c.enabled and p.is_active and buklod_ccs_private.active_holder(a.holder,a.id);
 return coalesce(result,jsonb_build_object('valid',false));
end $$;
revoke all on function public.buklod_ccs_issue_credential_v1(uuid),public.buklod_ccs_revoke_credential_v1(uuid),public.buklod_ccs_verify_credential_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_ccs_issue_credential_v1(uuid),public.buklod_ccs_revoke_credential_v1(uuid),public.buklod_ccs_verify_credential_v1(uuid) to authenticated;
-- Orientation completion is a local CCS learning record, never an Academy UC or award.
create table buklod_ccs_private.orientation_completion (
 holder uuid not null references auth.users(id), version text not null, completed_at timestamptz not null default now(),
 primary key(holder,version)
);
alter table buklod_ccs_private.orientation_completion enable row level security;
revoke all on buklod_ccs_private.orientation_completion from public,anon,authenticated;
create table buklod_ccs_private.orientation_attempts (
 holder uuid not null references auth.users(id), attempted_at timestamptz not null default now()
);
create index ccs_orientation_attempts_holder on buklod_ccs_private.orientation_attempts(holder,attempted_at);
alter table buklod_ccs_private.orientation_attempts enable row level security;
revoke all on buklod_ccs_private.orientation_attempts from public,anon,authenticated;
create function public.buklod_ccs_orientation_submit_v1(p_answers integer[]) returns boolean
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); passed boolean;
begin
 if u is null or not (exists(select 1 from buklod_ccs_private.applications where applicant=u and status in ('PENDING','APPROVED')) or exists(select 1 from buklod_ccs_private.appointments where holder=u)) then raise exception 'Applicant or coordinator required' using errcode='42501'; end if;
 if p_answers is null or cardinality(p_answers)<>4 or exists(select 1 from unnest(p_answers) a where a is null or a not between 0 and 2) then raise exception 'Four valid answers required'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ccs-orientation:'||u::text,0));
 if exists(select 1 from buklod_ccs_private.orientation_completion where holder=u and version='CCS-ORIENTATION-1') then return true; end if;
 if (select count(*) from buklod_ccs_private.orientation_attempts where holder=u and attempted_at>now()-interval '1 day')>=5 then raise exception 'Daily practice limit reached'; end if;
 insert into buklod_ccs_private.orientation_attempts(holder) values(u);
 passed:=p_answers=array[1,0,2,1];
 if passed then insert into buklod_ccs_private.orientation_completion(holder,version) values(u,'CCS-ORIENTATION-1') on conflict do nothing; end if;
 return passed;
end $$;
create function public.buklod_ccs_orientation_status_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); eligible boolean; completed timestamptz;
begin
 if u is null then raise exception 'Forbidden' using errcode='42501'; end if;
 eligible:=exists(select 1 from buklod_ccs_private.applications where applicant=u and status in ('PENDING','APPROVED')) or exists(select 1 from buklod_ccs_private.appointments where holder=u);
 select completed_at into completed from buklod_ccs_private.orientation_completion where holder=u and version='CCS-ORIENTATION-1';
 return jsonb_build_object('eligible',eligible,'completed',completed is not null,'completed_at',completed,'version','CCS-ORIENTATION-1');
end $$;
revoke all on function public.buklod_ccs_orientation_submit_v1(integer[]),public.buklod_ccs_orientation_status_v1() from public,anon,authenticated;
grant execute on function public.buklod_ccs_orientation_submit_v1(integer[]),public.buklod_ccs_orientation_status_v1() to authenticated;
-- Career recognition is distinct from geographic authority and financial entitlement.
create table buklod_ccs_private.career_ranks (
 holder uuid primary key references auth.users(id), rank text not null check(rank in ('SENIOR','EXECUTIVE','DISTINGUISHED')),
 reviewed_by uuid not null, reviewed_at timestamptz not null default now(), reason text not null
);
alter table buklod_ccs_private.career_ranks enable row level security;
revoke all on buklod_ccs_private.career_ranks from public,anon,authenticated;
create table buklod_ccs_private.career_rank_events (
 id uuid primary key, holder uuid not null references auth.users(id), rank text not null,
 reviewer uuid not null, reason text not null, created_at timestamptz not null default now()
);
alter table buklod_ccs_private.career_rank_events enable row level security;
revoke all on buklod_ccs_private.career_rank_events from public,anon,authenticated;
create function public.buklod_ccs_career_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); rank_name text; completed boolean; appointed boolean;
begin
 if u is null then raise exception 'Forbidden' using errcode='42501'; end if;
 appointed:=exists(select 1 from buklod_ccs_private.appointments where holder=u and status in ('ACTIVE','LEAVE') and expires_at>now());
 completed:=exists(select 1 from buklod_ccs_private.orientation_completion where holder=u and version='CCS-ORIENTATION-1');
 select rank into rank_name from buklod_ccs_private.career_ranks where holder=u;
 return jsonb_build_object('rank',case when appointed and completed then coalesce(rank_name,'ACCREDITED') when appointed or exists(select 1 from buklod_ccs_private.applications where applicant=u and status='PENDING') then 'CANDIDATE' else null end,
 'orientation_completed',completed,'verified_campaigns',(select count(*) from buklod_ccs_private.campaigns where owner_id=u and status='VERIFIED'),
 'history',coalesce((select jsonb_agg(to_jsonb(x)) from (select rank,reason,created_at from buklod_ccs_private.career_rank_events where holder=u order by created_at desc limit 20)x),'[]'::jsonb));
end $$;
create function public.buklod_ccs_admin_career_queue_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) then raise exception 'Forbidden' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(to_jsonb(x)) from (
 select a.holder,s.name as territory,coalesce(r.rank,'ACCREDITED') as rank,
 (select count(*) from buklod_ccs_private.campaigns c where c.owner_id=a.holder and c.status='VERIFIED') as verified_campaigns
 from buklod_ccs_private.appointments a join public.buklod_scopes s on s.id=a.scope_id
 join buklod_ccs_private.orientation_completion o on o.holder=a.holder and o.version='CCS-ORIENTATION-1'
 left join buklod_ccs_private.career_ranks r on r.holder=a.holder
 where a.holder<>u and buklod_ccs_private.active_holder(a.holder,a.id) order by a.appointed_at,a.id limit 100)x),'[]'::jsonb);
end $$;
create function public.buklod_ccs_admin_promote_v1(p_id uuid,p_holder uuid,p_rank text,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); old_rank text; reason text:=btrim(p_reason); prior buklod_ccs_private.career_rank_events%rowtype;
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) or p_holder is null or p_holder=u then raise exception 'Forbidden' using errcode='42501'; end if;
 if p_id is null or p_rank is null or p_rank not in ('SENIOR','EXECUTIVE','DISTINGUISHED') or reason is null or char_length(reason) not between 20 and 2000 then raise exception 'Invalid promotion evidence'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ccs-rank:'||p_holder::text,0));
 select * into prior from buklod_ccs_private.career_rank_events where id=p_id;
 if found then
  if prior.holder=p_holder and prior.rank=p_rank and prior.reason=reason and prior.reviewer=u then return; end if;
  raise exception 'Request conflict';
 end if;
 if not exists(select 1 from buklod_ccs_private.appointments a where a.holder=p_holder and buklod_ccs_private.active_holder(p_holder,a.id))
 or not exists(select 1 from buklod_ccs_private.orientation_completion where holder=p_holder and version='CCS-ORIENTATION-1')
 or not exists(select 1 from buklod_ccs_private.campaigns where owner_id=p_holder and status='VERIFIED') then raise exception 'Verified orientation and service required'; end if;
 select rank into old_rank from buklod_ccs_private.career_ranks where holder=p_holder;
 if (coalesce(old_rank,'ACCREDITED'),p_rank) not in (('ACCREDITED','SENIOR'),('SENIOR','EXECUTIVE'),('EXECUTIVE','DISTINGUISHED')) then raise exception 'Sequential progression required'; end if;
 insert into buklod_ccs_private.career_ranks(holder,rank,reviewed_by,reason) values(p_holder,p_rank,u,reason)
 on conflict(holder) do update set rank=excluded.rank,reviewed_by=u,reviewed_at=now(),reason=excluded.reason;
 insert into buklod_ccs_private.career_rank_events(id,holder,rank,reviewer,reason) values(p_id,p_holder,p_rank,u,reason);
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'CAREER_PROMOTION',p_id);
end $$;
revoke all on function public.buklod_ccs_career_v1(),public.buklod_ccs_admin_career_queue_v1(),public.buklod_ccs_admin_promote_v1(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.buklod_ccs_career_v1(),public.buklod_ccs_admin_career_queue_v1(),public.buklod_ccs_admin_promote_v1(uuid,uuid,text,text) to authenticated;
-- Coordinator office bulletin: central administration to appointed coordinators only.
-- No new general Connect thread privileges, no access to member private messages.
create table buklod_ccs_private.office_bulletins (
 id uuid primary key, author uuid not null references auth.users(id), scope_id uuid references public.buklod_scopes(id),
 title text not null check(char_length(title) between 5 and 120), body text not null check(char_length(body) between 10 and 2000),
 created_at timestamptz not null default now(), expires_at timestamptz not null
);
create table buklod_ccs_private.office_receipts (
 bulletin_id uuid not null references buklod_ccs_private.office_bulletins(id), holder uuid not null references auth.users(id),
 read_at timestamptz not null default now(), primary key(bulletin_id,holder)
);
alter table buklod_ccs_private.office_bulletins enable row level security;
alter table buklod_ccs_private.office_receipts enable row level security;
revoke all on buklod_ccs_private.office_bulletins,buklod_ccs_private.office_receipts from public,anon,authenticated;
create function buklod_ccs_private.office_visible(p_holder uuid,p_scope uuid) returns boolean
language sql stable security definer set search_path='' as $$
 with recursive ancestry(id) as (
 select a.scope_id from buklod_ccs_private.appointments a where a.holder=p_holder and buklod_ccs_private.active_holder(p_holder,a.id)
 union
 select s.parent_scope_id from public.buklod_scopes s join ancestry x on x.id=s.id where s.scope_type='LOCAL' and s.parent_scope_id is not null
 )
 select exists(select 1 from ancestry where p_scope is null or id=p_scope)
$$;
revoke all on function buklod_ccs_private.office_visible(uuid,uuid) from public,anon,authenticated;
create function public.buklod_ccs_office_publish_v1(p_id uuid,p_scope uuid,p_title text,p_body text,p_expires timestamptz) returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); t text:=btrim(p_title); b text:=btrim(p_body); prior buklod_ccs_private.office_bulletins%rowtype;
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) then raise exception 'Forbidden' using errcode='42501'; end if;
 if p_id is null or t is null or char_length(t) not between 5 and 120 or b is null or char_length(b) not between 10 and 2000 or p_expires is null or p_expires<=now() or p_expires>now()+interval '90 days' then raise exception 'Invalid bulletin'; end if;
 if p_scope is not null and not exists(select 1 from public.buklod_scopes where id=p_scope and scope_type='LOCAL') then raise exception 'Invalid territory'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ccs-office:'||u::text,0));
 select * into prior from buklod_ccs_private.office_bulletins where id=p_id;
 if found then
  if prior.author=u and prior.scope_id is not distinct from p_scope and prior.title=t and prior.body=b and prior.expires_at=p_expires then return p_id; end if;
  raise exception 'Request conflict';
 end if;
 if (select count(*) from buklod_ccs_private.office_bulletins where author=u and created_at>now()-interval '1 day')>=10 then raise exception 'Daily bulletin limit'; end if;
 insert into buklod_ccs_private.office_bulletins(id,author,scope_id,title,body,expires_at) values(p_id,u,p_scope,t,b,p_expires);
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'OFFICE_PUBLISH',p_id);
 return p_id;
end $$;
create function public.buklod_ccs_office_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); administrator boolean;
begin
 if u is null then raise exception 'Forbidden' using errcode='42501'; end if;
 administrator:=coalesce(public.buklod_is_system_admin(),false);
 return coalesce((select jsonb_agg(to_jsonb(x)) from (
 select b.id,b.title,b.body,b.created_at,b.expires_at,coalesce(s.name,'All coordinators') as territory,
 exists(select 1 from buklod_ccs_private.office_receipts r where r.bulletin_id=b.id and r.holder=u) as read,
 case when administrator then (select count(*) from buklod_ccs_private.office_receipts r where r.bulletin_id=b.id) else null end as read_count
 from buklod_ccs_private.office_bulletins b left join public.buklod_scopes s on s.id=b.scope_id
 where b.expires_at>now() and (administrator or buklod_ccs_private.office_visible(u,b.scope_id))
 order by b.created_at desc,b.id limit 50)x),'[]'::jsonb);
end $$;
create function public.buklod_ccs_office_read_v1(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or not exists(select 1 from buklod_ccs_private.office_bulletins b where b.id=p_id and b.expires_at>now() and buklod_ccs_private.office_visible(u,b.scope_id)) then raise exception 'Forbidden' using errcode='42501'; end if;
 insert into buklod_ccs_private.office_receipts(bulletin_id,holder) values(p_id,u) on conflict do nothing;
end $$;
revoke all on function public.buklod_ccs_office_publish_v1(uuid,uuid,text,text,timestamptz),public.buklod_ccs_office_v1(),public.buklod_ccs_office_read_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_ccs_office_publish_v1(uuid,uuid,text,text,timestamptz),public.buklod_ccs_office_v1(),public.buklod_ccs_office_read_v1(uuid) to authenticated;
-- Owner-only appointment record; no fabricated official signature.
create function public.buklod_ccs_appointment_record_v1(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); rec jsonb;
begin
 if u is null then raise exception 'Forbidden' using errcode='42501'; end if;
 select jsonb_build_object('appointment_id',a.id,'name',coalesce(p.full_name,'BUKLOD Coordinator'),'territory',s.name,'geo_level',s.geo_level,'appointed_at',a.appointed_at,'expires_at',a.expires_at,'status',case when a.expires_at<=now() and a.status in ('ACTIVE','LEAVE') then 'EXPIRED' else a.status end)
 into rec from buklod_ccs_private.appointments a join public.buklod_scopes s on s.id=a.scope_id left join public.profiles p on p.id=a.holder where a.id=p_id and a.holder=u;
 if rec is null then raise exception 'Forbidden' using errcode='42501'; end if;
 return rec;
end $$;
revoke all on function public.buklod_ccs_appointment_record_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_ccs_appointment_record_v1(uuid) to authenticated;
-- Independent protection review: explicit, limited delegation, no system-admin grant.
create table buklod_ccs_private.protection_reviewers (
 user_id uuid primary key references auth.users(id), enabled boolean not null default true,
 appointed_by uuid not null, updated_at timestamptz not null default now()
);
create table buklod_ccs_private.protection_assignments (
 case_id uuid primary key references buklod_ccs_private.cases(id), reviewer uuid not null references auth.users(id),
 assigned_by uuid not null, assigned_at timestamptz not null default now()
);
create table buklod_ccs_private.protection_recusals (
 case_id uuid not null references buklod_ccs_private.cases(id), reviewer uuid not null references auth.users(id),
 requested_by uuid not null, created_at timestamptz not null default now(), primary key(case_id,reviewer)
);
alter table buklod_ccs_private.protection_reviewers enable row level security;
alter table buklod_ccs_private.protection_assignments enable row level security;
alter table buklod_ccs_private.protection_recusals enable row level security;
revoke all on buklod_ccs_private.protection_reviewers,buklod_ccs_private.protection_assignments,buklod_ccs_private.protection_recusals from public,anon,authenticated;
create function public.buklod_ccs_protection_reviewer_v1(p_reviewer uuid,p_enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) or p_reviewer is null or p_reviewer=u or p_enabled is null then raise exception 'Forbidden' using errcode='42501'; end if;
 if not exists(select 1 from public.profiles where id=p_reviewer and is_active) then raise exception 'Active account required'; end if;
 insert into buklod_ccs_private.protection_reviewers(user_id,enabled,appointed_by) values(p_reviewer,p_enabled,u)
 on conflict(user_id) do update set enabled=excluded.enabled,appointed_by=u,updated_at=now();
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,case when p_enabled then 'PROTECTION_REVIEWER_ENABLED' else 'PROTECTION_REVIEWER_DISABLED' end,p_reviewer);
end $$;
create function public.buklod_ccs_protection_assign_v1(p_case uuid,p_reviewer uuid) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); c buklod_ccs_private.cases%rowtype;
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) or p_reviewer is null or p_reviewer=u then raise exception 'Forbidden' using errcode='42501'; end if;
 select * into c from buklod_ccs_private.cases where id=p_case for update;
 if not found or c.category not in ('PROTECTION','APPEAL') or c.status<>'OPEN' or c.owner_id in (u,p_reviewer) then raise exception 'Invalid assignment'; end if;
 if not exists(select 1 from buklod_ccs_private.protection_reviewers r join public.profiles p on p.id=r.user_id where r.user_id=p_reviewer and r.enabled and p.is_active) or exists(select 1 from buklod_ccs_private.protection_recusals where case_id=p_case and reviewer=p_reviewer) then raise exception 'Independent eligible reviewer required'; end if;
 insert into buklod_ccs_private.protection_assignments(case_id,reviewer,assigned_by) values(p_case,p_reviewer,u)
 on conflict(case_id) do update set reviewer=excluded.reviewer,assigned_by=u,assigned_at=now();
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'PROTECTION_ASSIGNED',p_case);
end $$;
create function public.buklod_ccs_protection_recuse_v1(p_case uuid) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); c buklod_ccs_private.cases%rowtype; assigned uuid;
begin
 select * into c from buklod_ccs_private.cases where id=p_case for update;
 if u is null or not found or c.status<>'OPEN' or c.category not in ('PROTECTION','APPEAL') then raise exception 'Forbidden' using errcode='42501'; end if;
 select reviewer into assigned from buklod_ccs_private.protection_assignments where case_id=p_case;
 if assigned is null or (u<>c.owner_id and u<>assigned) then raise exception 'Forbidden' using errcode='42501'; end if;
 insert into buklod_ccs_private.protection_recusals(case_id,reviewer,requested_by) values(p_case,assigned,u) on conflict do nothing;
 delete from buklod_ccs_private.protection_assignments where case_id=p_case;
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'PROTECTION_RECUSAL',p_case);
end $$;
create function public.buklod_ccs_protection_resolve_v1(p_case uuid,p_accept boolean,p_note text) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); c buklod_ccs_private.cases%rowtype; n text:=btrim(p_note);
begin
 select * into c from buklod_ccs_private.cases where id=p_case for update;
 if u is null or not found or c.owner_id=u or c.category not in ('PROTECTION','APPEAL') or c.status<>'OPEN' then raise exception 'Forbidden' using errcode='42501'; end if;
 if not exists(select 1 from buklod_ccs_private.protection_assignments a join buklod_ccs_private.protection_reviewers r on r.user_id=a.reviewer join public.profiles p on p.id=r.user_id where a.case_id=p_case and a.reviewer=u and r.enabled and p.is_active) then raise exception 'Assigned independent reviewer required' using errcode='42501'; end if;
 if p_accept is null or n is null or char_length(n) not between 10 and 2000 then raise exception 'Resolution reason required'; end if;
 update buklod_ccs_private.cases set status=case when p_accept then 'RESOLVED' else 'DECLINED' end,reviewed_by=u,reviewed_at=now(),resolution=n where id=p_case;
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'PROTECTION_DECISION',p_case);
end $$;
create function public.buklod_ccs_protection_hub_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); administrator boolean;
begin
 if u is null then raise exception 'Forbidden' using errcode='42501'; end if;
 administrator:=coalesce(public.buklod_is_system_admin(),false);
 return jsonb_build_object(
 'mine',coalesce((select jsonb_agg(to_jsonb(x)) from (select c.id,c.category,c.message,c.status,c.resolution,c.created_at,exists(select 1 from buklod_ccs_private.protection_assignments a where a.case_id=c.id) as assigned from buklod_ccs_private.cases c where c.owner_id=u and c.category in ('PROTECTION','APPEAL') order by c.created_at desc limit 50)x),'[]'::jsonb),
 'assigned',coalesce((select jsonb_agg(to_jsonb(x)) from (select c.id,c.category,c.message,c.created_at from buklod_ccs_private.cases c join buklod_ccs_private.protection_assignments a on a.case_id=c.id join buklod_ccs_private.protection_reviewers r on r.user_id=a.reviewer join public.profiles p on p.id=r.user_id where a.reviewer=u and r.enabled and p.is_active and c.owner_id<>u and c.status='OPEN' order by c.created_at limit 50)x),'[]'::jsonb),
 'queue',case when administrator then coalesce((select jsonb_agg(to_jsonb(x)) from (select c.id,c.category,c.created_at,a.reviewer from buklod_ccs_private.cases c left join buklod_ccs_private.protection_assignments a on a.case_id=c.id where c.owner_id<>u and c.category in ('PROTECTION','APPEAL') and c.status='OPEN' order by c.created_at limit 100)x),'[]'::jsonb) else '[]'::jsonb end,
 'reviewers',case when administrator then coalesce((select jsonb_agg(to_jsonb(x)) from (select r.user_id,r.enabled from buklod_ccs_private.protection_reviewers r order by r.updated_at desc limit 100)x),'[]'::jsonb) else '[]'::jsonb end);
end $$;
revoke all on function public.buklod_ccs_protection_reviewer_v1(uuid,boolean),public.buklod_ccs_protection_assign_v1(uuid,uuid),public.buklod_ccs_protection_recuse_v1(uuid),public.buklod_ccs_protection_resolve_v1(uuid,boolean,text),public.buklod_ccs_protection_hub_v1() from public,anon,authenticated;
grant execute on function public.buklod_ccs_protection_reviewer_v1(uuid,boolean),public.buklod_ccs_protection_assign_v1(uuid,uuid),public.buklod_ccs_protection_recuse_v1(uuid),public.buklod_ccs_protection_resolve_v1(uuid,boolean,text),public.buklod_ccs_protection_hub_v1() to authenticated;
-- Versioned acknowledgement is informational, not a waiver of rights.
create table buklod_ccs_private.rights_acknowledgements (
 holder uuid not null references auth.users(id), version text not null, acknowledged_at timestamptz not null default now(), primary key(holder,version)
);
alter table buklod_ccs_private.rights_acknowledgements enable row level security;
revoke all on buklod_ccs_private.rights_acknowledgements from public,anon,authenticated;
create function public.buklod_ccs_acknowledge_rights_v1() returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or not exists(select 1 from buklod_ccs_private.appointments where holder=u) then raise exception 'Appointment required'; end if;
 insert into buklod_ccs_private.rights_acknowledgements(holder,version) values(u,'CCS-RIGHTS-1') on conflict do nothing;
end $$;
create function public.buklod_ccs_rights_status_v1() returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(select 1 from buklod_ccs_private.rights_acknowledgements where holder=auth.uid() and version='CCS-RIGHTS-1')
$$;
revoke all on function public.buklod_ccs_acknowledge_rights_v1(),public.buklod_ccs_rights_status_v1() from public,anon,authenticated;
grant execute on function public.buklod_ccs_acknowledge_rights_v1(),public.buklod_ccs_rights_status_v1() to authenticated;
-- Campaign volunteers join only by their own consent. No personal contact data or cash effects.
create table buklod_ccs_private.volunteer_invites (
 campaign_id uuid primary key references buklod_ccs_private.campaigns(id),
 code uuid unique not null default gen_random_uuid(), enabled boolean not null default true,
 expires_at timestamptz not null, updated_at timestamptz not null default now()
);
create table buklod_ccs_private.volunteers (
 campaign_id uuid not null references buklod_ccs_private.campaigns(id),
 volunteer uuid not null references auth.users(id), role text not null check(role in ('WELCOME','DEMO','PARTNERSHIP','EVENT_SUPPORT','DIGITAL_OUTREACH')),
 joined_at timestamptz not null default now(), status text not null default 'JOINED' check(status in ('JOINED','LEFT')),
 consent_version text not null, primary key(campaign_id,volunteer)
);
alter table buklod_ccs_private.volunteer_invites enable row level security;
alter table buklod_ccs_private.volunteers enable row level security;
revoke all on buklod_ccs_private.volunteer_invites,buklod_ccs_private.volunteers from public,anon,authenticated;
create function public.buklod_ccs_volunteer_invite_v1(p_campaign uuid,p_enabled boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); c buklod_ccs_private.campaigns%rowtype; token uuid;
begin
 select * into c from buklod_ccs_private.campaigns where id=p_campaign for update;
 if u is null or not found or c.owner_id<>u or not buklod_ccs_private.active_holder(u,c.appointment_id) or p_enabled is null then raise exception 'Forbidden' using errcode='42501'; end if;
 if not p_enabled then update buklod_ccs_private.volunteer_invites set enabled=false,updated_at=now() where campaign_id=p_campaign;return null; end if;
 if c.status not in ('PLANNED','RETURNED') then raise exception 'Campaign not open'; end if;
 insert into buklod_ccs_private.volunteer_invites(campaign_id,expires_at) values(p_campaign,now()+interval '30 days')
 on conflict(campaign_id) do update set code=case when buklod_ccs_private.volunteer_invites.enabled and buklod_ccs_private.volunteer_invites.expires_at>now() then buklod_ccs_private.volunteer_invites.code else gen_random_uuid() end,
 enabled=true,expires_at=case when buklod_ccs_private.volunteer_invites.enabled and buklod_ccs_private.volunteer_invites.expires_at>now() then buklod_ccs_private.volunteer_invites.expires_at else now()+interval '30 days' end,updated_at=now()
 returning code into token;
 return token;
end $$;
create function public.buklod_ccs_volunteer_preview_v1(p_code uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); rec jsonb;
begin
 if u is null then raise exception 'Sign in required' using errcode='42501'; end if;
 select jsonb_build_object('available',true,'title',c.title,'kind',c.kind,'territory',s.name,'scheduled_at',c.scheduled_at,'venue',c.venue)
 into rec from buklod_ccs_private.volunteer_invites i join buklod_ccs_private.campaigns c on c.id=i.campaign_id join public.buklod_scopes s on s.id=c.scope_id
 where i.code=p_code and i.enabled and i.expires_at>now() and c.status in ('PLANNED','RETURNED') and c.owner_id<>u and buklod_ccs_private.active_holder(c.owner_id,c.appointment_id);
 return coalesce(rec,jsonb_build_object('available',false));
end $$;
create function public.buklod_ccs_volunteer_join_v1(p_code uuid,p_role text,p_consent boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); c buklod_ccs_private.campaigns%rowtype; prior buklod_ccs_private.volunteers%rowtype;
begin
 if u is null or p_consent is distinct from true or p_role is null or p_role not in ('WELCOME','DEMO','PARTNERSHIP','EVENT_SUPPORT','DIGITAL_OUTREACH') then raise exception 'Explicit consent and valid role required'; end if;
 -- In-person and digital outreach participation restricted to adult accounts in R1.
 if not exists(select 1 from public.profiles p where p.id=u and p.is_active and p.birth_date<=current_date-interval '18 years') then raise exception 'Adult active account required'; end if;
 select c0.* into c from buklod_ccs_private.campaigns c0 join buklod_ccs_private.volunteer_invites i on i.campaign_id=c0.id where i.code=p_code and i.enabled and i.expires_at>now() for update of c0;
 if not found or c.owner_id=u or c.status not in ('PLANNED','RETURNED') or not buklod_ccs_private.active_holder(c.owner_id,c.appointment_id) then raise exception 'Invitation unavailable' using errcode='42501'; end if;
 select * into prior from buklod_ccs_private.volunteers where campaign_id=c.id and volunteer=u;
 if found and prior.status='JOINED' and prior.role=p_role then return c.id; end if;
 if (not found or prior.status<>'JOINED') and (select count(*) from buklod_ccs_private.volunteers where campaign_id=c.id and status='JOINED')>=200 then raise exception 'Campaign volunteer capacity reached'; end if;
 insert into buklod_ccs_private.volunteers(campaign_id,volunteer,role,consent_version) values(c.id,u,p_role,'CCS-VOLUNTEER-1')
 on conflict(campaign_id,volunteer) do update set status='JOINED',role=excluded.role,consent_version=excluded.consent_version,joined_at=now();
 return c.id;
end $$;
create function public.buklod_ccs_volunteer_leave_v1(p_campaign uuid) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null then raise exception 'Forbidden' using errcode='42501'; end if;
 perform 1 from buklod_ccs_private.campaigns where id=p_campaign for update;
 update buklod_ccs_private.volunteers set status='LEFT' where campaign_id=p_campaign and volunteer=u;
 if not found then raise exception 'Volunteer membership not found' using errcode='42501'; end if;
end $$;
create function public.buklod_ccs_volunteer_hub_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null then raise exception 'Forbidden' using errcode='42501'; end if;
 return jsonb_build_object(
 'joined',coalesce((select jsonb_agg(to_jsonb(x)) from (select v.campaign_id,v.role,c.title,s.name as territory,c.scheduled_at,c.venue,c.status as campaign_status from buklod_ccs_private.volunteers v join buklod_ccs_private.campaigns c on c.id=v.campaign_id join public.buklod_scopes s on s.id=c.scope_id where v.volunteer=u and v.status='JOINED' and buklod_ccs_private.active_holder(c.owner_id,c.appointment_id) order by v.joined_at desc limit 50)x),'[]'::jsonb),
 'teams',coalesce((select jsonb_agg(to_jsonb(x)) from (select c.id as campaign_id,c.title,c.status,count(v.volunteer) filter(where v.status='JOINED') as volunteers from buklod_ccs_private.campaigns c left join buklod_ccs_private.volunteers v on v.campaign_id=c.id where c.owner_id=u and buklod_ccs_private.active_holder(u,c.appointment_id) group by c.id,c.title,c.status,c.created_at order by c.created_at desc limit 50)x),'[]'::jsonb));
end $$;
revoke all on function public.buklod_ccs_volunteer_invite_v1(uuid,boolean),public.buklod_ccs_volunteer_preview_v1(uuid),public.buklod_ccs_volunteer_join_v1(uuid,text,boolean),public.buklod_ccs_volunteer_leave_v1(uuid),public.buklod_ccs_volunteer_hub_v1() from public,anon,authenticated;
grant execute on function public.buklod_ccs_volunteer_invite_v1(uuid,boolean),public.buklod_ccs_volunteer_preview_v1(uuid),public.buklod_ccs_volunteer_join_v1(uuid,text,boolean),public.buklod_ccs_volunteer_leave_v1(uuid),public.buklod_ccs_volunteer_hub_v1() to authenticated;
-- Geographic campaign milestones. Separate from organization-only Action Tracker ACL.
create table buklod_ccs_private.campaign_milestones (
 id uuid primary key, campaign_id uuid not null references buklod_ccs_private.campaigns(id),
 title text not null check(char_length(title) between 5 and 160), deliverable text not null check(char_length(deliverable) between 10 and 2000),
 due_date date not null, status text not null default 'OPEN' check(status in ('OPEN','SUBMITTED','RETURNED','VERIFIED','CANCELLED')),
 outcome text, review_note text, version integer not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index ccs_milestone_campaign on buklod_ccs_private.campaign_milestones(campaign_id,due_date);
alter table buklod_ccs_private.campaign_milestones enable row level security;
revoke all on buklod_ccs_private.campaign_milestones from public,anon,authenticated;
create function public.buklod_ccs_milestone_create_v1(p_id uuid,p_campaign uuid,p_title text,p_deliverable text,p_due date) returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); c buklod_ccs_private.campaigns%rowtype; t text:=btrim(p_title); d text:=btrim(p_deliverable); existing buklod_ccs_private.campaign_milestones%rowtype;
begin
 select * into c from buklod_ccs_private.campaigns where id=p_campaign for update;
 if u is null or not found or c.owner_id<>u or not buklod_ccs_private.active_holder(u,c.appointment_id) then raise exception 'Forbidden' using errcode='42501';end if;
 if p_id is null or t is null or char_length(t) not between 5 and 160 or d is null or char_length(d) not between 10 and 2000 or p_due is null then raise exception 'Invalid milestone';end if;
 select * into existing from buklod_ccs_private.campaign_milestones where id=p_id;
 if found then
  if existing.campaign_id=p_campaign and existing.title=t and existing.deliverable=d and existing.due_date=p_due then return p_id;end if;
  raise exception 'Request conflict';
 end if;
 if c.status not in ('PLANNED','RETURNED') or p_due<(now() at time zone 'Asia/Manila')::date or p_due>(now() at time zone 'Asia/Manila')::date+366 then raise exception 'Campaign or deadline unavailable';end if;
 if (select count(*) from buklod_ccs_private.campaign_milestones where campaign_id=p_campaign)>=30 then raise exception 'Milestone limit reached';end if;
 insert into buklod_ccs_private.campaign_milestones(id,campaign_id,title,deliverable,due_date) values(p_id,p_campaign,t,d,p_due);
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'MILESTONE_CREATE',p_id);
 return p_id;
end $$;
create function public.buklod_ccs_milestone_transition_v1(p_id uuid,p_version integer,p_action text,p_note text) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); m buklod_ccs_private.campaign_milestones%rowtype; c buklod_ccs_private.campaigns%rowtype; n text:=btrim(p_note); next_state text;
begin
 select * into m from buklod_ccs_private.campaign_milestones where id=p_id for update;
 if u is null or not found then raise exception 'Forbidden' using errcode='42501';end if;
 select * into c from buklod_ccs_private.campaigns where id=m.campaign_id;
 if p_version is distinct from m.version then raise exception 'Reload changed milestone' using errcode='40001';end if;
 if n is null or char_length(n) not between 10 and 2000 then raise exception 'Reason or outcome required';end if;
 if c.owner_id=u and buklod_ccs_private.active_holder(u,c.appointment_id) and m.status in ('OPEN','RETURNED') and c.status in ('PLANNED','RETURNED') then
  if p_action='SUBMIT' then next_state:='SUBMITTED';elsif p_action='CANCEL' then next_state:='CANCELLED';end if;
 elsif c.owner_id<>u and coalesce(public.buklod_is_system_admin(),false) and m.status='SUBMITTED' then
  if p_action='VERIFY' then next_state:='VERIFIED';elsif p_action='RETURN' then next_state:='RETURNED';end if;
 end if;
 if next_state is null then raise exception 'Transition not allowed' using errcode='42501';end if;
 update buklod_ccs_private.campaign_milestones set status=next_state,version=version+1,updated_at=now(),
 outcome=case when next_state='SUBMITTED' then n else outcome end,review_note=case when next_state in ('VERIFIED','RETURNED','CANCELLED') then n else null end where id=p_id;
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'MILESTONE_'||next_state,p_id);
end $$;
create function public.buklod_ccs_milestones_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); administrator boolean;
begin
 if u is null then raise exception 'Forbidden' using errcode='42501';end if;
 administrator:=coalesce(public.buklod_is_system_admin(),false);
 return jsonb_build_object(
 'mine',coalesce((select jsonb_agg(to_jsonb(x)) from (select m.*,c.title as campaign_title from buklod_ccs_private.campaign_milestones m join buklod_ccs_private.campaigns c on c.id=m.campaign_id where c.owner_id=u order by m.due_date,m.id limit 100)x),'[]'::jsonb),
 'review',case when administrator then coalesce((select jsonb_agg(to_jsonb(x)) from (select m.*,c.title as campaign_title from buklod_ccs_private.campaign_milestones m join buklod_ccs_private.campaigns c on c.id=m.campaign_id where c.owner_id<>u and m.status='SUBMITTED' order by m.due_date,m.id limit 100)x),'[]'::jsonb) else '[]'::jsonb end);
end $$;
revoke all on function public.buklod_ccs_milestone_create_v1(uuid,uuid,text,text,date),public.buklod_ccs_milestone_transition_v1(uuid,integer,text,text),public.buklod_ccs_milestones_v1() from public,anon,authenticated;
grant execute on function public.buklod_ccs_milestone_create_v1(uuid,uuid,text,text,date),public.buklod_ccs_milestone_transition_v1(uuid,integer,text,text),public.buklod_ccs_milestones_v1() to authenticated;
-- Owner-written development plan and optional reflection. No penalty, automatic rank or pay.
create table buklod_ccs_private.development_plans (
 holder uuid not null references auth.users(id), month date not null check(extract(day from month)=1),
 goals text not null check(char_length(goals) between 10 and 2000),
 reflection text check(char_length(reflection)<=2000), updated_at timestamptz not null default now(),
 primary key(holder,month)
);
alter table buklod_ccs_private.development_plans enable row level security;
revoke all on buklod_ccs_private.development_plans from public,anon,authenticated;
create function public.buklod_ccs_development_save_v1(p_month date,p_goals text,p_reflection text) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); g text:=btrim(p_goals); f text:=nullif(btrim(p_reflection),''); current_month date:=date_trunc('month',now() at time zone 'Asia/Manila')::date;
begin
 if u is null or not exists(select 1 from buklod_ccs_private.appointments where holder=u and status in ('ACTIVE','LEAVE') and expires_at>now()) then raise exception 'Appointment required' using errcode='42501';end if;
 if p_month is null or p_month not in (current_month,(current_month-interval '1 month')::date) or g is null or char_length(g) not between 10 and 2000 or char_length(f)>2000 then raise exception 'Invalid plan';end if;
 insert into buklod_ccs_private.development_plans(holder,month,goals,reflection) values(u,p_month,g,f)
 on conflict(holder,month) do update set goals=excluded.goals,reflection=excluded.reflection,updated_at=now();
end $$;
create function public.buklod_ccs_development_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null then raise exception 'Forbidden' using errcode='42501';end if;
 return jsonb_build_object('month',date_trunc('month',now() at time zone 'Asia/Manila')::date,
 'plans',coalesce((select jsonb_agg(to_jsonb(x)) from (select month,goals,reflection,updated_at from buklod_ccs_private.development_plans where holder=u order by month desc limit 12)x),'[]'::jsonb));
end $$;
revoke all on function public.buklod_ccs_development_save_v1(date,text,text),public.buklod_ccs_development_v1() from public,anon,authenticated;
grant execute on function public.buklod_ccs_development_save_v1(date,text,text),public.buklod_ccs_development_v1() to authenticated;
-- Separate welfare assistance, not referral money, AdMob, BP or QMP.
-- No actual transfer and no promised benefit. Independent central reviewers required.
create table buklod_ccs_private.welfare_funding (
 id uuid primary key default gen_random_uuid(), funding_ref text unique not null,
 amount_centavos bigint not null check(amount_centavos between 1 and 1000000000),
 recorded_by uuid not null references auth.users(id), recorded_at timestamptz not null default now(),
 approved_by uuid references auth.users(id), approved_at timestamptz,
 check(approved_by is null or approved_by<>recorded_by)
);
create table buklod_ccs_private.welfare_assistance (
 id uuid primary key, appointment_id uuid not null references buklod_ccs_private.appointments(id),
 holder uuid not null references auth.users(id),
 category text not null check(category in ('EMERGENCY','MEDICAL','TRANSPORT','DATA','PROJECT','BEREAVEMENT','SCHOLARSHIP','ACCIDENT_INSURANCE')),
 requested_centavos bigint not null check(requested_centavos between 1 and 100000000),
 justification text not null check(char_length(justification) between 10 and 2000),
 status text not null default 'REQUESTED' check(status in ('REQUESTED','RECOMMENDED','APPROVED','PAID','DECLINED','WITHDRAWN','CANCELLED')),
 approved_centavos bigint check(approved_centavos between 1 and requested_centavos),
 recommended_by uuid references auth.users(id), approved_by uuid references auth.users(id),
 review_note text, settlement_ref text unique, settled_by uuid references auth.users(id), settled_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(recommended_by is null or recommended_by<>holder),
 check(approved_by is null or (approved_by<>holder and approved_by<>recommended_by)),
 check(settled_by is null or settled_by<>holder),
 check(status<>'PAID' or (settlement_ref is not null and settled_at is not null))
);
alter table buklod_ccs_private.welfare_funding enable row level security;
alter table buklod_ccs_private.welfare_assistance enable row level security;
revoke all on buklod_ccs_private.welfare_funding,buklod_ccs_private.welfare_assistance from public,anon,authenticated;
create function buklod_ccs_private.welfare_available() returns bigint
language sql stable security definer set search_path='' as $$
 select coalesce((select sum(amount_centavos) from buklod_ccs_private.welfare_funding where approved_by is not null),0)::bigint
 -coalesce((select sum(approved_centavos) from buklod_ccs_private.welfare_assistance where status in ('APPROVED','PAID')),0)::bigint
$$;
revoke all on function buklod_ccs_private.welfare_available() from public,anon,authenticated;
create function public.buklod_ccs_welfare_funding_v1(p_amount bigint,p_ref text) returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); f text:=upper(btrim(p_ref)); rec buklod_ccs_private.welfare_funding%rowtype;
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) then raise exception 'Forbidden' using errcode='42501';end if;
 if f is null or char_length(f) not between 5 and 160 or p_amount is null or p_amount not between 1 and 1000000000 then raise exception 'Valid funding receipt required';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ccs-territorial-funding',0));
 select * into rec from buklod_ccs_private.welfare_funding where funding_ref=f;
 if found then
  if rec.amount_centavos=p_amount and rec.recorded_by=u then return rec.id;end if;
  raise exception 'Receipt conflict';
 end if;
 if exists(select 1 from buklod_ccs_private.funding_receipts where funding_ref=f) then raise exception 'Receipt already used for territorial funds';end if;
 insert into buklod_ccs_private.welfare_funding(funding_ref,amount_centavos,recorded_by) values(f,p_amount,u) returning * into rec;
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'WELFARE_FUND_RECORDED',rec.id);
 return rec.id;
end $$;
create function public.buklod_ccs_welfare_funding_approve_v1(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); rec buklod_ccs_private.welfare_funding%rowtype;
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) then raise exception 'Forbidden' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ccs-territorial-funding',0));
 select * into rec from buklod_ccs_private.welfare_funding where id=p_id for update;
 if not found or rec.recorded_by=u then raise exception 'Independent finance approval required';end if;
 if rec.approved_by=u then return;end if;
 if rec.approved_by is not null then raise exception 'Already approved';end if;
 update buklod_ccs_private.welfare_funding set approved_by=u,approved_at=now() where id=p_id;
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'WELFARE_FUND_APPROVED',p_id);
end $$;
create function public.buklod_ccs_assistance_request_v1(p_id uuid,p_appointment uuid,p_category text,p_amount bigint,p_reason text) returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); n text:=btrim(p_reason); prior buklod_ccs_private.welfare_assistance%rowtype;
begin
 if u is null or p_id is null or p_category is null or p_category not in ('EMERGENCY','MEDICAL','TRANSPORT','DATA','PROJECT','BEREAVEMENT','SCHOLARSHIP','ACCIDENT_INSURANCE') or p_amount is null or p_amount not between 1 and 100000000 or n is null or char_length(n) not between 10 and 2000 then raise exception 'Invalid assistance request';end if;
 if not exists(select 1 from buklod_ccs_private.appointments a where a.id=p_appointment and a.holder=u and a.status in ('ACTIVE','LEAVE') and a.expires_at>now()) then raise exception 'Eligible appointment required' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ccs-welfare-request:'||u::text,0));
 select * into prior from buklod_ccs_private.welfare_assistance where id=p_id;
 if found then
  if prior.holder=u and prior.appointment_id=p_appointment and prior.category=p_category and prior.requested_centavos=p_amount and prior.justification=n then return p_id;end if;
  raise exception 'Request conflict';
 end if;
 if (select count(*) from buklod_ccs_private.welfare_assistance where holder=u and status in ('REQUESTED','RECOMMENDED','APPROVED'))>=5 then raise exception 'Open request limit';end if;
 if (select count(*) from buklod_ccs_private.welfare_assistance where holder=u and created_at>now()-interval '1 day')>=5 then raise exception 'Daily request limit';end if;
 insert into buklod_ccs_private.welfare_assistance(id,appointment_id,holder,category,requested_centavos,justification) values(p_id,p_appointment,u,p_category,p_amount,n);
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'WELFARE_ASSISTANCE_REQUEST',p_id);
 return p_id;
end $$;
create function public.buklod_ccs_assistance_transition_v1(p_id uuid,p_action text,p_amount bigint,p_note text,p_ref text default null,p_no_transfer boolean default false) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); w buklod_ccs_private.welfare_assistance%rowtype; n text:=btrim(p_note); f text:=upper(btrim(p_ref)); administrator boolean;
begin
 if u is null or n is null or char_length(n) not between 10 and 2000 then raise exception 'Reason required';end if;
 administrator:=coalesce(public.buklod_is_system_admin(),false);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ccs-territorial-funding',0));
 select * into w from buklod_ccs_private.welfare_assistance where id=p_id for update;
 if not found then raise exception 'Forbidden' using errcode='42501';end if;
 if p_action='WITHDRAW' and w.holder=u and w.status in ('REQUESTED','RECOMMENDED') then
  update buklod_ccs_private.welfare_assistance set status='WITHDRAWN',updated_at=now() where id=p_id;
 elsif administrator and w.holder<>u then
  if p_action='RECOMMEND' and w.status='REQUESTED' and p_amount between 1 and w.requested_centavos then
   update buklod_ccs_private.welfare_assistance set status='RECOMMENDED',approved_centavos=p_amount,recommended_by=u,review_note=n,updated_at=now() where id=p_id;
  elsif p_action='APPROVE' and w.status='RECOMMENDED' and w.recommended_by<>u and p_amount=w.approved_centavos then
   if buklod_ccs_private.welfare_available()<w.approved_centavos then raise exception 'Insufficient independently approved welfare funds';end if;
   update buklod_ccs_private.welfare_assistance set status='APPROVED',approved_by=u,review_note=n,updated_at=now() where id=p_id;
  elsif p_action='DECLINE' and w.status in ('REQUESTED','RECOMMENDED') then
   update buklod_ccs_private.welfare_assistance set status='DECLINED',review_note=n,updated_at=now() where id=p_id;
  elsif p_action='CANCEL' and w.status='APPROVED' and p_no_transfer is true and w.approved_by=u then
   update buklod_ccs_private.welfare_assistance set status='CANCELLED',review_note=n,updated_at=now() where id=p_id;
  elsif p_action='SETTLE' and w.status='APPROVED' and w.approved_by=u and p_amount=w.approved_centavos and f is not null and char_length(f) between 5 and 160 then
   if exists(select 1 from buklod_ccs_private.territorial_payments where upper(btrim(external_ref))=f) then raise exception 'Payment reference already used';end if;
   update buklod_ccs_private.welfare_assistance set status='PAID',settlement_ref=f,settled_by=u,settled_at=now(),review_note=n,updated_at=now() where id=p_id;
  elsif p_action='SETTLE' and w.status='PAID' and w.settled_by=u and w.settlement_ref=f and w.approved_centavos=p_amount then return;
  else raise exception 'Transition not allowed' using errcode='42501';end if;
 else raise exception 'Forbidden' using errcode='42501';end if;
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'WELFARE_'||p_action,p_id);
end $$;
create function public.buklod_ccs_assistance_hub_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); administrator boolean;
begin
 if u is null then raise exception 'Forbidden' using errcode='42501';end if;
 administrator:=coalesce(public.buklod_is_system_admin(),false);
 return jsonb_build_object(
 'mine',coalesce((select jsonb_agg(to_jsonb(x)) from (select id,category,requested_centavos,approved_centavos,status,review_note,settlement_ref,created_at from buklod_ccs_private.welfare_assistance where holder=u order by created_at desc limit 50)x),'[]'::jsonb),
 'queue',case when administrator then coalesce((select jsonb_agg(to_jsonb(x)) from (select id,category,requested_centavos,approved_centavos,status,justification,review_note,recommended_by,approved_by,holder,created_at from buklod_ccs_private.welfare_assistance where holder<>u and status in ('REQUESTED','RECOMMENDED','APPROVED') order by created_at limit 100)x),'[]'::jsonb) else '[]'::jsonb end,
 'funding',case when administrator then coalesce((select jsonb_agg(to_jsonb(x)) from (select id,funding_ref,amount_centavos,recorded_by from buklod_ccs_private.welfare_funding where approved_by is null order by recorded_at limit 100)x),'[]'::jsonb) else '[]'::jsonb end,
 'available_centavos',case when administrator then buklod_ccs_private.welfare_available() else null end);
end $$;
revoke all on function public.buklod_ccs_welfare_funding_v1(bigint,text),public.buklod_ccs_welfare_funding_approve_v1(uuid),public.buklod_ccs_assistance_request_v1(uuid,uuid,text,bigint,text),public.buklod_ccs_assistance_transition_v1(uuid,text,bigint,text,text,boolean),public.buklod_ccs_assistance_hub_v1() from public,anon,authenticated;
grant execute on function public.buklod_ccs_welfare_funding_v1(bigint,text),public.buklod_ccs_welfare_funding_approve_v1(uuid),public.buklod_ccs_assistance_request_v1(uuid,uuid,text,bigint,text),public.buklod_ccs_assistance_transition_v1(uuid,text,bigint,text,text,boolean),public.buklod_ccs_assistance_hub_v1() to authenticated;
-- Read-only recognition eligibility. Never writes BP or invents an academic credential.
create function public.buklod_ccs_service_evidence_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null then raise exception 'Forbidden' using errcode='42501';end if;
 return jsonb_build_object('reward_activation',false,'verified_activities',
 coalesce((select jsonb_agg(to_jsonb(x)) from (select id,title,100 as proposed_bp from buklod_ccs_private.campaigns where owner_id=u and kind='COMMUNITY_EVENT' and status='VERIFIED' order by created_at desc limit 50)x),'[]'::jsonb),
 'orientation_completed',exists(select 1 from buklod_ccs_private.orientation_completion where holder=u and version='CCS-ORIENTATION-1'),
 'proposed_orientation_bp',50);
end $$;
revoke all on function public.buklod_ccs_service_evidence_v1() from public,anon,authenticated;
grant execute on function public.buklod_ccs_service_evidence_v1() to authenticated;
-- Neutral competency portfolio: no academic credit or certificate issuance.
create table buklod_ccs_private.leadership_portfolios (
 id uuid primary key, holder uuid not null references auth.users(id),
 appointment_id uuid not null references buklod_ccs_private.appointments(id),
 campaign_id uuid not null references buklod_ccs_private.campaigns(id),
 curriculum_version text not null default 'CCS-LEADERSHIP-1',
 outreach text not null check(char_length(outreach) between 50 and 2000),
 consent text not null check(char_length(consent) between 50 and 2000),
 reflection text not null check(char_length(reflection) between 50 and 2000),
 status text not null default 'PENDING' check(status in ('PENDING','VERIFIED','RETURNED')),
 reviewer uuid references auth.users(id), review_note text, score integer check(score between 0 and 100),
 version integer not null default 1, created_at timestamptz not null default now(),
 reviewed_at timestamptz, check(reviewer is null or reviewer<>holder),
 unique(holder,curriculum_version,campaign_id)
);
alter table buklod_ccs_private.leadership_portfolios enable row level security;
revoke all on buklod_ccs_private.leadership_portfolios from public,anon,authenticated;
create function public.buklod_ccs_portfolio_submit_v1(p_id uuid,p_appointment uuid,p_campaign uuid,p_outreach text,p_consent text,p_reflection text) returns uuid
language plpgsql security definer set search_path='' as $portfolio$
declare u uuid:=auth.uid(); a text:=btrim(p_outreach); b text:=btrim(p_consent); c text:=btrim(p_reflection); prior buklod_ccs_private.leadership_portfolios%rowtype;
begin
 if u is null or not buklod_ccs_private.active_holder(u,p_appointment) then raise exception 'Active appointment required' using errcode='42501';end if;
 if p_id is null or a is null or b is null or c is null or char_length(a) not between 50 and 2000 or char_length(b) not between 50 and 2000 or char_length(c) not between 50 and 2000 then raise exception 'Complete all competency evidence';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ccs-portfolio:'||u::text,0));
 select * into prior from buklod_ccs_private.leadership_portfolios where id=p_id;
 if found then
  if prior.holder=u and prior.appointment_id=p_appointment and prior.campaign_id=p_campaign and prior.outreach=a and prior.consent=b and prior.reflection=c then return p_id;end if;
  raise exception 'Request conflict';
 end if;
 if not exists(select 1 from buklod_ccs_private.orientation_completion where holder=u and version='CCS-ORIENTATION-1') then raise exception 'Complete orientation first';end if;
 if not exists(select 1 from buklod_ccs_private.campaigns where id=p_campaign and owner_id=u and appointment_id=p_appointment and status='VERIFIED' and reviewed_by is not null and reviewed_by<>u) then raise exception 'Verified own campaign required';end if;
 if (select count(*) from buklod_ccs_private.leadership_portfolios where holder=u and created_at>now()-interval '30 days')>=3 then raise exception 'Portfolio submission limit';end if;
 insert into buklod_ccs_private.leadership_portfolios(id,holder,appointment_id,campaign_id,outreach,consent,reflection) values(p_id,u,p_appointment,p_campaign,a,b,c);
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'LEADERSHIP_PORTFOLIO_SUBMITTED',p_id);
 return p_id;
end $portfolio$;
create function public.buklod_ccs_portfolio_review_v1(p_id uuid,p_version integer,p_outreach integer,p_consent integer,p_planning integer,p_note text) returns text
language plpgsql security definer set search_path='' as $review$
declare u uuid:=auth.uid(); p buklod_ccs_private.leadership_portfolios%rowtype; n text:=btrim(p_note); total integer; decision text;
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) then raise exception 'Forbidden' using errcode='42501';end if;
 if p_outreach is null or p_consent is null or p_planning is null or p_outreach not between 0 and 100 or p_consent not between 0 and 100 or p_planning not between 0 and 100 or n is null or char_length(n) not between 30 and 2000 then raise exception 'Rubric and documented review required';end if;
 select * into p from buklod_ccs_private.leadership_portfolios where id=p_id for update;
 if not found or p.holder=u then raise exception 'Independent review required' using errcode='42501';end if;
 if p_version is distinct from p.version or p.status<>'PENDING' then raise exception 'Reload changed portfolio' using errcode='40001';end if;
 total:=(p_outreach*30+p_consent*40+p_planning*30+50)/100;
 decision:=case when total>=80 and least(p_outreach,p_consent,p_planning)>=70 and p_consent>=80 then 'VERIFIED' else 'RETURNED' end;
 if not exists(select 1 from buklod_ccs_private.campaigns where id=p.campaign_id and owner_id=p.holder and status='VERIFIED') then raise exception 'Campaign no longer verified';end if;
 update buklod_ccs_private.leadership_portfolios set status=decision,reviewer=u,review_note=n,score=total,reviewed_at=now(),version=version+1 where id=p_id;
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'LEADERSHIP_PORTFOLIO_'||decision,p_id);
 return decision;
end $review$;
create function public.buklod_ccs_portfolio_revise_v1(p_id uuid,p_version integer,p_outreach text,p_consent text,p_reflection text) returns void
language plpgsql security definer set search_path='' as $revise$
declare u uuid:=auth.uid(); a text:=btrim(p_outreach); b text:=btrim(p_consent); c text:=btrim(p_reflection);
begin
 if u is null or a is null or b is null or c is null or char_length(a) not between 50 and 2000 or char_length(b) not between 50 and 2000 or char_length(c) not between 50 and 2000 then raise exception 'Complete all competency evidence';end if;
 update buklod_ccs_private.leadership_portfolios set outreach=a,consent=b,reflection=c,status='PENDING',reviewer=null,review_note=null,score=null,reviewed_at=null,version=version+1 where id=p_id and holder=u and version=p_version and status='RETURNED' and buklod_ccs_private.active_holder(u,appointment_id);
 if not found then raise exception 'Own returned portfolio required' using errcode='42501';end if;
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'LEADERSHIP_PORTFOLIO_REVISED',p_id);
end $revise$;
create function public.buklod_ccs_portfolio_hub_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $hub$
declare u uuid:=auth.uid(); administrator boolean;
begin
 if u is null then raise exception 'Forbidden' using errcode='42501';end if;
 administrator:=coalesce(public.buklod_is_system_admin(),false);
 return jsonb_build_object('academy_credit_enabled',false,'curriculum_version','CCS-LEADERSHIP-1',
 'mine',coalesce((select jsonb_agg(to_jsonb(x)) from (select p.id,p.campaign_id,c.title as campaign_title,p.status,p.version,p.score,p.review_note,p.outreach,p.consent,p.reflection from buklod_ccs_private.leadership_portfolios p join buklod_ccs_private.campaigns c on c.id=p.campaign_id where p.holder=u order by p.created_at desc limit 30)x),'[]'::jsonb),
 'review',case when administrator then coalesce((select jsonb_agg(to_jsonb(x)) from (select p.id,p.holder,p.campaign_id,c.title as campaign_title,p.status,p.version,p.outreach,p.consent,p.reflection from buklod_ccs_private.leadership_portfolios p join buklod_ccs_private.campaigns c on c.id=p.campaign_id where p.holder<>u and p.status='PENDING' order by p.created_at limit 100)x),'[]'::jsonb) else '[]'::jsonb end);
end $hub$;
revoke all on function public.buklod_ccs_portfolio_submit_v1(uuid,uuid,uuid,text,text,text),public.buklod_ccs_portfolio_review_v1(uuid,integer,integer,integer,integer,text),public.buklod_ccs_portfolio_revise_v1(uuid,integer,text,text,text),public.buklod_ccs_portfolio_hub_v1() from public,anon,authenticated;
grant execute on function public.buklod_ccs_portfolio_submit_v1(uuid,uuid,uuid,text,text,text),public.buklod_ccs_portfolio_review_v1(uuid,integer,integer,integer,integer,text),public.buklod_ccs_portfolio_revise_v1(uuid,integer,text,text,text),public.buklod_ccs_portfolio_hub_v1() to authenticated;
-- Dedicated coordinator operational office; never joins ordinary Connect/private chat tables.
create table buklod_ccs_private.office_messages (
 id uuid primary key, appointment_id uuid not null references buklod_ccs_private.appointments(id),
 sender uuid not null references auth.users(id), sender_role text not null check(sender_role in ('COORDINATOR','CENTRAL')),
 body text not null check(char_length(body) between 2 and 2000), created_at timestamptz not null default now()
);
create index ccs_office_message_thread on buklod_ccs_private.office_messages(appointment_id,created_at desc,id);
create table buklod_ccs_private.office_message_reads (
 message_id uuid not null references buklod_ccs_private.office_messages(id), reader uuid not null references auth.users(id),
 read_at timestamptz not null default now(), primary key(message_id,reader)
);
alter table buklod_ccs_private.office_messages enable row level security;
alter table buklod_ccs_private.office_message_reads enable row level security;
revoke all on buklod_ccs_private.office_messages,buklod_ccs_private.office_message_reads from public,anon,authenticated;
create function buklod_ccs_private.office_thread_access(p_user uuid,p_appointment uuid) returns boolean
language sql stable security definer set search_path='' as $access$
 select p_user is not null and exists(select 1 from buklod_ccs_private.appointments a where a.id=p_appointment and
 ((a.holder=p_user and a.status in ('ACTIVE','LEAVE') and a.expires_at>now()) or (p_user=auth.uid() and coalesce(public.buklod_is_system_admin(),false) and a.holder<>p_user)))
$access$;
revoke all on function buklod_ccs_private.office_thread_access(uuid,uuid) from public,anon,authenticated;
create function public.buklod_ccs_office_message_send_v1(p_id uuid,p_appointment uuid,p_body text) returns uuid
language plpgsql security definer set search_path='' as $send$
declare u uuid:=auth.uid(); b text:=btrim(p_body); prior buklod_ccs_private.office_messages%rowtype; seat buklod_ccs_private.appointments%rowtype; role_name text;
begin
 if u is null or not buklod_ccs_private.office_thread_access(u,p_appointment) then raise exception 'Forbidden' using errcode='42501';end if;
 if p_id is null or b is null or char_length(b) not between 2 and 2000 then raise exception 'Invalid message';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ccs-office-message:'||u::text,0));
 select * into seat from buklod_ccs_private.appointments where id=p_appointment for update;
 if not found or seat.status not in ('ACTIVE','LEAVE') or seat.expires_at<=now() then raise exception 'Appointment inactive';end if;
 if not buklod_ccs_private.office_thread_access(u,p_appointment) then raise exception 'Forbidden' using errcode='42501';end if;
 role_name:=case when seat.holder=u then 'COORDINATOR' else 'CENTRAL' end;
 select * into prior from buklod_ccs_private.office_messages where id=p_id;
 if found then
  if prior.sender=u and prior.appointment_id=p_appointment and prior.body=b then return p_id;end if;
  raise exception 'Request conflict';
 end if;
 if (select count(*) from buklod_ccs_private.office_messages where sender=u and created_at>now()-interval '1 minute')>=10 then raise exception 'Message rate limit';end if;
 insert into buklod_ccs_private.office_messages(id,appointment_id,sender,sender_role,body) values(p_id,p_appointment,u,role_name,b);
 return p_id;
end $send$;
create function public.buklod_ccs_office_threads_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $threads$
declare u uuid:=auth.uid(); administrator boolean;
begin
 if u is null then raise exception 'Forbidden' using errcode='42501';end if;
 administrator:=coalesce(public.buklod_is_system_admin(),false);
 return coalesce((select jsonb_agg(to_jsonb(x)) from (
 select a.id as appointment_id,s.name as territory,a.status,
 case when administrator then coalesce(p.full_name,'Coordinator') else 'Central Coordinator Office' end as title,
 (select max(m.created_at) from buklod_ccs_private.office_messages m where m.appointment_id=a.id) as last_at,
 (select count(*) from buklod_ccs_private.office_messages m where m.appointment_id=a.id and m.sender_role=case when administrator then 'COORDINATOR' else 'CENTRAL' end and not exists(select 1 from buklod_ccs_private.office_message_reads rr where rr.message_id=m.id and rr.reader=u)) as unread
 from buklod_ccs_private.appointments a join public.buklod_scopes s on s.id=a.scope_id left join public.profiles p on p.id=a.holder
 where (administrator and a.holder<>u and (a.status in ('ACTIVE','LEAVE') or exists(select 1 from buklod_ccs_private.office_messages m where m.appointment_id=a.id))) or (not administrator and a.holder=u and a.status in ('ACTIVE','LEAVE') and a.expires_at>now())
 order by last_at desc nulls last,a.id limit 100)x),'[]'::jsonb);
end $threads$;
create function public.buklod_ccs_office_messages_v1(p_appointment uuid,p_before timestamptz default null,p_before_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $page$
declare u uuid:=auth.uid();
begin
 if u is null or not buklod_ccs_private.office_thread_access(u,p_appointment) then raise exception 'Forbidden' using errcode='42501';end if;
 if (p_before is null)<>(p_before_id is null) then raise exception 'Invalid cursor';end if;
 return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (
 select m.id,m.sender_role,m.body,m.created_at,m.sender=u as mine from buklod_ccs_private.office_messages m
 where m.appointment_id=p_appointment and (p_before is null or (m.created_at,m.id)<(p_before,p_before_id))
 order by m.created_at desc,m.id desc limit 50)x),'[]'::jsonb);
end $page$;
create function public.buklod_ccs_office_messages_read_v1(p_appointment uuid,p_ids uuid[]) returns void
language plpgsql security definer set search_path='' as $read$
declare u uuid:=auth.uid(); role_name text;
begin
 if u is null or not buklod_ccs_private.office_thread_access(u,p_appointment) or p_ids is null or cardinality(p_ids) not between 1 and 50 then raise exception 'Forbidden' using errcode='42501';end if;
 select case when a.holder=u then 'CENTRAL' else 'COORDINATOR' end into role_name from buklod_ccs_private.appointments a where a.id=p_appointment;
 insert into buklod_ccs_private.office_message_reads(message_id,reader)
 select m.id,u from buklod_ccs_private.office_messages m where m.appointment_id=p_appointment and m.id=any(p_ids) and m.sender_role=role_name on conflict do nothing;
end $read$;
revoke all on function public.buklod_ccs_office_message_send_v1(uuid,uuid,text),public.buklod_ccs_office_threads_v1(),public.buklod_ccs_office_messages_v1(uuid,timestamptz,uuid),public.buklod_ccs_office_messages_read_v1(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.buklod_ccs_office_message_send_v1(uuid,uuid,text),public.buklod_ccs_office_threads_v1(),public.buklod_ccs_office_messages_v1(uuid,timestamptz,uuid),public.buklod_ccs_office_messages_read_v1(uuid,uuid[]) to authenticated;
-- Region coverage uses only independently reviewed canonical province mappings.
-- No mutation of shared geography, no regional membership or appointment grant.
create table buklod_ccs_private.region_coverage (
 province_id uuid primary key references public.buklod_scopes(id),
 region_code text not null check(region_code ~ '^[0-9]{2,10}$'),
 region_name text not null check(char_length(region_name) between 2 and 120),
 source_ref text not null check(char_length(source_ref) between 10 and 240),
 submitted_by uuid not null references auth.users(id), approved_by uuid references auth.users(id),
 version integer not null default 1, updated_at timestamptz not null default now(),
 check(approved_by is null or approved_by<>submitted_by)
);
alter table buklod_ccs_private.region_coverage enable row level security;
revoke all on buklod_ccs_private.region_coverage from public,anon,authenticated;
create function public.buklod_ccs_region_submit_v1(p_province uuid,p_code text,p_name text,p_source text) returns void
language plpgsql security definer set search_path='' as $region$
declare u uuid:=auth.uid(); c text:=btrim(p_code); n text:=btrim(p_name); s text:=btrim(p_source);
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) then raise exception 'Forbidden' using errcode='42501';end if;
 if not exists(select 1 from public.buklod_scopes where id=p_province and scope_type='LOCAL' and geo_level='PROVINCE') then raise exception 'Canonical province required';end if;
 if c is null or c !~ '^[0-9]{2,10}$' or n is null or char_length(n) not between 2 and 120 or s is null or char_length(s) not between 10 and 240 then raise exception 'Documented official region mapping required';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ccs-region-coverage',0));
 if exists(select 1 from buklod_ccs_private.region_coverage where province_id=p_province and region_code=c and region_name=n and source_ref=s and submitted_by=u) then return;end if;
 insert into buklod_ccs_private.region_coverage(province_id,region_code,region_name,source_ref,submitted_by) values(p_province,c,n,s,u)
 on conflict(province_id) do update set region_code=excluded.region_code,region_name=excluded.region_name,source_ref=excluded.source_ref,submitted_by=u,approved_by=null,version=buklod_ccs_private.region_coverage.version+1,updated_at=now();
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'REGION_MAPPING_SUBMITTED',p_province);
end $region$;
create function public.buklod_ccs_region_approve_v1(p_province uuid,p_version integer) returns void
language plpgsql security definer set search_path='' as $approve$
declare u uuid:=auth.uid(); mapping buklod_ccs_private.region_coverage%rowtype;
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) then raise exception 'Forbidden' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ccs-region-coverage',0));
 select * into mapping from buklod_ccs_private.region_coverage where province_id=p_province for update;
 if not found or mapping.submitted_by=u or mapping.version is distinct from p_version then raise exception 'Independent current-version review required' using errcode='42501';end if;
 if mapping.approved_by=u then return;end if;
 if mapping.approved_by is not null then raise exception 'Mapping already approved';end if;
 if not exists(select 1 from public.buklod_scopes where id=p_province and scope_type='LOCAL' and geo_level='PROVINCE') then raise exception 'Canonical province unavailable';end if;
 if exists(select 1 from buklod_ccs_private.region_coverage rc where rc.region_code=mapping.region_code and rc.region_name<>mapping.region_name and rc.approved_by is not null) then raise exception 'Region name conflicts with approved mapping';end if;
 update buklod_ccs_private.region_coverage set approved_by=u,updated_at=now() where province_id=p_province;
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'REGION_MAPPING_APPROVED',p_province);
end $approve$;
create function public.buklod_ccs_region_dashboard_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $dashboard$
declare u uuid:=auth.uid();
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) then raise exception 'Forbidden' using errcode='42501';end if;
 return jsonb_build_object('unmapped_provinces',(select count(*) from public.buklod_scopes s where s.scope_type='LOCAL' and s.geo_level='PROVINCE' and not exists(select 1 from buklod_ccs_private.region_coverage rc where rc.province_id=s.id and rc.approved_by is not null)),
 'provinces',coalesce((select jsonb_agg(to_jsonb(x)) from (select s.id,s.name,rc.region_code,rc.region_name,rc.source_ref,rc.version,rc.approved_by is not null as approved from public.buklod_scopes s left join buklod_ccs_private.region_coverage rc on rc.province_id=s.id where s.scope_type='LOCAL' and s.geo_level='PROVINCE' order by s.name,s.id limit 500)x),'[]'::jsonb),
 'regions',coalesce((with recursive coverage(region_code,region_name,scope_id) as (
 select rc.region_code,rc.region_name,rc.province_id from buklod_ccs_private.region_coverage rc join public.buklod_scopes s on s.id=rc.province_id and s.scope_type='LOCAL' and s.geo_level='PROVINCE' where rc.approved_by is not null
 union select c.region_code,c.region_name,s.id from coverage c join public.buklod_scopes s on s.parent_scope_id=c.scope_id where s.scope_type='LOCAL' and s.geo_level in ('MUNICIPALITY_CITY','BARANGAY')
 ), result as (select c.region_code,c.region_name,s.geo_level,count(*) as total_scopes,count(*) filter(where exists(select 1 from buklod_ccs_private.appointments a where a.scope_id=c.scope_id and buklod_ccs_private.active_holder(a.holder,a.id))) as active_seats from coverage c join public.buklod_scopes s on s.id=c.scope_id group by c.region_code,c.region_name,s.geo_level)
 select jsonb_agg(to_jsonb(result)) from result),'[]'::jsonb));
end $dashboard$;
revoke all on function public.buklod_ccs_region_submit_v1(uuid,text,text,text),public.buklod_ccs_region_approve_v1(uuid,integer),public.buklod_ccs_region_dashboard_v1() from public,anon,authenticated;
grant execute on function public.buklod_ccs_region_submit_v1(uuid,text,text,text),public.buklod_ccs_region_approve_v1(uuid,integer),public.buklod_ccs_region_dashboard_v1() to authenticated;
-- Internal leadership certificate, not an Academy academic credential.
create table buklod_ccs_private.leadership_credentials (
 holder uuid not null references auth.users(id), curriculum_version text not null,
 portfolio_id uuid not null references buklod_ccs_private.leadership_portfolios(id),
 verification_code uuid unique not null default gen_random_uuid(), enabled boolean not null default true,
 issued_at timestamptz not null default now(), primary key(holder,curriculum_version)
);
alter table buklod_ccs_private.leadership_credentials enable row level security;
revoke all on buklod_ccs_private.leadership_credentials from public,anon,authenticated;
create function public.buklod_ccs_leadership_credential_v1(p_portfolio uuid) returns uuid
language plpgsql security definer set search_path='' as $credential$
declare u uuid:=auth.uid(); cert uuid; portfolio buklod_ccs_private.leadership_portfolios%rowtype;
begin
 if u is null then raise exception 'Forbidden' using errcode='42501';end if;
 select * into portfolio from buklod_ccs_private.leadership_portfolios where id=p_portfolio and holder=u and status='VERIFIED' for update;
 if not found or portfolio.reviewer is null or portfolio.reviewer=u or not exists(select 1 from public.profiles where id=u and is_active) or not exists(select 1 from buklod_ccs_private.orientation_completion where holder=u and version='CCS-ORIENTATION-1') then raise exception 'Verified own competency portfolio required' using errcode='42501';end if;
 insert into buklod_ccs_private.leadership_credentials(holder,curriculum_version,portfolio_id) values(u,portfolio.curriculum_version,p_portfolio)
 on conflict(holder,curriculum_version) do update set enabled=true,portfolio_id=excluded.portfolio_id,verification_code=case when buklod_ccs_private.leadership_credentials.enabled then buklod_ccs_private.leadership_credentials.verification_code else gen_random_uuid() end,issued_at=case when buklod_ccs_private.leadership_credentials.enabled then buklod_ccs_private.leadership_credentials.issued_at else now() end
 returning verification_code into cert;
 return cert;
end $credential$;
create function public.buklod_ccs_leadership_revoke_v1() returns void
language plpgsql security definer set search_path='' as $revoke$
begin
 if auth.uid() is null then raise exception 'Forbidden' using errcode='42501';end if;
 update buklod_ccs_private.leadership_credentials set enabled=false where holder=auth.uid();
end $revoke$;
create function public.buklod_ccs_leadership_verify_v1(p_code uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $verify$
declare result jsonb;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501';end if;
 select jsonb_build_object('valid',true,'display_name',coalesce(nullif(btrim(p.full_name),''),'BUKLOD participant'),'curriculum_version',lc.curriculum_version,'issued_at',lc.issued_at,'issuer','BUKLOD Community Leadership Network','credential_type','INTERNAL_LEADERSHIP_COMPLETION','academic_credit',false)
 into result from buklod_ccs_private.leadership_credentials lc join public.profiles p on p.id=lc.holder and p.is_active
 join buklod_ccs_private.leadership_portfolios lp on lp.id=lc.portfolio_id and lp.holder=lc.holder and lp.status='VERIFIED' and lp.curriculum_version=lc.curriculum_version
 join buklod_ccs_private.campaigns c on c.id=lp.campaign_id and c.status='VERIFIED' and c.owner_id=lc.holder
 where lc.verification_code=p_code and lc.enabled;
 return coalesce(result,jsonb_build_object('valid',false));
end $verify$;
revoke all on function public.buklod_ccs_leadership_credential_v1(uuid),public.buklod_ccs_leadership_revoke_v1(),public.buklod_ccs_leadership_verify_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_ccs_leadership_credential_v1(uuid),public.buklod_ccs_leadership_revoke_v1(),public.buklod_ccs_leadership_verify_v1(uuid) to authenticated;
-- Appointment lifecycle: renewal is voluntary; revocation requires notice and independent decision.
create table buklod_ccs_private.term_reviews (
 id uuid primary key, appointment_id uuid not null references buklod_ccs_private.appointments(id),
 kind text not null check(kind in ('RENEW','REVOKE')), requester uuid not null references auth.users(id),
 reason text not null check(char_length(reason) between 20 and 2000),
 status text not null default 'PENDING' check(status in ('PENDING','APPROVED','DECLINED','WITHDRAWN')),
 response text check(char_length(response) between 10 and 2000), responded_at timestamptz,
 reviewer uuid references auth.users(id), decision_note text, decided_at timestamptz,
 expected_expiry timestamptz not null, created_at timestamptz not null default now(),
 check(reviewer is null or reviewer<>requester)
);
create unique index ccs_one_term_review on buklod_ccs_private.term_reviews(appointment_id) where status='PENDING';
alter table buklod_ccs_private.term_reviews enable row level security;
revoke all on buklod_ccs_private.term_reviews from public,anon,authenticated;
create function public.buklod_ccs_term_request_v1(p_id uuid,p_appointment uuid,p_kind text,p_reason text) returns uuid
language plpgsql security definer set search_path='' as $term$
declare u uuid:=auth.uid(); n text:=btrim(p_reason); seat buklod_ccs_private.appointments%rowtype; prior buklod_ccs_private.term_reviews%rowtype;
begin
 if u is null or p_id is null or p_kind is null or p_kind not in ('RENEW','REVOKE') or n is null or char_length(n) not between 20 and 2000 then raise exception 'Valid term request required';end if;
 select * into seat from buklod_ccs_private.appointments where id=p_appointment for update;
 if not found or (p_kind='RENEW' and seat.holder<>u) or (p_kind='REVOKE' and (seat.holder=u or not coalesce(public.buklod_is_system_admin(),false))) then raise exception 'Forbidden' using errcode='42501';end if;
 select * into prior from buklod_ccs_private.term_reviews where id=p_id;
 if found then
  if prior.appointment_id=p_appointment and prior.kind=p_kind and prior.requester=u and prior.reason=n then return p_id;end if;
  raise exception 'Request conflict';
 end if;
 if seat.status not in ('ACTIVE','LEAVE') or seat.expires_at<=now() then raise exception 'Current appointment required';end if;
 if p_kind='RENEW' and (seat.expires_at>now()+interval '90 days' or not exists(select 1 from public.buklod_scope_memberships where user_id=u and scope_id=seat.scope_id and membership_status='ACTIVE')) then raise exception 'Renewal window or location eligibility not met';end if;
 if p_kind='REVOKE' and seat.expires_at<now()+interval '7 days' then raise exception 'Term expires before standard notice period';end if;
 insert into buklod_ccs_private.term_reviews(id,appointment_id,kind,requester,reason,expected_expiry) values(p_id,p_appointment,p_kind,u,n,seat.expires_at);
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'TERM_'||p_kind||'_REQUESTED',p_id);
 return p_id;
end $term$;
create function public.buklod_ccs_term_respond_v1(p_id uuid,p_response text) returns void
language plpgsql security definer set search_path='' as $response$
declare u uuid:=auth.uid(); n text:=btrim(p_response);
begin
 if u is null or n is null or char_length(n) not between 10 and 2000 then raise exception 'Response required';end if;
 update buklod_ccs_private.term_reviews tr set response=n,responded_at=now()
 where tr.id=p_id and tr.kind='REVOKE' and tr.status='PENDING' and exists(select 1 from buklod_ccs_private.appointments a where a.id=tr.appointment_id and a.holder=u);
 if not found then raise exception 'Own pending notice required' using errcode='42501';end if;
end $response$;
create function public.buklod_ccs_term_decide_v1(p_id uuid,p_accept boolean,p_note text) returns void
language plpgsql security definer set search_path='' as $decision$
declare u uuid:=auth.uid(); n text:=btrim(p_note); tr buklod_ccs_private.term_reviews%rowtype; seat buklod_ccs_private.appointments%rowtype; target uuid;
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) or p_accept is null or n is null or char_length(n) not between 20 and 2000 then raise exception 'Independent decision required' using errcode='42501';end if;
 select appointment_id into target from buklod_ccs_private.term_reviews where id=p_id;
 select * into seat from buklod_ccs_private.appointments where id=target for update;
 if not found or seat.holder=u then raise exception 'Forbidden' using errcode='42501';end if;
 select * into tr from buklod_ccs_private.term_reviews where id=p_id for update;
 if not found or tr.requester=u then raise exception 'Independent reviewer required' using errcode='42501';end if;
 if tr.status<>'PENDING' then
  if tr.reviewer=u and tr.decision_note=n and tr.status=(case when p_accept then 'APPROVED' else 'DECLINED' end) then return;end if;
  raise exception 'Review already closed';
 end if;
 if p_accept then
  if seat.status not in ('ACTIVE','LEAVE') or seat.expires_at<=now() or seat.expires_at is distinct from tr.expected_expiry then raise exception 'Appointment changed; review cannot be applied';end if;
  if tr.kind='RENEW' then
   if not exists(select 1 from public.buklod_scope_memberships where user_id=seat.holder and scope_id=seat.scope_id and membership_status='ACTIVE') then raise exception 'Active location membership required';end if;
   update buklod_ccs_private.appointments set expires_at=seat.expires_at+interval '1 year' where id=seat.id;
  else
   -- No early revocation even if a response was submitted. Ordinary notice period is seven days.
   if tr.created_at>now()-interval '7 days' then raise exception 'Seven-day notice period not completed';end if;
   update buklod_ccs_private.appointments set status='REVOKED' where id=seat.id;
   update buklod_ccs_private.appointment_credentials set enabled=false where appointment_id=seat.id;
  end if;
 end if;
 update buklod_ccs_private.term_reviews set status=case when p_accept then 'APPROVED' else 'DECLINED' end,reviewer=u,decision_note=n,decided_at=now() where id=p_id;
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'TERM_DECISION',p_id);
end $decision$;
create function public.buklod_ccs_term_withdraw_v1(p_id uuid) returns void
language plpgsql security definer set search_path='' as $withdraw$
declare u uuid:=auth.uid();
begin
 if u is null then raise exception 'Forbidden' using errcode='42501';end if;
 update buklod_ccs_private.term_reviews set status='WITHDRAWN' where id=p_id and requester=u and status='PENDING';
 if not found and not exists(select 1 from buklod_ccs_private.term_reviews where id=p_id and requester=u and status='WITHDRAWN') then raise exception 'Own pending request required' using errcode='42501';end if;
end $withdraw$;
create function public.buklod_ccs_term_hub_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $hub$
declare u uuid:=auth.uid(); administrator boolean;
begin
 if u is null then raise exception 'Forbidden' using errcode='42501';end if;
 administrator:=coalesce(public.buklod_is_system_admin(),false);
 return jsonb_build_object('mine',coalesce((select jsonb_agg(to_jsonb(x)) from (select tr.id,tr.appointment_id,tr.kind,tr.status,tr.reason,tr.response,tr.decision_note,tr.created_at,s.name as territory from buklod_ccs_private.term_reviews tr join buklod_ccs_private.appointments a on a.id=tr.appointment_id join public.buklod_scopes s on s.id=a.scope_id where a.holder=u or tr.requester=u order by tr.created_at desc limit 50)x),'[]'::jsonb),
 'review',case when administrator then coalesce((select jsonb_agg(to_jsonb(x)) from (select tr.id,tr.appointment_id,tr.kind,tr.status,tr.reason,tr.response,tr.created_at,s.name as territory from buklod_ccs_private.term_reviews tr join buklod_ccs_private.appointments a on a.id=tr.appointment_id join public.buklod_scopes s on s.id=a.scope_id where tr.status='PENDING' and tr.requester<>u and a.holder<>u order by tr.created_at limit 100)x),'[]'::jsonb) else '[]'::jsonb end);
end $hub$;
revoke all on function public.buklod_ccs_term_request_v1(uuid,uuid,text,text),public.buklod_ccs_term_respond_v1(uuid,text),public.buklod_ccs_term_decide_v1(uuid,boolean,text),public.buklod_ccs_term_withdraw_v1(uuid),public.buklod_ccs_term_hub_v1() from public,anon,authenticated;
grant execute on function public.buklod_ccs_term_request_v1(uuid,uuid,text,text),public.buklod_ccs_term_respond_v1(uuid,text),public.buklod_ccs_term_decide_v1(uuid,boolean,text),public.buklod_ccs_term_withdraw_v1(uuid),public.buklod_ccs_term_hub_v1() to authenticated;
-- Optional personal milestone reminders; no background delivery, penalties or member tracking.
create table buklod_ccs_private.action_reminder_preferences(
 milestone_id uuid primary key references buklod_ccs_private.campaign_milestones(id) on delete cascade,
 holder uuid not null references auth.users(id),
 muted boolean not null default false, pause_until date,
 updated_at timestamptz not null default now()
);
alter table buklod_ccs_private.action_reminder_preferences enable row level security;
revoke all on buklod_ccs_private.action_reminder_preferences from public,anon,authenticated;
create function public.buklod_ccs_action_reminder_v1(p_id uuid,p_mode text) returns void
language plpgsql security definer set search_path='' as $reminder$
declare u uuid:=auth.uid(); today date:=(now() at time zone 'Asia/Manila')::date;
begin
 if u is null or p_mode is null or p_mode not in ('MUTE','RESUME','PAUSE_7_DAYS') then raise exception 'Invalid reminder request' using errcode='42501';end if;
 if not exists(select 1 from buklod_ccs_private.campaign_milestones m join buklod_ccs_private.campaigns c on c.id=m.campaign_id
  where m.id=p_id and m.status in ('OPEN','RETURNED') and c.owner_id=u and buklod_ccs_private.active_holder(u,c.appointment_id)
  and exists(select 1 from public.profiles p where p.id=u and p.is_active)) then raise exception 'Own open campaign milestone required' using errcode='42501';end if;
 insert into buklod_ccs_private.action_reminder_preferences(milestone_id,holder,muted,pause_until)
 values(p_id,u,p_mode='MUTE',case when p_mode='PAUSE_7_DAYS' then today+7 else null end)
 on conflict(milestone_id) do update set muted=excluded.muted,pause_until=excluded.pause_until,updated_at=now()
 where buklod_ccs_private.action_reminder_preferences.holder=u;
 if not found then raise exception 'Reminder ownership conflict' using errcode='42501';end if;
end $reminder$;
revoke all on function public.buklod_ccs_action_reminder_v1(uuid,text) from public,anon,authenticated;
grant execute on function public.buklod_ccs_action_reminder_v1(uuid,text) to authenticated;
-- Personal Action Tracker projection, not a second assignment ledger.
-- No LOCAL permission expansion, other-member data, welfare or finance data.
create function public.buklod_ccs_my_action_tasks_v1(p_filter text default 'open',p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $tasks$
declare u uuid:=auth.uid(); today date:=(now() at time zone 'Asia/Manila')::date; off integer;
begin
 if u is null then raise exception 'Sign in required' using errcode='42501';end if;
 if p_filter is null or p_filter not in ('all','open','overdue','review','completed','closed') or p_offset is null or p_offset<0 or p_offset>10000 then raise exception 'Invalid task filter or page';end if;
 off:=p_offset;
 return (with eligible as (
  select m.id,c.title as campaign_title,m.title,m.deliverable,m.due_date,m.status,
   (m.status in ('OPEN','RETURNED') and m.due_date<today) as overdue,
   coalesce(r.muted,false) as reminder_muted,r.pause_until,
   (m.status in ('OPEN','RETURNED') and m.due_date<=today+3 and not coalesce(r.muted,false) and (r.pause_until is null or r.pause_until<=today)) as reminder_due
  from buklod_ccs_private.campaign_milestones m join buklod_ccs_private.campaigns c on c.id=m.campaign_id
  left join buklod_ccs_private.action_reminder_preferences r on r.milestone_id=m.id and r.holder=u
  where c.owner_id=u and buklod_ccs_private.active_holder(u,c.appointment_id)
   and exists(select 1 from public.profiles p where p.id=u and p.is_active)
   and (p_filter='all' or (p_filter='open' and m.status in ('OPEN','RETURNED'))
    or (p_filter='overdue' and m.status in ('OPEN','RETURNED') and m.due_date<today)
    or (p_filter='review' and m.status='SUBMITTED') or (p_filter='completed' and m.status='VERIFIED')
    or (p_filter='closed' and m.status='CANCELLED'))
 ), page as (select * from eligible order by due_date,id offset off limit 50)
 select jsonb_build_object('total',(select count(*) from eligible),
 'tasks',coalesce((select jsonb_agg(to_jsonb(page) order by due_date,id) from page),'[]'::jsonb)));
end $tasks$;
revoke all on function public.buklod_ccs_my_action_tasks_v1(text,integer) from public,anon,authenticated;
grant execute on function public.buklod_ccs_my_action_tasks_v1(text,integer) to authenticated;
commit;
