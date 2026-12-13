-- DEV release candidate only. Requires daily preview and monthly reconciliation SQL first.
-- Disabled-by-default cutover; no live activation or historic rewrites.
-- Do not install until complete provider report refresh, immutable daily corrections,
-- full participation coverage and isolated settlement/rollback QA are verified.
CREATE TABLE IF NOT EXISTS private.buklod_pf_daily_weight_cutover_v1(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 first_period_key text CHECK(first_period_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
 enabled boolean NOT NULL DEFAULT false,
 CHECK(NOT enabled OR first_period_key IS NOT NULL)
);
ALTER TABLE private.buklod_pf_daily_weight_cutover_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.buklod_pf_daily_weight_cutover_v1 FROM PUBLIC,anon,authenticated;
INSERT INTO private.buklod_pf_daily_weight_cutover_v1(singleton) VALUES(true) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS private.buklod_pf_daily_weight_month_locks_v1(
 period_key text PRIMARY KEY CHECK(period_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
 settlement_id uuid UNIQUE NOT NULL REFERENCES private.buklod_pf_settlements(id),
 frozen_at timestamptz NOT NULL DEFAULT now(),
 pool_centavos bigint NOT NULL CHECK(pool_centavos>=0),
 daily_evidence jsonb NOT NULL CHECK(jsonb_typeof(daily_evidence)='array'),
 allocation jsonb NOT NULL CHECK(jsonb_typeof(allocation)='array')
);
ALTER TABLE private.buklod_pf_daily_weight_month_locks_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.buklod_pf_daily_weight_month_locks_v1 FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.buklod_pf_daily_weight_lock_immutable_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $guard$ BEGIN RAISE EXCEPTION 'Final daily weight snapshot is immutable'; END $guard$;
REVOKE ALL ON FUNCTION private.buklod_pf_daily_weight_lock_immutable_v1() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS buklod_daily_weight_lock_immutable ON private.buklod_pf_daily_weight_month_locks_v1;
CREATE TRIGGER buklod_daily_weight_lock_immutable BEFORE UPDATE OR DELETE
 ON private.buklod_pf_daily_weight_month_locks_v1 FOR EACH ROW
 EXECUTE FUNCTION private.buklod_pf_daily_weight_lock_immutable_v1();

-- Called ONLY inside the existing canonical finalization transaction, after identity
-- and source checks. Frozen allocations, settlement and credits roll back together.
CREATE OR REPLACE FUNCTION private.buklod_pf_lock_daily_weight_month_v1(
 p_period_key text,p_settlement_id uuid,p_final_pool_centavos bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $lock$
DECLARE v_start date; v_end date; v_daily jsonb; v_weights jsonb; v_reserve numeric;
 v_count bigint; v_bad bigint; v_allocation jsonb; v_existing private.buklod_pf_daily_weight_month_locks_v1%rowtype;
BEGIN
 IF p_period_key IS NULL OR p_period_key !~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
    OR p_final_pool_centavos IS NULL OR p_final_pool_centavos<0 THEN
   RAISE EXCEPTION 'Invalid daily weight month';
 END IF;
 v_start:=(p_period_key||'-01')::date; v_end:=(v_start+interval '1 month')::date;
 IF (now() at time zone 'Asia/Manila')::date<v_end THEN RAISE EXCEPTION 'Month is not closed'; END IF;
 IF NOT EXISTS (SELECT 1 FROM private.buklod_pf_settlements s
   WHERE s.id=p_settlement_id AND s.period_key=p_period_key AND s.status='PREPARING') THEN
   RAISE EXCEPTION 'Canonical preparing settlement required';
 END IF;
 -- Same period lock as the canonical QMP finalizer; same advisory lock as
 -- the current trusted AdMob writer. New batch writer must honor this lock.
 PERFORM 1 FROM private.buklod_community_settlement_periods p
   WHERE p.period_key=p_period_key AND p.status='OPEN' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Open QMP period required'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(6149,pg_catalog.hashtext(p_period_key));
 SELECT * INTO v_existing FROM private.buklod_pf_daily_weight_month_locks_v1 m
 WHERE m.period_key=p_period_key;
 IF FOUND THEN
   IF v_existing.settlement_id<>p_settlement_id OR v_existing.pool_centavos<>p_final_pool_centavos THEN
     RAISE EXCEPTION 'Conflicting frozen month'; END IF;
   RETURN v_existing.allocation;
 END IF;
 -- One MVCC statement produces the evidence and weights from identical rows.
 WITH daily AS MATERIALIZED (SELECT * FROM private.buklod_pf_daily_qmp_preview_v1(p_period_key)),
 checks AS (
   SELECT count(DISTINCT d.activity_date) n,
     count(*) FILTER(WHERE d.status NOT IN ('PRELIMINARY_CLOSED_DAY','NO_QUALIFIED_QMP')
       OR d.pool_centavos IS NULL OR d.pool_centavos<0
       OR (d.status='PRELIMINARY_CLOSED_DAY' AND d.estimated_share_centavos IS NULL)) bad,
     coalesce(sum(d.pool_centavos) FILTER(WHERE d.status='NO_QUALIFIED_QMP' AND d.person_id IS NULL),0) reserve,
     coalesce(jsonb_agg(to_jsonb(d) ORDER BY d.activity_date,d.person_id),'[]'::jsonb) evidence
   FROM daily d
 ), weights AS (
   SELECT d.person_id,sum(d.estimated_share_centavos) estimated_centavos,
      sum(d.personal_qmp)::bigint qmp FROM daily d WHERE d.person_id IS NOT NULL GROUP BY d.person_id
 ), eligible AS (
   SELECT s.person_id,s.qualified_monthly_points qmp FROM private.buklod_pf_user_settlements s
   WHERE s.settlement_id=p_settlement_id
 ), discrepancies AS (
   SELECT count(*) n FROM weights w FULL JOIN eligible e USING(person_id)
   WHERE w.qmp IS DISTINCT FROM e.qmp
 )
 SELECT c.n,c.bad+x.n,c.reserve,c.evidence,
   coalesce((SELECT jsonb_agg(jsonb_build_object('person_id',w.person_id,'estimated_centavos',w.estimated_centavos)
       ORDER BY w.person_id) FROM weights w),'[]'::jsonb)
 INTO v_count,v_bad,v_reserve,v_daily,v_weights FROM checks c CROSS JOIN discrepancies x;
 IF v_count<>v_end-v_start OR v_bad<>0 THEN RAISE EXCEPTION 'Incomplete or unreconciled daily evidence'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.person_id NULLS LAST),'[]'::jsonb)
 INTO v_allocation FROM private.buklod_pf_reconcile_daily_weights_v1(v_weights,v_reserve,p_final_pool_centavos) a;
 INSERT INTO private.buklod_pf_daily_weight_month_locks_v1(period_key,settlement_id,pool_centavos,daily_evidence,allocation)
 VALUES(p_period_key,p_settlement_id,p_final_pool_centavos,v_daily,v_allocation);
 RETURN v_allocation;
END $lock$;
REVOKE ALL ON FUNCTION private.buklod_pf_lock_daily_weight_month_v1(text,uuid,bigint) FROM PUBLIC,anon,authenticated;

-- Canonical finalizer source reconciled with production definition (2026-12-07).
-- Existing authorization, eligibility, journal, profit, referrals, community funds,
-- legacy duplicate guards, idempotency, and closing logic preserved.
CREATE OR REPLACE FUNCTION public.admin_finalize_buklod_pf_month_v3(p_period_key text, p_idempotency_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid:=auth.uid();
  v_cfg private.buklod_pf_config%rowtype;
  v_start_date date;
  v_start timestamptz;
  v_end timestamptz;
  v_settlement private.buklod_pf_settlements%rowtype;

  v_prequal bigint:=0;
  v_qual_reserve_open bigint:=0;
  v_qual_reserve_close bigint:=0;
  v_one_time bigint:=0;
  v_prequal_retained bigint:=0;
  v_postqual bigint:=0;
  v_unattributed bigint:=0;
  v_normal bigint:=0;

  v_user_pool bigint:=0;
  v_total_points bigint:=0;
  v_user_distributed bigint:=0;
  v_user_reserve bigint:=0;
  v_user_residue bigint:=0;

  v_first_line bigint:=0;
  v_community bigint:=0;
  v_retained bigint:=0;

  v_operating bigint:=0;
  v_tax bigint:=0;
  v_net bigint:=0;

  v_row record;
  v_residue bigint;
  v_qperiod private.buklod_community_settlement_periods%rowtype;
  v_source_total_qmp bigint:=0;
  v_daily_weight_mode boolean:=false;
  v_daily_allocations jsonb;
begin
  if v_actor is null or not public.buklod_is_system_admin() then
    raise exception 'System Admin access required';
  end if;

  if trim(coalesce(p_period_key,'')) !~ '^[0-9]{4}-[0-9]{2}$' then
    raise exception 'Period key must be YYYY-MM';
  end if;

  if trim(coalesce(p_idempotency_key,''))='' then
    raise exception 'Idempotency key required';
  end if;

  select * into v_cfg
  from private.buklod_pf_config
  where singleton=true
  for share;

  if not v_cfg.economics_enabled or not v_cfg.settlement_enabled then
    raise exception 'Canonical financial settlement is disabled';
  end if;

  v_start_date:=to_date(p_period_key||'-01','YYYY-MM-DD');
  if to_char(v_start_date,'YYYY-MM')<>p_period_key then
    raise exception 'Invalid period key';
  end if;

  v_start:=v_start_date::timestamp at time zone 'Asia/Manila';
  v_end:=(v_start_date+interval '1 month')::timestamp at time zone 'Asia/Manila';

  -- A month may become an immutable revenue entitlement only after it ends.
  if now()<v_end then
    raise exception 'Cannot finalize an open QMP month';
  end if;

  select * into v_qperiod
  from private.buklod_community_settlement_periods
  where period_key=p_period_key for update;
  if v_qperiod.id is null or v_qperiod.starts_at<>v_start or v_qperiod.ends_at<>v_end then
    raise exception 'Matching Manila-calendar qualified QMP period is required';
  end if;
  if v_qperiod.status<>'OPEN' then
    -- Retrying a successfully finalized month must return the original
    -- settlement instead of creating credits or throwing a stale-period error.
    select * into v_settlement from private.buklod_pf_settlements
    where period_key=p_period_key and status='FINALIZED';
    if found then
      return jsonb_build_object('idempotent_replay',true,
        'settlement',to_jsonb(v_settlement));
    end if;
    raise exception 'Community QMP period was closed outside canonical Finance V3';
  end if;

  if exists(select 1
    from private.buklod_community_user_pool_periods legacy
    where legacy.settlement_period_id=v_qperiod.id)
    or exists(select 1
      from private.buklod_r38_economic_periods rp
      join private.buklod_r38_user_period_shares s on s.period_id=rp.id
      where rp.period_key=upper(p_period_key) and s.pool_key='BAYANIHAN') then
    raise exception 'Duplicate user revenue allocation blocked: legacy R38/Community pool exists';
  end if;
  if exists (
    select 1 from private.buklod_community_qmp_events e
    where e.settlement_period_id=v_qperiod.id
      and e.total_qmp>0 and e.state in ('HELD','PENDING')
  ) then
    raise exception 'Outstanding QMP reviews must be resolved before finalization';
  end if;

  -- AdMob-only distribution: sponsorship, sales, grants, donations and all
  -- other app revenue are excluded from the user/referred/community cash pool.
  -- Older source-backed rows with non-AdMob provenance fail closed, not silently
  -- counted or rewritten; finalized historical months replay above unchanged.
  if exists (
    select 1 from private.buklod_pf_finalized_value_ledger f
    where f.finalized_at>=v_start and f.finalized_at<v_end
      and f.gross_value_centavos>0
      and not private.buklod_is_verified_admob_source_v1(f.provider)
  ) or exists (
    select 1 from private.buklod_pf_financial_entries e
    where e.period_key=p_period_key and e.reconciliation_state='RECONCILED'
      and e.entry_type in ('UNATTRIBUTED_ELIGIBLE_REVENUE','REVENUE_REVERSAL')
      and not private.buklod_is_verified_admob_source_v1(e.source_system)
  ) then
    raise exception 'Only reconciled AdMob revenue can fund member settlement';
  end if;

  -- Never lock an eligible month forever using a zero-funded placeholder.
  -- At least one finalized per-person source or verified reconciled eligible
  -- platform revenue entry is required. Preliminary AdMob reports are not money.
  if not exists (
    select 1 from private.buklod_pf_finalized_value_ledger f
    where f.finalized_at>=v_start and f.finalized_at<v_end
      and f.gross_value_centavos>0
  ) and not exists (
    select 1 from private.buklod_pf_financial_entries e
    where e.period_key=p_period_key
      and e.entry_type='UNATTRIBUTED_ELIGIBLE_REVENUE'
      and e.direction='CREDIT'
      and e.reconciliation_state='RECONCILED'
      and e.amount_centavos>0
      and nullif(trim(coalesce(e.external_reference,'')),'') is not null
  ) then
    raise exception 'Verified source-backed eligible revenue is required for month finalization';
  end if;

  -- Authenticated active profiles are included independently of old
  -- per-person revenue qualification and referral activation gates.
  for v_row in
    select distinct q.user_id from private.buklod_community_qmp_accounts q
    where q.settlement_period_id=v_qperiod.id and q.qualified_qmp>0
      and not private.buklod_is_platform_official_v1(q.user_id)
  loop
    if private.buklod_pf_ensure_qmp_person_v1(v_row.user_id) is null then
      raise exception 'All qualified QMP identities must reconcile before settlement';
    end if;
  end loop;

  insert into private.buklod_pf_settlements(
    period_key,period_start,period_end,status,policy_version,idempotency_key,finalized_by
  )
  values(
    p_period_key,v_start,v_end,'PREPARING',v_cfg.policy_version,trim(p_idempotency_key),v_actor
  )
  on conflict(period_key) do nothing;

  select * into v_settlement
  from private.buklod_pf_settlements
  where period_key=p_period_key
  for update;

  if v_settlement.status='FINALIZED' then
    return jsonb_build_object(
      'idempotent_replay',true,
      'settlement',to_jsonb(v_settlement)
    );
  end if;

  if v_settlement.idempotency_key<>trim(p_idempotency_key) then
    raise exception 'Period is already being prepared under a different idempotency key';
  end if;

  delete from private.buklod_pf_user_settlements where settlement_id=v_settlement.id;
  delete from private.buklod_pf_referral_settlements where settlement_id=v_settlement.id;
  delete from private.buklod_pf_community_settlements where settlement_id=v_settlement.id;
  delete from private.buklod_pf_user_pool_reserve where settlement_id=v_settlement.id;

  select coalesce(sum(qualification_value_centavos),0)::bigint,
         coalesce(sum(post_qualification_value_centavos),0)::bigint
  into v_prequal,v_postqual
  from private.buklod_pf_finalized_value_ledger
  where finalized_at>=v_start
    and finalized_at<v_end;

  select coalesce(sum(
    case when direction='CREDIT' then amount_centavos else -amount_centavos end
  ),0)::bigint
  into v_qual_reserve_open
  from private.buklod_pf_qualification_fund_ledger
  where created_at<v_start;

  select coalesce(sum(amount_centavos),0)::bigint
  into v_one_time
  from private.buklod_pf_qualification_fund_ledger
  where entry_type='REFERRAL_REWARD_FUNDING'
    and direction='DEBIT'
    and created_at>=v_start
    and created_at<v_end;

  select coalesce(sum(amount_centavos),0)::bigint
  into v_prequal_retained
  from private.buklod_pf_qualification_fund_ledger
  where entry_type='BUKLOD_RETAINED_TRANSFER'
    and direction='DEBIT'
    and created_at>=v_start
    and created_at<v_end;

  select coalesce(sum(
    case when direction='CREDIT' then amount_centavos else -amount_centavos end
  ),0)::bigint
  into v_qual_reserve_close
  from private.buklod_pf_qualification_fund_ledger
  where created_at<v_end;

  select coalesce(sum(
    case
      when direction='CREDIT' then amount_centavos
      else -amount_centavos
    end
  ),0)::bigint
  into v_unattributed
  from private.buklod_pf_financial_entries
  where period_key=p_period_key
    and reconciliation_state='RECONCILED'
    and entry_type in ('UNATTRIBUTED_ELIGIBLE_REVENUE','REVENUE_REVERSAL');

  if v_unattributed<0 then
    raise exception 'Unattributed eligible revenue cannot be negative';
  end if;

  v_normal:=v_postqual+v_unattributed;
  v_user_pool:=floor(v_normal::numeric*v_cfg.user_pool_bps/10000)::bigint;

  -- Resolve a period-end tier only when immutable history does not already
  -- cover the period. Never rewrite an existing historical tier from today's clock.
  for v_row in
    select distinct d.scope_id
    from private.buklod_pf_community_designations d
    where d.effective_from<v_end
      and (d.effective_to is null or d.effective_to>v_start)
      and not exists(
        select 1
        from private.buklod_pf_community_tier_history h
        where h.scope_id=d.scope_id
          and h.effective_from<=v_end-interval '1 microsecond'
          and (h.effective_to is null or h.effective_to>v_end-interval '1 microsecond')
      )
  loop
    perform private.buklod_pf_evaluate_community_tier_v3(
      v_row.scope_id,
      v_end-interval '1 microsecond'
    );
  end loop;

  -- Qualified Monthly Points are weights only. They never create cash.
  insert into private.buklod_pf_user_settlements(
    settlement_id,person_id,qualified_monthly_points,total_qualified_monthly_points,
    raw_share_numerator,remainder_numerator,user_pool_share_centavos,policy_version
  )
  select
    v_settlement.id,
    p.person_id,
    private.buklod_pf_monthly_points_v3(p.person_id,v_start,v_end),
    0,
    0,
    0,
    0,
    v_cfg.policy_version
  from private.buklod_pf_persons p
  join public.profiles pr on pr.id=p.current_user_id
  where p.risk_status='CLEAR'
    and pr.is_active=true
    and pr.user_deactivated_at is null
    and private.buklod_pf_monthly_points_v3(p.person_id,v_start,v_end)>0;

  select coalesce(sum(qualified_monthly_points),0)::bigint
  into v_total_points
  from private.buklod_pf_user_settlements
  where settlement_id=v_settlement.id;

  -- No qualified contributor may be omitted (or duplicated) by identity
  -- reconciliation; otherwise no credits are created for this month.
  select coalesce(sum(q.qualified_qmp),0)::bigint into v_source_total_qmp
  from private.buklod_community_qmp_accounts q
  join public.profiles pr on pr.id=q.user_id
  where q.settlement_period_id=v_qperiod.id
    and q.qualified_qmp>0
    and not private.buklod_is_platform_official_v1(q.user_id)
    and pr.is_active=true and pr.user_deactivated_at is null;
  if v_total_points<>v_source_total_qmp then
    raise exception 'Qualified QMP snapshot does not reconcile with eligible Finance people';
  end if;

  select coalesce((select c.enabled and p_period_key>=c.first_period_key
     from private.buklod_pf_daily_weight_cutover_v1 c where c.singleton=true),false)
  into v_daily_weight_mode;

  if v_daily_weight_mode then
    v_daily_allocations:=private.buklod_pf_lock_daily_weight_month_v1(
      p_period_key,v_settlement.id,v_user_pool);
    update private.buklod_pf_user_settlements u
    set total_qualified_monthly_points=v_total_points,
        raw_share_numerator=0,
        remainder_numerator=0,
        user_pool_share_centavos=a.final_centavos
    from jsonb_to_recordset(v_daily_allocations) a(person_id uuid,estimated_centavos numeric,final_centavos bigint)
    where u.settlement_id=v_settlement.id and u.person_id=a.person_id;
    select coalesce(sum(u.user_pool_share_centavos),0)::bigint into v_user_distributed
    from private.buklod_pf_user_settlements u where u.settlement_id=v_settlement.id;
    select coalesce(sum(a.final_centavos),0)::bigint into v_user_reserve
    from jsonb_to_recordset(v_daily_allocations) a(person_id uuid,estimated_centavos numeric,final_centavos bigint)
    where a.person_id is null;
    if v_user_reserve>0 then
      insert into private.buklod_pf_user_pool_reserve(settlement_id,amount_centavos,reason)
      values(v_settlement.id,v_user_reserve,'Daily estimate reserve: no qualified QMP or zero estimated weights');
    end if;
    if v_user_distributed+v_user_reserve<>v_user_pool then
      raise exception 'Daily User Pool allocation does not reconcile';
    end if;
    insert into private.buklod_pf_cash_ledger(
      person_id,bucket,direction,amount_centavos,entry_type,event_key,
      settlement_id,policy_version,description,metadata
    )
    select u.person_id,'AVAILABLE','CREDIT',u.user_pool_share_centavos,
      'USER_POOL_SETTLEMENT','user-pool-settlement:'||v_settlement.id::text||':'||u.person_id::text,
      v_settlement.id,v_cfg.policy_version,
      'Monthly user pool reconciled from daily qualified QMP estimated weights',
      jsonb_build_object('allocation_mode','DAILY_WEIGHT_MONTHLY_RECONCILIATION',
        'qualified_monthly_points',u.qualified_monthly_points,'total_qualified_monthly_points',v_total_points)
    from private.buklod_pf_user_settlements u
    where u.settlement_id=v_settlement.id and u.user_pool_share_centavos>0
    on conflict(person_id,event_key) do nothing;
  elsif v_user_pool>0 and v_total_points>0 then
    update private.buklod_pf_user_settlements u
    set total_qualified_monthly_points=v_total_points,
        raw_share_numerator=(v_user_pool::numeric*u.qualified_monthly_points::numeric),
        user_pool_share_centavos=floor(
          (v_user_pool::numeric*u.qualified_monthly_points::numeric)
          /v_total_points::numeric
        )::bigint,
        remainder_numerator=mod(
          (v_user_pool::numeric*u.qualified_monthly_points::numeric),
          v_total_points::numeric
        )
    where u.settlement_id=v_settlement.id
      and u.qualified_monthly_points>0;

    select coalesce(sum(user_pool_share_centavos),0)::bigint
    into v_user_distributed
    from private.buklod_pf_user_settlements
    where settlement_id=v_settlement.id;

    v_residue:=v_user_pool-v_user_distributed;

    if v_residue>0 then
      with ranked as (
        select person_id,
               row_number() over(
                 order by remainder_numerator desc,person_id
               ) as rn
        from private.buklod_pf_user_settlements
        where settlement_id=v_settlement.id
          and qualified_monthly_points>0
      )
      update private.buklod_pf_user_settlements u
      set user_pool_share_centavos=u.user_pool_share_centavos+1
      from ranked r
      where u.settlement_id=v_settlement.id
        and u.person_id=r.person_id
        and r.rn<=v_residue;
    end if;

    select coalesce(sum(user_pool_share_centavos),0)::bigint
    into v_user_distributed
    from private.buklod_pf_user_settlements
    where settlement_id=v_settlement.id;

    if v_user_distributed<>v_user_pool then
      raise exception 'User pool allocation does not reconcile';
    end if;

    insert into private.buklod_pf_cash_ledger(
      person_id,bucket,direction,amount_centavos,entry_type,event_key,
      settlement_id,policy_version,description,metadata
    )
    select
      person_id,
      'AVAILABLE',
      'CREDIT',
      user_pool_share_centavos,
      'USER_POOL_SETTLEMENT',
      'user-pool-settlement:'||v_settlement.id::text||':'||person_id::text,
      v_settlement.id,
      v_cfg.policy_version,
      'Monthly 30% User Revenue Pool share distributed by Qualified Monthly Points',
      jsonb_build_object(
        'qualified_monthly_points',qualified_monthly_points,
        'total_qualified_monthly_points',v_total_points
      )
    from private.buklod_pf_user_settlements
    where settlement_id=v_settlement.id
      and user_pool_share_centavos>0
    on conflict(person_id,event_key) do nothing;
  elsif v_user_pool>0 then
    v_user_reserve:=v_user_pool;

    insert into private.buklod_pf_user_pool_reserve(
      settlement_id,amount_centavos,reason
    )
    values(
      v_settlement.id,
      v_user_pool,
      'No qualified monthly points were available. User Pool held as an undistributed reserve.'
    );
  end if;

  -- First-line only: 10% of the referred person's post-qualification revenue
  -- that falls inside the immutable six-month window.
  insert into private.buklod_pf_referral_settlements(
    settlement_id,referral_id,referrer_person_id,referred_person_id,
    source_revenue_centavos,allocation_centavos,policy_version
  )
  select
    v_settlement.id,
    r.referral_id,
    r.referrer_person_id,
    r.referred_person_id,
    coalesce(sum(v.post_qualification_value_centavos),0)::bigint,
    floor(
      coalesce(sum(v.post_qualification_value_centavos),0)::numeric
      *v_cfg.first_line_bps/10000
    )::bigint,
    v_cfg.policy_version
  from private.buklod_pf_referrals r
  join private.buklod_pf_finalized_value_ledger v
    on v.person_id=r.referred_person_id
   and v.finalized_at>=v_start
   and v.finalized_at<v_end
   and v.post_qualification_value_centavos>0
   and r.referral_share_started_at is not null
   and v.finalized_at>=r.referral_share_started_at
   and v.finalized_at<r.referral_share_ends_at
  group by
    r.referral_id,r.referrer_person_id,r.referred_person_id;

  select coalesce(sum(allocation_centavos),0)::bigint
  into v_first_line
  from private.buklod_pf_referral_settlements
  where settlement_id=v_settlement.id;

  insert into private.buklod_pf_cash_ledger(
    person_id,bucket,direction,amount_centavos,entry_type,event_key,
    referral_id,settlement_id,policy_version,description,metadata
  )
  select
    rs.referrer_person_id,
    'AVAILABLE',
    'CREDIT',
    rs.allocation_centavos,
    'FIRST_LINE_SETTLEMENT',
    'first-line-settlement:'||rs.settlement_id::text||':'||rs.referral_id::text,
    rs.referral_id,
    rs.settlement_id,
    rs.policy_version,
    'First-line referral share for the active six-month period',
    jsonb_build_object(
      'source_revenue_centavos',rs.source_revenue_centavos,
      'first_line_bps',v_cfg.first_line_bps
    )
  from private.buklod_pf_referral_settlements rs
  where rs.settlement_id=v_settlement.id
    and rs.allocation_centavos>0
  on conflict(person_id,event_key) do nothing;

  -- Exactly one community destination per person and one tier per event timestamp.
  insert into private.buklod_pf_community_settlements(
    settlement_id,scope_id,tier,active_contributor_count,
    source_revenue_centavos,allocation_bps,allocation_centavos,policy_version
  )
  select
    v_settlement.id,
    d.scope_id,
    h.tier,
    max(h.active_contributor_count),
    sum(v.post_qualification_value_centavos)::bigint,
    case when h.tier='ORGANIZATION'
      then v_cfg.organization_fund_bps
      else v_cfg.cluster_fund_bps
    end,
    floor(
      sum(v.post_qualification_value_centavos)::numeric
      *case when h.tier='ORGANIZATION'
        then v_cfg.organization_fund_bps
        else v_cfg.cluster_fund_bps
      end
      /10000
    )::bigint,
    v_cfg.policy_version
  from private.buklod_pf_finalized_value_ledger v
  join private.buklod_pf_community_designations d
    on d.person_id=v.person_id
   and d.effective_from<=v.finalized_at
   and (d.effective_to is null or d.effective_to>v.finalized_at)
  join private.buklod_pf_community_tier_history h
    on h.scope_id=d.scope_id
   and h.effective_from<=v.finalized_at
   and (h.effective_to is null or h.effective_to>v.finalized_at)
  join public.buklod_scopes destination_scope
    on destination_scope.id=d.scope_id
   and destination_scope.status='ACTIVE'
   and (
     destination_scope.scope_type='CLUSTER'
     or (
       destination_scope.scope_type='ORGANIZATION'
       and destination_scope.parent_scope_id is null
     )
   )
  where v.finalized_at>=v_start
    and v.finalized_at<v_end
    and v.post_qualification_value_centavos>0
  group by d.scope_id,h.tier;

  select coalesce(sum(allocation_centavos),0)::bigint
  into v_community
  from private.buklod_pf_community_settlements
  where settlement_id=v_settlement.id;

  insert into private.buklod_pf_community_fund_ledger(
    scope_id,bucket,direction,amount_centavos,entry_type,event_key,
    settlement_id,description,metadata
  )
  select
    cs.scope_id,
    'AVAILABLE',
    'CREDIT',
    cs.allocation_centavos,
    'SETTLEMENT_ALLOCATION',
    'community-settlement:'||cs.id::text,
    cs.settlement_id,
    'Bayanihan Community Fund allocation',
    jsonb_build_object(
      'tier',cs.tier,
      'active_contributors',cs.active_contributor_count,
      'allocation_bps',cs.allocation_bps
    )
  from private.buklod_pf_community_settlements cs
  where cs.settlement_id=v_settlement.id
    and cs.allocation_centavos>0
  on conflict(event_key) do nothing;

  select coalesce(sum(
    case when direction='DEBIT' then amount_centavos else -amount_centavos end
  ),0)::bigint
  into v_operating
  from private.buklod_pf_financial_entries
  where period_key=p_period_key
    and reconciliation_state='RECONCILED'
    and entry_type in (
      'OPERATING_COST','INFRASTRUCTURE_COST','PAYOUT_COST',
      'PAYMENT_PROCESSING_COST','OTHER_COST'
    );

  select coalesce(sum(
    case when direction='DEBIT' then amount_centavos else -amount_centavos end
  ),0)::bigint
  into v_tax
  from private.buklod_pf_financial_entries
  where period_key=p_period_key
    and reconciliation_state='RECONCILED'
    and entry_type='TAX_RESERVE';

  if v_qual_reserve_open+v_prequal
     <>v_one_time+v_prequal_retained+v_qual_reserve_close then
    raise exception 'Profit guard failed: qualification reserve does not reconcile';
  end if;

  v_retained:=
    v_prequal_retained
    +(v_normal-v_user_pool-v_first_line-v_community);

  if v_normal<v_user_pool+v_first_line+v_community then
    raise exception 'Profit guard failed: normal allocations exceed eligible finalized revenue';
  end if;

  if v_retained<0 then
    raise exception 'Profit guard failed: negative BUKLOD retained allocation';
  end if;

  v_net:=v_retained-v_operating-v_tax;

  if v_net<0 then
    raise exception 'Profit guard failed: operating costs and tax reserve exceed BUKLOD retained allocation';
  end if;

  if v_user_pool>0 and v_total_points>0 and v_user_distributed+case when v_daily_weight_mode then v_user_reserve else 0 end<>v_user_pool then
    raise exception 'Profit guard failed: User Pool does not reconcile';
  end if;

  v_user_residue:=v_user_pool-v_user_distributed-v_user_reserve;
  if v_user_residue<>0 then
    raise exception 'Profit guard failed: unexplained User Pool rounding residue';
  end if;

  update private.buklod_pf_settlements
  set status='FINALIZED',
      prequalification_revenue_centavos=v_prequal,
      qualification_reserve_opening_centavos=v_qual_reserve_open,
      qualification_reserve_closing_centavos=v_qual_reserve_close,
      one_time_referral_rewards_centavos=v_one_time,
      prequalification_retained_transfer_centavos=v_prequal_retained,
      normal_eligible_revenue_centavos=v_normal,
      user_pool_centavos=v_user_pool,
      user_pool_distributed_centavos=v_user_distributed,
      user_pool_reserved_centavos=v_user_reserve,
      first_line_centavos=v_first_line,
      community_fund_centavos=v_community,
      retained_allocation_centavos=v_retained,
      operating_cost_centavos=v_operating,
      tax_reserve_centavos=v_tax,
      estimated_final_net_centavos=v_net,
      total_qualified_monthly_points=v_total_points,
      rounding_residue_centavos=0,
      finalized_by=v_actor,
      finalized_at=now(),
      metadata=jsonb_build_object(
        'points_are_money',false,
        'monthly_weight_source',case when v_daily_weight_mode then 'DAILY_WEIGHT_MONTHLY_RECONCILIATION' else 'COMMUNITY_QUALIFIED_QMP' end,
        'community_qmp_period_id',v_qperiod.id,
        'user_share_requires_prequalification',false,
        'user_pool_is_monthly_shared_pool',true,
        'first_line_only',true,
        'community_5_or_7_never_both',true,
        'centavo_safe',true,
        'profit_guard_passed',true
      )
  where id=v_settlement.id
  returning * into v_settlement;

  -- Freeze the same QMP period as the canonical Finance settlement:
  -- once finalized, activity may not change previously earned shares.
  update private.buklod_community_qmp_events
  set state='FINALIZED',finalized_at=coalesce(finalized_at,now())
  where settlement_period_id=v_qperiod.id and state='QUALIFIED';
  update private.buklod_community_settlement_periods
  set status='FINALIZED',finalized_at=now(),updated_at=now()
  where id=v_qperiod.id and status='OPEN';
  if not found then raise exception 'Community QMP period lock failed'; end if;

  return jsonb_build_object(
    'idempotent_replay',false,
    'settlement',to_jsonb(v_settlement)
  );
end
$function$;
