-- Standby only; no activation, rule registration, backfill or production write.
begin;
create table buklod_ccs_private.service_bp_config (
 singleton boolean primary key default true check(singleton), enabled boolean not null default false,
 activated_at timestamptz, exceptional_enabled boolean not null default false,
 routine_daily_cap integer not null default 150 check(routine_daily_cap>0), routine_weekly_cap integer not null default 350 check(routine_weekly_cap>=routine_daily_cap),
 exceptional_monthly_cap integer not null default 700 check(exceptional_monthly_cap>=0),
 check(not enabled or activated_at is not null), check(not exceptional_enabled or enabled)
);
insert into buklod_ccs_private.service_bp_config(singleton) values(true);
create table buklod_ccs_private.service_bp_receipts (
 id uuid primary key default gen_random_uuid(), holder uuid not null references auth.users(id),
 kind text not null check(kind in ('ACTIVITY','ORIENTATION','WEEKLY_REPORT','MONTHLY_REPORT','RESOLVED_CONCERN','VOLUNTEER_DEVELOPMENT','OUTSTANDING_MONTHLY','EXCEPTIONAL_PROJECT')), source_key text not null,
 source_id uuid, points integer not null check(points in (20,25,30,50,100,200,500)),
 ledger_id uuid unique not null references public.buklod_points_ledger(id),
 reviewed_by uuid not null, evidence_note text not null, created_at timestamptz not null default now(),
 state text not null default 'CREDITED' check(state in ('CREDITED','VOIDED','FINANCE_REVIEW')),
 reversal_by uuid, reversal_note text, reversed_at timestamptz,
 unique(holder,source_key),check(holder<>reviewed_by)
);
alter table buklod_ccs_private.service_bp_config enable row level security;
alter table buklod_ccs_private.service_bp_receipts enable row level security;
revoke all on buklod_ccs_private.service_bp_config,buklod_ccs_private.service_bp_receipts from public,anon,authenticated;
-- Owner-derived, verified source, active rule and conservative initial cap; no client-supplied points.
create function public.buklod_ccs_admin_award_service_bp_v1(p_holder uuid,p_kind text,p_source uuid,p_note text) returns uuid
language plpgsql security definer set search_path='' as $award$
declare u uuid:=auth.uid(); cfg buklod_ccs_private.service_bp_config%rowtype; campaign_row buklod_ccs_private.campaigns%rowtype;
 k text; activity text; pts integer; evidence_at timestamptz; rule_row public.buklod_point_rules%rowtype; evidence_row record; exceptional boolean:=false; l_id uuid; prior buklod_ccs_private.service_bp_receipts%rowtype; n text:=btrim(p_note);
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) or p_holder is null or p_holder=u or coalesce(public.buklod_is_official_system_admin(p_holder),true) then raise exception 'Forbidden' using errcode='42501';end if;
 if n is null or char_length(n) not between 20 and 2000 then raise exception 'Verified evidence note required';end if;
 if p_kind='ACTIVITY' and p_source is not null then
  k:='ccs:activity:'||p_source::text; activity:='ccs_service_activity'; pts:=100;
 elsif p_kind='ORIENTATION' and p_source is null then
  k:='ccs:orientation:CCS-ORIENTATION-1';activity:='ccs_service_orientation';pts:=50;
 elsif p_kind in ('WEEKLY_REPORT','MONTHLY_REPORT','RESOLVED_CONCERN','VOLUNTEER_DEVELOPMENT','OUTSTANDING_MONTHLY','EXCEPTIONAL_PROJECT') and p_source is not null then
  k:='ccs:evidence:'||p_source::text;activity:='ccs_service_'||lower(p_kind);
  pts:=case p_kind when 'WEEKLY_REPORT' then 20 when 'MONTHLY_REPORT' then 50 when 'RESOLVED_CONCERN' then 30 when 'VOLUNTEER_DEVELOPMENT' then 25 when 'OUTSTANDING_MONTHLY' then 200 when 'EXCEPTIONAL_PROJECT' then 500 end;
  exceptional:=p_kind in ('OUTSTANDING_MONTHLY','EXCEPTIONAL_PROJECT');
 else raise exception 'Unsupported source';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ccs-service-bp:'||p_holder::text,0));
 select * into prior from buklod_ccs_private.service_bp_receipts where holder=p_holder and source_key=k;
 if found then
  if prior.kind<>p_kind or prior.source_id is distinct from p_source then raise exception 'Reward source conflict';end if;
  return prior.ledger_id;
 end if;
 select * into cfg from buklod_ccs_private.service_bp_config where singleton;
 if not coalesce(cfg.enabled,false) or cfg.activated_at is null or cfg.activated_at>now() then raise exception 'Service BP disabled';end if;
 if exceptional and not cfg.exceptional_enabled then raise exception 'Exceptional service BP disabled';end if;
 perform 1 from public.profiles where id=p_holder and is_active for update;
 if not found or not exists(select 1 from buklod_ccs_private.appointments a where a.holder=p_holder and buklod_ccs_private.active_holder(p_holder,a.id)) then raise exception 'Active coordinator required';end if;
 if p_kind='ACTIVITY' then
  select * into campaign_row from buklod_ccs_private.campaigns where id=p_source for update;
  if not found or campaign_row.owner_id<>p_holder or campaign_row.kind<>'COMMUNITY_EVENT' or campaign_row.status<>'VERIFIED' or campaign_row.reviewed_by is null or campaign_row.reviewed_by=p_holder or campaign_row.created_at<cfg.activated_at then raise exception 'Verified post-activation activity required';end if;
  if exists(select 1 from buklod_ccs_private.service_evidence_requests pending_evidence where pending_evidence.campaign_id=p_source and pending_evidence.status in ('PENDING','VERIFIED')) then raise exception 'Campaign reserved for other service evidence';end if;
  evidence_at:=campaign_row.updated_at;
 elsif p_kind='ORIENTATION' then
  select completed_at into evidence_at from buklod_ccs_private.orientation_completion where holder=p_holder and version='CCS-ORIENTATION-1';
 else
  select * into evidence_row from buklod_ccs_private.service_evidence_requests where id=p_source for update;
  if not found or evidence_row.holder<>p_holder or evidence_row.kind<>p_kind or evidence_row.proposed_bp<>pts or evidence_row.status<>'VERIFIED' or evidence_row.reviewer is null or evidence_row.reviewer in (u,p_holder) or evidence_row.created_at<cfg.activated_at or not buklod_ccs_private.active_holder(p_holder,evidence_row.appointment_id) then raise exception 'Independently verified post-activation service evidence required';end if;
  if evidence_row.campaign_id is not null and (not exists(select 1 from buklod_ccs_private.campaigns campaign_check where campaign_check.id=evidence_row.campaign_id and campaign_check.owner_id=p_holder and campaign_check.appointment_id=evidence_row.appointment_id and campaign_check.status='VERIFIED' and campaign_check.created_at>=cfg.activated_at) or exists(select 1 from buklod_ccs_private.service_bp_receipts r where r.holder=p_holder and r.source_id=evidence_row.campaign_id)) then raise exception 'Campaign evidence unavailable';end if;
  if p_kind='VOLUNTEER_DEVELOPMENT' and not exists(select 1 from buklod_ccs_private.volunteers v where v.campaign_id=evidence_row.campaign_id) then raise exception 'Volunteer evidence unavailable';end if;
  evidence_at:=evidence_row.reviewed_at;
 end if;
 if evidence_at is null or evidence_at<cfg.activated_at or evidence_at>now() then raise exception 'Verified post-activation evidence required';end if;
 select * into rule_row from public.buklod_point_rules where activity_type=activity and is_active and base_points=pts and coalesce(max_points_per_event,pts)>=pts;
 if not found then raise exception 'Canonical BP rule not approved';end if;
 -- Enforce canonical per-activity limits, including credits from any other writer.
 if rule_row.daily_cap_points is not null and coalesce((select sum(points) from public.buklod_points_ledger where user_id=p_holder and direction='credit' and activity_type=activity and (created_at at time zone 'Asia/Manila')::date=(now() at time zone 'Asia/Manila')::date),0)+pts>rule_row.daily_cap_points then raise exception 'Canonical daily BP cap reached';end if;
 if rule_row.weekly_cap_points is not null and coalesce((select sum(points) from public.buklod_points_ledger where user_id=p_holder and direction='credit' and activity_type=activity and created_at>=date_trunc('week',now() at time zone 'Asia/Manila') at time zone 'Asia/Manila'),0)+pts>rule_row.weekly_cap_points then raise exception 'Canonical weekly BP cap reached';end if;
 -- Provisional caps are configurable only by release operator, not client RPCs.
 -- Voided awards count toward limits to prevent cycling.
 if exceptional then
  if exists(select 1 from buklod_ccs_private.service_bp_receipts where holder=p_holder and kind=p_kind and created_at>=date_trunc('month',now() at time zone 'Asia/Manila') at time zone 'Asia/Manila')
   or coalesce((select sum(points) from buklod_ccs_private.service_bp_receipts where holder=p_holder and kind in ('OUTSTANDING_MONTHLY','EXCEPTIONAL_PROJECT') and created_at>=date_trunc('month',now() at time zone 'Asia/Manila') at time zone 'Asia/Manila'),0)+pts>cfg.exceptional_monthly_cap then raise exception 'Exceptional monthly cap reached';end if;
 else
  if coalesce((select sum(points) from buklod_ccs_private.service_bp_receipts where holder=p_holder and kind not in ('OUTSTANDING_MONTHLY','EXCEPTIONAL_PROJECT') and (created_at at time zone 'Asia/Manila')::date=(now() at time zone 'Asia/Manila')::date),0)+pts>cfg.routine_daily_cap
   or coalesce((select sum(points) from buklod_ccs_private.service_bp_receipts where holder=p_holder and kind not in ('OUTSTANDING_MONTHLY','EXCEPTIONAL_PROJECT') and created_at>=date_trunc('week',now() at time zone 'Asia/Manila') at time zone 'Asia/Manila'),0)+pts>cfg.routine_weekly_cap then raise exception 'Service award cap reached';end if;
 end if;
 if exists(select 1 from public.buklod_points_ledger where user_id=p_holder and source_key=k) then raise exception 'Existing canonical source requires reconciliation';end if;
 -- Existing canonical triggers create the ordinary pending claim event.
 insert into public.buklod_points_ledger(user_id,direction,points,activity_type,source_key,source_id,description,awarded_by,claim_state)
 values(p_holder,'credit',pts,activity,k,p_source,'Verified coordinator service',u,'pending') returning id into l_id;
 insert into buklod_ccs_private.service_bp_receipts(holder,kind,source_key,source_id,points,ledger_id,reviewed_by,evidence_note)
 values(p_holder,p_kind,k,p_source,pts,l_id,u,n);
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'SERVICE_BP_AWARDED',l_id);
 return l_id;
end $award$;
-- Final invalidation must be reviewed by an independent admin; never debit a claimed award blindly.
create function public.buklod_ccs_admin_invalidate_service_bp_v1(p_ledger uuid,p_reason text) returns text
language plpgsql security definer set search_path='' as $reverse$
declare u uuid:=auth.uid(); rec buklod_ccs_private.service_bp_receipts%rowtype; l public.buklod_points_ledger%rowtype; n text:=btrim(p_reason); disposition text;
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) or n is null or char_length(n) not between 20 and 2000 then raise exception 'Independent evidence review required' using errcode='42501';end if;
 select * into rec from buklod_ccs_private.service_bp_receipts where ledger_id=p_ledger;
 if not found or rec.holder=u or rec.reviewed_by=u then raise exception 'Independent reviewer required' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ccs-service-bp:'||rec.holder::text,0));
 select * into rec from buklod_ccs_private.service_bp_receipts where ledger_id=p_ledger for update;
 if rec.state<>'CREDITED' then return rec.state;end if;
 -- Match canonical claim lock order: profile -> reward event -> ledger.
 perform 1 from public.profiles where id=rec.holder for update;
 perform 1 from public.buklod_reward_events where source_point_id=p_ledger and user_id=rec.holder for update;
 select * into l from public.buklod_points_ledger where id=p_ledger for update;
 if not found or l.user_id<>rec.holder or l.direction<>'credit' or l.points<>rec.points or l.source_key<>rec.source_key then raise exception 'Canonical receipt mismatch';end if;
 if l.claim_state='pending' then
  update public.buklod_points_ledger set claim_state='voided' where id=p_ledger and claim_state='pending';
  update public.buklod_reward_events set claimed_at=coalesce(claimed_at,now()) where source_point_id=p_ledger and user_id=rec.holder;
  disposition:='VOIDED';
 elsif l.claim_state='voided' then disposition:='VOIDED';
 else disposition:='FINANCE_REVIEW';end if;
 update buklod_ccs_private.service_bp_receipts set state=disposition,reversal_by=u,reversal_note=n,reversed_at=now() where ledger_id=p_ledger;
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'SERVICE_BP_'||disposition,p_ledger);
 return disposition;
end $reverse$;
create function public.buklod_ccs_my_service_bp_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $view$
declare u uuid:=auth.uid();
begin
 if u is null then raise exception 'Forbidden' using errcode='42501';end if;
 return jsonb_build_object('enabled',coalesce((select enabled from buklod_ccs_private.service_bp_config where singleton),false),
 'receipts',coalesce((select jsonb_agg(to_jsonb(x)) from (select r.kind,r.points,r.state,l.claim_state,r.created_at from buklod_ccs_private.service_bp_receipts r join public.buklod_points_ledger l on l.id=r.ledger_id where r.holder=u order by r.created_at desc limit 50)x),'[]'::jsonb));
end $view$;
revoke all on function public.buklod_ccs_admin_award_service_bp_v1(uuid,text,uuid,text),public.buklod_ccs_admin_invalidate_service_bp_v1(uuid,text),public.buklod_ccs_my_service_bp_v1() from public,anon,authenticated;
grant execute on function public.buklod_ccs_admin_award_service_bp_v1(uuid,text,uuid,text),public.buklod_ccs_admin_invalidate_service_bp_v1(uuid,text),public.buklod_ccs_my_service_bp_v1() to authenticated;
-- Service evidence review: not a points ledger. Additional categories stay non-payable
-- until the canonical per-category rule, caps, and reversal semantics are approved.
create table buklod_ccs_private.service_evidence_requests (
 id uuid primary key, appointment_id uuid not null references buklod_ccs_private.appointments(id),
 holder uuid not null references auth.users(id), kind text not null check(kind in ('WEEKLY_REPORT','MONTHLY_REPORT','RESOLVED_CONCERN','VOLUNTEER_DEVELOPMENT','OUTSTANDING_MONTHLY','EXCEPTIONAL_PROJECT')),
 period_start date, campaign_id uuid references buklod_ccs_private.campaigns(id),
 evidence_ref text, description text not null check(char_length(description) between 30 and 2000),
 proposed_bp integer not null, status text not null default 'PENDING' check(status in ('PENDING','VERIFIED','DECLINED','WITHDRAWN')),
 reviewer uuid references auth.users(id), review_note text, reviewed_at timestamptz, created_at timestamptz not null default now(),
 check(reviewer is null or reviewer<>holder),
 check((kind in ('WEEKLY_REPORT','MONTHLY_REPORT','OUTSTANDING_MONTHLY'))=(period_start is not null)),
 check((kind in ('VOLUNTEER_DEVELOPMENT','EXCEPTIONAL_PROJECT'))=(campaign_id is not null)),
 check((kind='RESOLVED_CONCERN')=(evidence_ref is not null)),
 check((kind,proposed_bp) in (('WEEKLY_REPORT',20),('MONTHLY_REPORT',50),('RESOLVED_CONCERN',30),('VOLUNTEER_DEVELOPMENT',25),('OUTSTANDING_MONTHLY',200),('EXCEPTIONAL_PROJECT',500)))
);
create unique index ccs_service_period_unique on buklod_ccs_private.service_evidence_requests(holder,kind,period_start) where period_start is not null and status in ('PENDING','VERIFIED');
create unique index ccs_service_campaign_unique on buklod_ccs_private.service_evidence_requests(campaign_id) where campaign_id is not null and status in ('PENDING','VERIFIED');
create unique index ccs_service_concern_unique on buklod_ccs_private.service_evidence_requests(evidence_ref) where evidence_ref is not null and status in ('PENDING','VERIFIED');
alter table buklod_ccs_private.service_evidence_requests enable row level security;
revoke all on buklod_ccs_private.service_evidence_requests from public,anon,authenticated;
create function public.buklod_ccs_submit_service_evidence_v1(p_id uuid,p_appointment uuid,p_kind text,p_period date,p_campaign uuid,p_ref text,p_description text) returns uuid
language plpgsql security definer set search_path='' as $evidence$
declare u uuid:=auth.uid(); d text:=btrim(p_description); f text:=nullif(upper(btrim(p_ref)),''); prior buklod_ccs_private.service_evidence_requests%rowtype; pts integer; today date:=(now() at time zone 'Asia/Manila')::date;
begin
 if u is null or coalesce(public.buklod_is_official_system_admin(u),true) or not buklod_ccs_private.active_holder(u,p_appointment) then raise exception 'Active non-admin coordinator required' using errcode='42501';end if;
 pts:=case p_kind when 'WEEKLY_REPORT' then 20 when 'MONTHLY_REPORT' then 50 when 'RESOLVED_CONCERN' then 30 when 'VOLUNTEER_DEVELOPMENT' then 25 when 'OUTSTANDING_MONTHLY' then 200 when 'EXCEPTIONAL_PROJECT' then 500 else null end;
 if p_id is null or pts is null or d is null or char_length(d) not between 30 and 2000 then raise exception 'Valid service evidence required';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ccs-service-bp:'||u::text,0));
 select * into prior from buklod_ccs_private.service_evidence_requests where id=p_id;
 if found then
  if prior.holder=u and prior.appointment_id=p_appointment and prior.kind=p_kind and prior.period_start is not distinct from p_period and prior.campaign_id is not distinct from p_campaign and prior.evidence_ref is not distinct from f and prior.description=d then return p_id;end if;
  raise exception 'Request conflict';
 end if;
 if p_kind in ('WEEKLY_REPORT','MONTHLY_REPORT','OUTSTANDING_MONTHLY') then
  if p_period is null or p_campaign is not null or f is not null or p_period<today-90 then raise exception 'Invalid reporting period';end if;
  if p_kind='WEEKLY_REPORT' then
   if extract(isodow from p_period)<>1 or p_period+7>today then raise exception 'Completed Monday-based week required';end if;
  elsif extract(day from p_period)<>1 or (p_period+interval '1 month')::date>today then raise exception 'Completed calendar month required';end if;
  if not exists(select 1 from buklod_ccs_private.appointments a where a.id=p_appointment and a.appointed_at::date<=case when p_kind='WEEKLY_REPORT' then p_period+6 else (p_period+interval '1 month'-interval '1 day')::date end) then raise exception 'Report predates appointment';end if;
 elsif p_kind in ('VOLUNTEER_DEVELOPMENT','EXCEPTIONAL_PROJECT') then
  if p_period is not null or p_campaign is null or f is not null or not exists(select 1 from buklod_ccs_private.campaigns c where c.id=p_campaign and c.owner_id=u and c.appointment_id=p_appointment and c.status='VERIFIED' and c.reviewed_by is not null and c.reviewed_by<>u) then raise exception 'Verified owned campaign required';end if;
  if p_kind='VOLUNTEER_DEVELOPMENT' and not exists(select 1 from buklod_ccs_private.volunteers v where v.campaign_id=p_campaign) then raise exception 'Consent-based volunteer participation required';end if;
  if exists(select 1 from buklod_ccs_private.service_bp_receipts where holder=u and source_id=p_campaign) then raise exception 'Campaign already used for service reward';end if;
 else
  if p_period is not null or p_campaign is not null or f is null or f !~ '^[A-Z0-9_-]{8,100}$' then raise exception 'Non-confidential community assistance evidence reference required';end if;
 end if;
 if (select count(*) from buklod_ccs_private.service_evidence_requests where holder=u and created_at>now()-interval '1 day')>=5 then raise exception 'Daily evidence request limit';end if;
 insert into buklod_ccs_private.service_evidence_requests(id,appointment_id,holder,kind,period_start,campaign_id,evidence_ref,description,proposed_bp) values(p_id,p_appointment,u,p_kind,p_period,p_campaign,f,d,pts);
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'SERVICE_EVIDENCE_SUBMITTED',p_id);
 return p_id;
end $evidence$;
create function public.buklod_ccs_review_service_evidence_v1(p_id uuid,p_accept boolean,p_note text) returns void
language plpgsql security definer set search_path='' as $review$
declare u uuid:=auth.uid(); e buklod_ccs_private.service_evidence_requests%rowtype; n text:=btrim(p_note);
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) or p_accept is null or n is null or char_length(n) not between 30 and 2000 then raise exception 'Independent documented review required' using errcode='42501';end if;
 select * into e from buklod_ccs_private.service_evidence_requests where id=p_id for update;
 if not found or e.holder=u then raise exception 'Forbidden' using errcode='42501';end if;
 if e.status=(case when p_accept then 'VERIFIED' else 'DECLINED' end) and e.reviewer=u and e.review_note=n then return;end if;
 if e.status<>'PENDING' then raise exception 'Evidence already reviewed';end if;
 if p_accept and e.campaign_id is not null and (not exists(select 1 from buklod_ccs_private.campaigns c where c.id=e.campaign_id and c.owner_id=e.holder and c.status='VERIFIED') or exists(select 1 from buklod_ccs_private.service_bp_receipts r where r.holder=e.holder and r.source_id=e.campaign_id)) then raise exception 'Campaign evidence unavailable';end if;
 update buklod_ccs_private.service_evidence_requests set status=case when p_accept then 'VERIFIED' else 'DECLINED' end,reviewer=u,review_note=n,reviewed_at=now() where id=p_id;
 insert into buklod_ccs_private.audit(actor,action,record_id) values(u,'SERVICE_EVIDENCE_REVIEWED',p_id);
end $review$;
create function public.buklod_ccs_withdraw_service_evidence_v1(p_id uuid) returns void
language plpgsql security definer set search_path='' as $withdraw$
declare u uuid:=auth.uid();
begin
 if u is null then raise exception 'Forbidden' using errcode='42501';end if;
 update buklod_ccs_private.service_evidence_requests set status='WITHDRAWN' where id=p_id and holder=u and status='PENDING';
 if not found and not exists(select 1 from buklod_ccs_private.service_evidence_requests where id=p_id and holder=u and status='WITHDRAWN') then raise exception 'Pending own evidence required' using errcode='42501';end if;
end $withdraw$;
create function public.buklod_ccs_service_review_hub_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $hub$
declare u uuid:=auth.uid(); administrator boolean;
begin
 if u is null then raise exception 'Forbidden' using errcode='42501';end if;
 administrator:=coalesce(public.buklod_is_system_admin(),false);
 return jsonb_build_object(
 'enabled',coalesce((select enabled from buklod_ccs_private.service_bp_config where singleton),false),
 'exceptional_enabled',coalesce((select exceptional_enabled from buklod_ccs_private.service_bp_config where singleton),false),
 'mine',coalesce((select jsonb_agg(to_jsonb(x)) from (select id,kind,period_start,campaign_id,evidence_ref,description,proposed_bp,status,review_note from buklod_ccs_private.service_evidence_requests where holder=u order by created_at desc limit 50)x),'[]'::jsonb),
 'review',case when administrator then coalesce((select jsonb_agg(to_jsonb(x)) from (select id,kind,period_start,campaign_id,evidence_ref,description,proposed_bp,status,holder from buklod_ccs_private.service_evidence_requests where holder<>u and status='PENDING' order by created_at limit 100)x),'[]'::jsonb) else '[]'::jsonb end,
 'awardable',case when administrator then coalesce((select jsonb_agg(to_jsonb(x)) from (
 select c.owner_id as holder,'ACTIVITY'::text as kind,c.id as source_id,c.title as label,100 as points from buklod_ccs_private.campaigns c where c.kind='COMMUNITY_EVENT' and c.status='VERIFIED' and c.owner_id<>u and buklod_ccs_private.active_holder(c.owner_id,c.appointment_id) and not coalesce(public.buklod_is_official_system_admin(c.owner_id),true) and not exists(select 1 from buklod_ccs_private.service_bp_receipts r where r.holder=c.owner_id and r.source_key='ccs:activity:'||c.id::text)
 union all
 select o.holder,'ORIENTATION',null::uuid,'Leadership orientation',50 from buklod_ccs_private.orientation_completion o where o.version='CCS-ORIENTATION-1' and o.holder<>u and not coalesce(public.buklod_is_official_system_admin(o.holder),true) and exists(select 1 from buklod_ccs_private.appointments a where a.holder=o.holder and buklod_ccs_private.active_holder(o.holder,a.id)) and not exists(select 1 from buklod_ccs_private.service_bp_receipts r where r.holder=o.holder and r.source_key='ccs:orientation:CCS-ORIENTATION-1')
 union all
 select e.holder,e.kind,e.id,e.kind||' — verified evidence',e.proposed_bp from buklod_ccs_private.service_evidence_requests e where e.status='VERIFIED' and e.reviewer<>u and e.holder<>u and buklod_ccs_private.active_holder(e.holder,e.appointment_id) and not coalesce(public.buklod_is_official_system_admin(e.holder),true) and not exists(select 1 from buklod_ccs_private.service_bp_receipts r where r.holder=e.holder and r.source_key='ccs:evidence:'||e.id::text)
 limit 100)x),'[]'::jsonb) else '[]'::jsonb end,
 'awards',case when administrator then coalesce((select jsonb_agg(to_jsonb(x)) from (select r.ledger_id,r.holder,r.kind,r.points,r.state,l.claim_state from buklod_ccs_private.service_bp_receipts r join public.buklod_points_ledger l on l.id=r.ledger_id where r.holder<>u and r.state='CREDITED' order by r.created_at desc limit 100)x),'[]'::jsonb) else '[]'::jsonb end);
end $hub$;
revoke all on function public.buklod_ccs_submit_service_evidence_v1(uuid,uuid,text,date,uuid,text,text),public.buklod_ccs_review_service_evidence_v1(uuid,boolean,text),public.buklod_ccs_withdraw_service_evidence_v1(uuid),public.buklod_ccs_service_review_hub_v1() from public,anon,authenticated;
grant execute on function public.buklod_ccs_submit_service_evidence_v1(uuid,uuid,text,date,uuid,text,text),public.buklod_ccs_review_service_evidence_v1(uuid,boolean,text),public.buklod_ccs_withdraw_service_evidence_v1(uuid),public.buklod_ccs_service_review_hub_v1() to authenticated;
commit;
