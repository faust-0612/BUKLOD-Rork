-- Disposable schema only. No production records, credentials, or network access.
-- Actual production award function definitions captured 2026-11-29; surrounding
-- tables and unrelated dependencies are minimal fictional test doubles.
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create schema private;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
create table public.community_posts(id uuid primary key,user_id uuid not null);
create table public.comments(id uuid primary key,user_id uuid not null,post_id uuid not null,parent_id uuid,body text,created_at timestamptz not null default now());
create table public.buklod_points_ledger(
  id uuid primary key default gen_random_uuid(),user_id uuid not null,direction text not null,
  points integer not null,activity_type text not null,source_key text not null,source_id uuid,
  description text,awarded_by uuid,created_at timestamptz not null default now(),
  claim_state text not null default 'pending',unique(user_id,source_key));
create table public.buklod_point_rules(activity_type text primary key,base_points integer,label text,is_active boolean);
create table private.buklod_r36_economy_policy_versions(policy_version text primary key,status text,effective_at timestamptz,config jsonb);
create table private.buklod_r36_social_impact_events(
 id uuid primary key,actor_user_id uuid,creator_user_id uuid,content_id uuid,
 engagement_kind text,qualification_state text,qeu numeric,policy_version text,occurred_at timestamptz);
create table private.buklod_r36_bcu_ledger(user_id uuid,units numeric,event_key text,source_type text,unique(user_id,event_key));
create function private.buklod_r36_credit_bcu_v1(p_user uuid,p_units numeric,p_key text,p_kind text,p_id uuid,p_meta jsonb)
returns jsonb language plpgsql as $$
begin
 insert into private.buklod_r36_bcu_ledger values(p_user,p_units,p_key,p_kind) on conflict do nothing;
 if found then return '{"status":"credited"}'::jsonb; end if;
 return '{"status":"duplicate_event_key"}'::jsonb;
end $$;
create table public.profiles(id uuid primary key,is_active boolean,is_verified boolean);
create table public.church_events(id uuid primary key,is_cancelled boolean);
create table public.event_service_assignments(id uuid primary key,user_id uuid,event_id uuid,status text,completed_by uuid,completed_at timestamptz,assigned_by uuid);
create table public.buklod_consistency_settings(id boolean primary key,effective_from date,min_active_days integer,min_activity_types integer);
create function public.get_buklod_stage_progress(p_user uuid)
returns table(stage_code integer,stage_title text,stage_complete boolean)
language sql as $$ select 1,'Fixture stage'::text,true $$;
CREATE OR REPLACE FUNCTION private.buklod_r36_settle_engager_event_v1(p_event_id uuid, p_policy_version text DEFAULT 'r36_social_economy_v1'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_status text;
  v_effective_at timestamptz;
  v_config jsonb;
  v_enabled boolean := false;
  v_tz text := 'Asia/Manila';
  v_event private.buklod_r36_social_impact_events%rowtype;
  v_day date;
  v_cp integer := 0;
  v_bcu numeric(18,4) := 0;
  v_target_cp integer := 0;
  v_target_bcu numeric(18,4) := 0;
  v_existing_cp integer := 0;
  v_existing_bcu numeric(18,4) := 0;
  v_count integer := 0;
  v_rank integer := 0;
  v_cp_key text;
  v_bcu_key text;
  v_ledger_id uuid;
  v_bcu_result jsonb;
  v_comment_cp integer := 0;
  v_comment_bcu_cap numeric(18,4) := 0;
  v_comment_two_total numeric(18,4) := 0;
  v_share_cp integer := 0;
  v_share_bcu numeric(18,4) := 0;
  v_share_cap integer := 0;
  v_reply_cp integer := 0;
  v_reply_bcu numeric(18,4) := 0;
  v_reply_cap integer := 0;
  v_reaction_bcu_cap numeric(18,4) := 0;
  v_milestone jsonb;
begin
  if p_event_id is null then
    return jsonb_build_object('status','rejected','reason','missing_event_id','written',false);
  end if;

  select p.status,p.effective_at,p.config into v_status,v_effective_at,v_config
  from private.buklod_r36_economy_policy_versions p
  where p.policy_version=p_policy_version;

  if v_config is null then return jsonb_build_object('status','rejected','reason','policy_not_found','written',false); end if;
  begin v_enabled := coalesce((v_config #>> '{activation,engager_economics_enabled}')::boolean,false); exception when others then v_enabled:=false; end;
  v_tz := coalesce(nullif(v_config->>'economic_day_timezone',''),'Asia/Manila');

  if v_status<>'active' or v_effective_at is null or v_effective_at>now() then return jsonb_build_object('status','policy_inactive','written',false); end if;
  if not v_enabled then return jsonb_build_object('status','engager_economics_disabled','written',false); end if;

  select * into v_event from private.buklod_r36_social_impact_events e
  where e.id=p_event_id and e.policy_version=p_policy_version;
  if v_event.id is null then return jsonb_build_object('status','rejected','reason','event_not_found','written',false); end if;
  if v_event.qualification_state<>'qualified' or v_event.qeu<=0 then return jsonb_build_object('status','rejected','reason','event_not_qualified','written',false); end if;
  if v_event.engagement_kind not in ('reaction','comment','reply','share') then return jsonb_build_object('status','rejected','reason','unsupported_engagement_kind','written',false); end if;

  v_day := (v_event.occurred_at at time zone v_tz)::date;

  if v_event.engagement_kind='reaction' then
    select count(*)::integer into v_count from (
      select distinct e.creator_user_id,e.content_id
      from private.buklod_r36_social_impact_events e
      where e.policy_version=p_policy_version and e.actor_user_id=v_event.actor_user_id
        and e.engagement_kind='reaction' and e.qualification_state='qualified'
        and (e.occurred_at at time zone v_tz)::date=v_day
        and (e.occurred_at<v_event.occurred_at or (e.occurred_at=v_event.occurred_at and e.id<=v_event.id))
    ) x;

    select m.value into v_milestone
    from jsonb_array_elements(v_config #> '{engager_economics,reaction_milestones}') m(value)
    where coalesce((m.value->>'distinct_reactions')::integer,0)<=v_count
    order by (m.value->>'distinct_reactions')::integer desc limit 1;

    v_target_cp:=coalesce((v_milestone->>'total_cp')::integer,0);
    v_target_bcu:=coalesce((v_milestone->>'total_bcu')::numeric,0);
    v_reaction_bcu_cap:=coalesce((v_config #>> '{engager_economics,reaction_bcu_daily_cap}')::numeric,0);
    v_target_bcu:=least(v_target_bcu,v_reaction_bcu_cap);

    select coalesce(sum(l.points),0)::integer into v_existing_cp
    from public.buklod_points_ledger l
    where l.user_id=v_event.actor_user_id and l.activity_type='r36_engager_reaction'
      and l.source_key like 'r36:engager:reaction:'||v_day::text||':%';
    select coalesce(sum(b.units),0) into v_existing_bcu
    from private.buklod_r36_bcu_ledger b
    where b.user_id=v_event.actor_user_id and b.source_type='engager_reaction'
      and b.event_key like 'r36:engager:reaction:'||v_day::text||':%';

    v_cp:=greatest(v_target_cp-v_existing_cp,0);
    v_bcu:=greatest(v_target_bcu-v_existing_bcu,0);
    v_cp_key:='r36:engager:reaction:'||v_day::text||':milestone:'||v_count::text||':cp';
    v_bcu_key:='r36:engager:reaction:'||v_day::text||':bcu:'||v_target_bcu::text;

  elsif v_event.engagement_kind='comment' then
    v_comment_cp:=coalesce((v_config #>> '{engager_economics,meaningful_comment,cp_each}')::integer,0);
    v_comment_two_total:=coalesce((v_config #>> '{engager_economics,meaningful_comment,two_comments_total_bcu}')::numeric,0);
    v_comment_bcu_cap:=coalesce((v_config #>> '{engager_economics,meaningful_comment,bcu_daily_cap}')::numeric,0);
    v_cp:=v_comment_cp;
    v_cp_key:='r36:engager:comment:event:'||v_event.id::text||':cp';

    select count(*)::integer into v_count
    from private.buklod_r36_social_impact_events e
    where e.policy_version=p_policy_version and e.actor_user_id=v_event.actor_user_id
      and e.engagement_kind='comment' and e.qualification_state='qualified'
      and (e.occurred_at at time zone v_tz)::date=v_day
      and (e.occurred_at<v_event.occurred_at or (e.occurred_at=v_event.occurred_at and e.id<=v_event.id));

    v_target_bcu:=least(floor(v_count::numeric/2)*v_comment_two_total,v_comment_bcu_cap);
    select coalesce(sum(b.units),0) into v_existing_bcu
    from private.buklod_r36_bcu_ledger b
    where b.user_id=v_event.actor_user_id and b.source_type='engager_comment'
      and b.event_key like 'r36:engager:comment:'||v_day::text||':bcu:%';
    v_bcu:=greatest(v_target_bcu-v_existing_bcu,0);
    v_bcu_key:='r36:engager:comment:'||v_day::text||':bcu:'||v_target_bcu::text;

  elsif v_event.engagement_kind='reply' then
    v_reply_cp:=coalesce((v_config #>> '{engager_economics,reply,cp_each}')::integer,0);
    v_reply_bcu:=coalesce((v_config #>> '{engager_economics,reply,bcu}')::numeric,0);
    v_reply_cap:=coalesce((v_config #>> '{engager_economics,reply,economic_daily_cap}')::integer,0);

    select count(*)::integer into v_rank
    from private.buklod_r36_social_impact_events e
    where e.policy_version=p_policy_version and e.actor_user_id=v_event.actor_user_id
      and e.engagement_kind='reply' and e.qualification_state='qualified'
      and (e.occurred_at at time zone v_tz)::date=v_day
      and (e.occurred_at<v_event.occurred_at or (e.occurred_at=v_event.occurred_at and e.id<=v_event.id));

    if v_rank<=v_reply_cap then v_cp:=v_reply_cp; v_bcu:=v_reply_bcu; else v_cp:=0; v_bcu:=0; end if;
    v_cp_key:='r36:engager:reply:event:'||v_event.id::text||':cp';
    v_bcu_key:='r36:engager:reply:event:'||v_event.id::text||':bcu';

  elsif v_event.engagement_kind='share' then
    v_share_cp:=coalesce((v_config #>> '{engager_economics,qualified_share,cp}')::integer,0);
    v_share_bcu:=coalesce((v_config #>> '{engager_economics,qualified_share,bcu}')::numeric,0);
    v_share_cap:=coalesce((v_config #>> '{engager_economics,qualified_share,economic_daily_cap}')::integer,0);

    select count(*)::integer into v_rank
    from private.buklod_r36_social_impact_events e
    where e.policy_version=p_policy_version and e.actor_user_id=v_event.actor_user_id
      and e.engagement_kind='share' and e.qualification_state='qualified'
      and (e.occurred_at at time zone v_tz)::date=v_day
      and (e.occurred_at<v_event.occurred_at or (e.occurred_at=v_event.occurred_at and e.id<=v_event.id));

    if v_rank<=v_share_cap then v_cp:=v_share_cp; v_bcu:=v_share_bcu; else v_cp:=0; v_bcu:=0; end if;
    v_cp_key:='r36:engager:share:event:'||v_event.id::text||':cp';
    v_bcu_key:='r36:engager:share:event:'||v_event.id::text||':bcu';
  end if;

  if v_cp>0 then
    insert into public.buklod_points_ledger(user_id,direction,points,activity_type,source_key,source_id,description,awarded_by)
    values(v_event.actor_user_id,'credit',v_cp,'r36_engager_'||v_event.engagement_kind,v_cp_key,v_event.id,'BUKLOD meaningful engagement',null::uuid)
    on conflict(user_id,source_key) do nothing returning id into v_ledger_id;
  end if;

  if v_bcu>0 then
    v_bcu_result:=private.buklod_r36_credit_bcu_v1(v_event.actor_user_id,v_bcu,v_bcu_key,'engager_'||v_event.engagement_kind,v_event.id,jsonb_build_object('economic_day',v_day,'timezone',v_tz));
    if coalesce(v_bcu_result->>'status','') not in ('credited','duplicate_event_key') then raise exception 'R36 engager BCU settlement failed: %',v_bcu_result::text; end if;
  end if;

  return jsonb_build_object('status','settled_or_idempotent','written',(v_cp>0 or v_bcu>0),'engagement_kind',v_event.engagement_kind,'event_id',v_event.id,'economic_day',v_day,'timezone',v_tz,'cp_delta',v_cp,'bcu_delta',v_bcu,'count_or_rank',case when v_event.engagement_kind in ('share','reply') then v_rank else v_count end,'points_claim_state','pending','cash_or_bayanihan_write',false);
end;
$function$;

CREATE OR REPLACE FUNCTION public.credit_community_social_points_v2(p_user_id uuid, p_activity_type text, p_source_key text, p_source_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare

  pts integer;
  activity_label text;

begin

  if p_user_id is null
     or nullif(trim(coalesce(p_source_key,'')),'') is null
  then
    return;
  end if;


  if p_activity_type not in (
    'community_post',
    'community_comment',
    'community_reaction'
  )
  then
    raise exception
      'Invalid community points activity';
  end if;


  select
    r.base_points,
    r.label

  into
    pts,
    activity_label

  from public.buklod_point_rules r

  where
    r.activity_type = p_activity_type
    and r.is_active = true

  limit 1;


  if pts is null
     or pts <= 0
  then
    return;
  end if;


  insert into public.buklod_points_ledger (
    user_id,
    direction,
    points,
    activity_type,
    source_key,
    source_id,
    description,
    awarded_by
  )
  values (
    p_user_id,
    'credit',
    pts,
    p_activity_type,
    p_source_key,
    p_source_id,
    coalesce(
      activity_label,
      'BUKLOD activity'
    ),
    null::uuid
  )

  on conflict (user_id, source_key)
  do nothing;

end;
$function$;

CREATE OR REPLACE FUNCTION public.reconcile_ministry_service_points_v2(p_assignment_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare

  rec public.event_service_assignments%rowtype;

  configured_points integer := 0;

  desired_points integer := 0;

  current_net bigint := 0;

  delta bigint := 0;

  actor uuid :=
    (select auth.uid());

begin

  if p_assignment_id is null then
    return;
  end if;


  select *
  into rec

  from public.event_service_assignments

  where id = p_assignment_id

  limit 1;


  if rec.id is null then
    return;
  end if;


  select
    coalesce(
      r.base_points,
      0
    )

  into configured_points

  from public.buklod_point_rules r

  where
    r.activity_type =
      'ministry_activity'

    and r.is_active = true

  limit 1;


  configured_points :=
    greatest(
      coalesce(
        configured_points,
        0
      ),
      0
    );


  if
    rec.status::text =
      'completed'

    and rec.completed_by
      is not null

    and rec.completed_at
      is not null

    and exists (
      select 1

      from public.church_events e

      where
        e.id = rec.event_id

        and coalesce(
          e.is_cancelled,
          false
        ) = false
    )

    and exists (
      select 1

      from public.profiles p

      where
        p.id = rec.user_id

        and p.is_active = true

        and coalesce(
          p.is_verified,
          false
        ) = true
    )

  then

    desired_points :=
      configured_points;

  else

    desired_points := 0;

  end if;


  select
    coalesce(
      sum(
        case
          when l.direction =
               'credit'
          then l.points

          else -l.points
        end
      ),
      0
    )

  into current_net

  from public.buklod_points_ledger l

  where
    l.user_id = rec.user_id

    and l.activity_type =
      'ministry_activity'

    and l.source_id = rec.id

    and l.source_key like
      (
        'ministry_service:' ||
        rec.id::text ||
        ':%'
      );


  delta :=
    desired_points -
    current_net;


  if delta = 0 then
    return;
  end if;


  if delta > 0 then

    insert into
    public.buklod_points_ledger (
      user_id,
      direction,
      points,
      activity_type,
      source_key,
      source_id,
      description,
      awarded_by
    )
    values (
      rec.user_id,

      'credit',

      delta::integer,

      'ministry_activity',

      'ministry_service:' ||
        rec.id::text ||
        ':credit:' ||
        gen_random_uuid()::text,

      rec.id,

      'Verified completed ministry service',

      coalesce(
        rec.completed_by,
        actor,
        rec.assigned_by
      )
    );


  else

    insert into
    public.buklod_points_ledger (
      user_id,
      direction,
      points,
      activity_type,
      source_key,
      source_id,
      description,
      awarded_by
    )
    values (
      rec.user_id,

      'debit',

      abs(delta)::integer,

      'ministry_activity',

      'ministry_service:' ||
        rec.id::text ||
        ':reversal:' ||
        gen_random_uuid()::text,

      rec.id,

      'Ministry service reward reversed after status correction',

      coalesce(
        actor,
        rec.completed_by,
        rec.assigned_by
      )
    );

  end if;

end;
$function$;

CREATE OR REPLACE FUNCTION public.reconcile_weekly_consistency_v2(p_user_id uuid, p_week_start date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  cfg public.buklod_consistency_settings%ROWTYPE;
  rule_points integer := 0;
  active_days integer := 0;
  activity_types integer := 0;
  qualifies boolean := false;
  desired_points integer := 0;
  current_net bigint := 0;
  delta bigint := 0;
  source_prefix text;
  actor uuid := auth.uid();
BEGIN
  IF p_user_id IS NULL OR p_week_start IS NULL THEN
    RETURN;
  END IF;

  SELECT *
  INTO cfg
  FROM public.buklod_consistency_settings
  WHERE id = true
  LIMIT 1;

  IF cfg.id IS NULL THEN
    RETURN;
  END IF;

  IF (p_week_start + 6) < cfg.effective_from THEN
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = p_user_id
      AND p.is_active = true
      AND COALESCE(p.is_verified, false) = true
  ) THEN
    RETURN;
  END IF;

  SELECT COALESCE(r.base_points, 0)
  INTO rule_points
  FROM public.buklod_point_rules r
  WHERE r.activity_type = 'weekly_consistency'
    AND r.is_active = true
  LIMIT 1;

  rule_points := GREATEST(COALESCE(rule_points, 0), 0);

  WITH source_balances AS (
    SELECT
      l.activity_type,
      COALESCE(l.source_id::text, l.source_key) AS source_token,
      MIN(l.created_at) FILTER (WHERE l.direction = 'credit') AS first_credit_at,
      SUM(
        CASE
          WHEN l.direction = 'credit' THEN l.points
          ELSE -l.points
        END
      ) AS net_points
    FROM public.buklod_points_ledger l
    WHERE l.user_id = p_user_id
      AND l.activity_type IN (
        'formation_lesson',
        'mentoring_release',
        'mentor_session',
        'devotional',
        'daily_bible',
        'event_attendance',
        'scope_attendance',
        'ministry_activity'
      )
    GROUP BY l.activity_type, COALESCE(l.source_id::text, l.source_key)
  ),
  eligible_sources AS (
    SELECT
      s.activity_type,
      s.first_credit_at
    FROM source_balances s
    WHERE s.net_points > 0
      AND s.first_credit_at IS NOT NULL
      AND (s.first_credit_at AT TIME ZONE 'Asia/Manila')::date >=
        GREATEST(p_week_start, cfg.effective_from)
      AND (s.first_credit_at AT TIME ZONE 'Asia/Manila')::date <=
        (p_week_start + 6)
  )
  SELECT
    COUNT(DISTINCT (first_credit_at AT TIME ZONE 'Asia/Manila')::date),
    COUNT(DISTINCT activity_type)
  INTO active_days, activity_types
  FROM eligible_sources;

  qualifies :=
    active_days >= cfg.min_active_days
    AND activity_types >= cfg.min_activity_types
    AND rule_points > 0;

  desired_points := CASE WHEN qualifies THEN rule_points ELSE 0 END;

  source_prefix := 'weekly_consistency:' || p_week_start::text || ':';

  SELECT COALESCE(
    SUM(
      CASE
        WHEN l.direction = 'credit' THEN l.points
        ELSE -l.points
      END
    ),
    0
  )
  INTO current_net
  FROM public.buklod_points_ledger l
  WHERE l.user_id = p_user_id
    AND l.activity_type = 'weekly_consistency'
    AND l.source_key LIKE (source_prefix || '%');

  delta := desired_points - current_net;

  IF delta = 0 THEN
    RETURN;
  END IF;

  IF delta > 0 THEN
    INSERT INTO public.buklod_points_ledger (
      user_id,
      direction,
      points,
      activity_type,
      source_key,
      source_id,
      description,
      awarded_by
    )
    VALUES (
      p_user_id,
      'credit',
      delta::integer,
      'weekly_consistency',
      source_prefix || 'credit:' || gen_random_uuid()::text,
      null,
      'Weekly consistency bonus - ' ||
        active_days::text ||
        ' active days / ' ||
        activity_types::text ||
        ' core activity types',
      actor
    );
  ELSE
    INSERT INTO public.buklod_points_ledger (
      user_id,
      direction,
      points,
      activity_type,
      source_key,
      source_id,
      description,
      awarded_by
    )
    VALUES (
      p_user_id,
      'debit',
      ABS(delta)::integer,
      'weekly_consistency',
      source_prefix || 'reversal:' || gen_random_uuid()::text,
      null,
      'Weekly consistency bonus adjusted after activity correction',
      actor
    );
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reconcile_stage_completion_points(p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := (select auth.uid());

  configured_points integer := 0;

  stage_rec record;

  canonical_source_key text;
begin

  if p_user_id is null then
    return;
  end if;


  -- --------------------------------------------------------------------------
  -- Read current configured reward.
  -- No hardcoded stage reward value here.
  -- --------------------------------------------------------------------------

  select
    greatest(
      coalesce(r.base_points, 0),
      0
    )
  into configured_points
  from public.buklod_point_rules r
  where r.activity_type = 'stage_completion'
    and r.is_active = true
  limit 1;


  if coalesce(configured_points, 0) <= 0 then
    return;
  end if;


  -- --------------------------------------------------------------------------
  -- Canonical stage-completion engine remains the authority.
  -- Only stages whose full requirements are complete are considered.
  -- --------------------------------------------------------------------------

  for stage_rec in

    select
      p.stage_code,
      p.stage_title

    from public.get_buklod_stage_progress(
      p_user_id
    ) p

    where p.stage_complete = true

  loop

    canonical_source_key :=
      'stage_completion:' ||
      p_user_id::text ||
      ':' ||
      stage_rec.stage_code::text;


    insert into public.buklod_points_ledger (
      user_id,
      direction,
      points,
      activity_type,
      source_key,
      source_id,
      description,
      awarded_by
    )
    values (
      p_user_id,

      'credit',

      configured_points,

      'stage_completion',

      canonical_source_key,

      null,

      'Completed BUKLOD Stage ' ||
        stage_rec.stage_code::text ||
        case
          when nullif(
            trim(
              coalesce(
                stage_rec.stage_title,
                ''
              )
            ),
            ''
          ) is not null
          then
            ' - ' ||
            trim(stage_rec.stage_title)
          else
            ''
        end,

      actor
    )

    on conflict (user_id, source_key)
    do nothing;

  end loop;

end;
$function$;
grant execute on function public.credit_community_social_points_v2(uuid,text,text,uuid) to anon,service_role;
grant execute on function public.reconcile_ministry_service_points_v2(uuid) to anon,service_role;
grant execute on function public.reconcile_weekly_consistency_v2(uuid,date) to anon,service_role;
grant execute on function public.reconcile_stage_completion_points(uuid) to anon,authenticated,service_role;
insert into public.buklod_point_rules values
('community_comment',2,'Comment',true),('ministry_activity',15,'Service',true),
('weekly_consistency',20,'Weekly',true),('stage_completion',75,'Stage',true);
insert into private.buklod_r36_economy_policy_versions values
('fixture','active',now()-interval '1 day','{"activation":{"engager_economics_enabled":true},"economic_day_timezone":"Asia/Manila","engager_economics":{"meaningful_comment":{"cp_each":2,"two_comments_total_bcu":1,"bcu_daily_cap":2}}}');
insert into public.profiles values ('10000000-0000-4000-8000-000000000001',true,true);
insert into public.church_events values ('20000000-0000-4000-8000-000000000001',false);
insert into public.event_service_assignments values ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','completed','10000000-0000-4000-8000-000000000001',now(),'10000000-0000-4000-8000-000000000001');
insert into public.buklod_consistency_settings values (true,'2020-01-01',1,1);
-- Historical row: excluded from today's cap and must not be rewritten.
insert into public.buklod_points_ledger(user_id,direction,points,activity_type,source_key,created_at,claim_state)
values('10000000-0000-4000-8000-000000000001','credit',2,'community_comment','historical-fixture',now()-interval '2 days','claimed');
