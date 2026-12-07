-- Standby only; no activation, rule registration, backfill or production write.
begin;
create table buklod_ccs_private.service_bp_config (
 singleton boolean primary key default true check(singleton), enabled boolean not null default false,
 activated_at timestamptz, check(not enabled or activated_at is not null)
);
insert into buklod_ccs_private.service_bp_config(singleton) values(true);
create table buklod_ccs_private.service_bp_receipts (
 id uuid primary key default gen_random_uuid(), holder uuid not null references auth.users(id),
 kind text not null check(kind in ('ACTIVITY','ORIENTATION')), source_key text not null,
 source_id uuid, points integer not null check(points in (50,100)),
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
declare u uuid:=auth.uid(); cfg buklod_ccs_private.service_bp_config%rowtype; c buklod_ccs_private.campaigns%rowtype;
 k text; activity text; pts integer; evidence_at timestamptz; l_id uuid; prior buklod_ccs_private.service_bp_receipts%rowtype; n text:=btrim(p_note);
begin
 if u is null or not coalesce(public.buklod_is_system_admin(),false) or p_holder is null or p_holder=u or coalesce(public.buklod_is_official_system_admin(p_holder),true) then raise exception 'Forbidden' using errcode='42501';end if;
 if n is null or char_length(n) not between 20 and 2000 then raise exception 'Verified evidence note required';end if;
 if p_kind='ACTIVITY' and p_source is not null then
  k:='ccs:activity:'||p_source::text; activity:='ccs_service_activity'; pts:=100;
 elsif p_kind='ORIENTATION' and p_source is null then
  k:='ccs:orientation:CCS-ORIENTATION-1';activity:='ccs_service_orientation';pts:=50;
 else raise exception 'Unsupported source';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ccs-service-bp:'||p_holder::text,0));
 select * into prior from buklod_ccs_private.service_bp_receipts where holder=p_holder and source_key=k;
 if found then return prior.ledger_id;end if;
 select * into cfg from buklod_ccs_private.service_bp_config where singleton;
 if not coalesce(cfg.enabled,false) or cfg.activated_at is null or cfg.activated_at>now() then raise exception 'Service BP disabled';end if;
 perform 1 from public.profiles where id=p_holder and is_active for update;
 if not found or not exists(select 1 from buklod_ccs_private.appointments a where a.holder=p_holder and buklod_ccs_private.active_holder(p_holder,a.id)) then raise exception 'Active coordinator required';end if;
 if p_kind='ACTIVITY' then
  select * into c from buklod_ccs_private.campaigns where id=p_source for update;
  if not found or c.owner_id<>p_holder or c.kind<>'COMMUNITY_EVENT' or c.status<>'VERIFIED' or c.reviewed_by is null or c.reviewed_by=p_holder or c.created_at<cfg.activated_at then raise exception 'Verified post-activation activity required';end if;
  evidence_at:=c.updated_at;
 else
  select completed_at into evidence_at from buklod_ccs_private.orientation_completion where holder=p_holder and version='CCS-ORIENTATION-1';
 end if;
 if evidence_at is null or evidence_at<cfg.activated_at or evidence_at>now() then raise exception 'Verified post-activation evidence required';end if;
 if not exists(select 1 from public.buklod_point_rules where activity_type=activity and is_active and base_points=pts and coalesce(max_points_per_event,pts)>=pts) then raise exception 'Canonical BP rule not approved';end if;
 -- Provisional service cap, includes voided receipts to prevent reward cycling.
 if coalesce((select sum(points) from buklod_ccs_private.service_bp_receipts where holder=p_holder and (created_at at time zone 'Asia/Manila')::date=(now() at time zone 'Asia/Manila')::date),0)+pts>150
 or coalesce((select sum(points) from buklod_ccs_private.service_bp_receipts where holder=p_holder and created_at>=date_trunc('week',now() at time zone 'Asia/Manila') at time zone 'Asia/Manila'),0)+pts>350 then raise exception 'Service award cap reached';end if;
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
commit;
