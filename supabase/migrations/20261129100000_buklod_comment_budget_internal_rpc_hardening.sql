-- Forward-only DEV candidate. Existing credits, claim states, rates and BCU unchanged.
-- Run only after isolated database QA; do not apply to the shared production backend from preview.
-- Shared budget across legacy and R37 comments: 20 BP per Manila day, 6 BP per creator/day.
-- Count already-issued credits (pending or claimed), not merely the number of comments.
create or replace function private.buklod_comment_bp_budget_v1(
  p_user_id uuid, p_creator_id uuid, p_source_key text, p_points integer
) returns boolean
language plpgsql volatile security invoker
set search_path = ''
as $guard$
declare
  v_day date := (pg_catalog.now() at time zone 'Asia/Manila')::date;
  v_start timestamptz := v_day::timestamp at time zone 'Asia/Manila';
  v_end timestamptz := (v_day + 1)::timestamp at time zone 'Asia/Manila';
  v_total bigint;
  v_pair bigint;
begin
  if p_user_id is null or p_creator_id is null or p_user_id = p_creator_id
     or p_points is null or p_points <= 0 or p_source_key is null
     or pg_catalog.btrim(p_source_key) = '' then
    return false;
  end if;
  -- Supabase's normal READ COMMITTED requests observe the preceding locked transaction.
  -- A stronger transaction snapshot cannot safely enforce a read-then-write budget.
  if pg_catalog.current_setting('transaction_isolation') not in ('read committed','read uncommitted') then
    raise exception 'Comment BP budget requires a fresh transaction snapshot' using errcode='40001';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('buklod:comment-bp:' || p_user_id::text || ':' || v_day::text,0)
  );
  if exists(select 1 from public.buklod_points_ledger l
    where l.user_id=p_user_id and l.source_key=p_source_key) then
    return false;
  end if;
  select coalesce(sum(l.points),0),
         coalesce(sum(l.points) filter(where coalesce(e.creator_user_id,post.user_id)=p_creator_id),0)
    into v_total,v_pair
  from public.buklod_points_ledger l
  left join private.buklod_r36_social_impact_events e
    on l.activity_type='r36_engager_comment' and e.id=l.source_id
  left join public.comments c
    on l.activity_type='community_comment' and c.id=l.source_id
  left join public.community_posts post on post.id=c.post_id
  where l.user_id=p_user_id and l.direction='credit'
    and l.activity_type in ('r36_engager_comment','community_comment')
    and l.created_at>=v_start and l.created_at<v_end;
  return v_total + p_points <= 20 and v_pair + p_points <= 6;
end;
$guard$;
revoke all on function private.buklod_comment_bp_budget_v1(uuid,uuid,text,integer) from public, anon, authenticated, service_role;

-- Patch exact known anchors, not a stale full function body. Abort on drift; retain owner,
-- security mode, other settlement branches, policy config, and BCU calculations.
do $patch$
declare
  v_old text;
  v_new text;
  v_anchor text;
begin
  v_old := pg_catalog.pg_get_functiondef('private.buklod_r36_settle_engager_event_v1(uuid,text)'::regprocedure);
  if position('private.buklod_comment_bp_budget_v1(' in v_old)=0 then
    v_anchor := $a$    v_cp_key:='r36:engager:comment:event:'||v_event.id::text||':cp';$a$;
    if (length(v_old)-length(replace(v_old,v_anchor,'')))/length(v_anchor) <> 1 then
      raise exception 'R37 settlement source drift; reconcile before applying';
    end if;
    v_new := replace(v_old,v_anchor,v_anchor || $a$
    if not private.buklod_comment_bp_budget_v1(
      v_event.actor_user_id,v_event.creator_user_id,v_cp_key,v_cp
    ) then v_cp:=0; end if;$a$);
    execute v_new;
  end if;

  v_old := pg_catalog.pg_get_functiondef('public.credit_community_social_points_v2(uuid,text,text,uuid)'::regprocedure);
  if position('private.buklod_comment_bp_budget_v1(' in v_old)=0 then
    v_anchor := $a$  insert into public.buklod_points_ledger ($a$;
    if (length(v_old)-length(replace(v_old,v_anchor,'')))/length(v_anchor) <> 1 then
      raise exception 'Legacy social award source drift; reconcile before applying';
    end if;
    v_new := replace(v_old,v_anchor,$a$  if p_activity_type='community_comment' then
    if p_source_key is distinct from ('community_comment:'||p_source_id::text)
       or not exists (
         select 1 from public.comments c join public.community_posts post on post.id=c.post_id
         where c.id=p_source_id and c.user_id=p_user_id and post.user_id<>p_user_id
           and private.buklod_comment_bp_budget_v1(p_user_id,post.user_id,p_source_key,pts)
       ) then
      return;
    end if;
  end if;

$a$ || v_anchor);
    execute v_new;
  end if;

  -- Reconcile random-key delta awards under a per-source lock to prevent double credit
  -- on concurrent invocations. Internal triggers keep their existing SECURITY DEFINER owner.
  v_old := pg_catalog.pg_get_functiondef('public.reconcile_ministry_service_points_v2(uuid)'::regprocedure);
  if position('buklod:service-reconcile:' in v_old)=0 then
    v_anchor := $a$  select *
  into rec$a$;
    if (length(v_old)-length(replace(v_old,v_anchor,'')))/length(v_anchor) <> 1 then
      raise exception 'Ministry reconciliation source drift; reconcile before applying';
    end if;
    execute replace(v_old,v_anchor,$a$  if pg_catalog.current_setting('transaction_isolation') not in ('read committed','read uncommitted') then
    raise exception 'Ministry reconciliation requires a fresh transaction snapshot' using errcode='40001';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('buklod:service-reconcile:'||p_assignment_id::text,0));

$a$ || v_anchor);
  end if;

  v_old := pg_catalog.pg_get_functiondef('public.reconcile_weekly_consistency_v2(uuid,date)'::regprocedure);
  if position('buklod:weekly-reconcile:' in v_old)=0 then
    v_anchor := $a$  SELECT *
  INTO cfg$a$;
    if (length(v_old)-length(replace(v_old,v_anchor,'')))/length(v_anchor) <> 1 then
      raise exception 'Weekly reconciliation source drift; reconcile before applying';
    end if;
    execute replace(v_old,v_anchor,$a$  -- Canonical Monday, not arbitrary overlapping rolling weeks.
  IF extract(isodow from p_week_start) <> 1 THEN RETURN; END IF;
  IF pg_catalog.current_setting('transaction_isolation') not in ('read committed','read uncommitted') THEN
    raise exception 'Weekly reconciliation requires a fresh transaction snapshot' using errcode='40001';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('buklod:weekly-reconcile:'||p_user_id::text||':'||p_week_start::text,0));

$a$ || v_anchor);
  end if;
end;
$patch$;

-- Internal functions must not be exposed to an unauthenticated API caller.
-- Preserve service_role and owner access; trigger execution is not a direct client grant.
revoke execute on function public.credit_community_social_points_v2(uuid,text,text,uuid) from public, anon, authenticated;
revoke execute on function public.reconcile_ministry_service_points_v2(uuid) from public, anon, authenticated;
revoke execute on function public.reconcile_weekly_consistency_v2(uuid,date) from public, anon, authenticated;
revoke execute on function public.reconcile_stage_completion_points(uuid) from public, anon;
-- Preserve the existing authenticated stage reconciliation interface.
grant execute on function public.reconcile_stage_completion_points(uuid) to authenticated;

do $verify$
begin
  if pg_catalog.has_function_privilege('anon','public.credit_community_social_points_v2(uuid,text,text,uuid)','EXECUTE')
     or pg_catalog.has_function_privilege('authenticated','public.credit_community_social_points_v2(uuid,text,text,uuid)','EXECUTE')
     or pg_catalog.has_function_privilege('anon','public.reconcile_ministry_service_points_v2(uuid)','EXECUTE')
     or pg_catalog.has_function_privilege('anon','public.reconcile_weekly_consistency_v2(uuid,date)','EXECUTE')
     or pg_catalog.has_function_privilege('anon','public.reconcile_stage_completion_points(uuid)','EXECUTE')
     or not pg_catalog.has_function_privilege('authenticated','public.reconcile_stage_completion_points(uuid)','EXECUTE') then
    raise exception 'Point internal RPC privilege invariant failed';
  end if;
end;
$verify$;

-- Prevent caller-supplied economic timestamps from bypassing rapid-window and
-- duplicate checks. Keep trusted background imports and historical rows untouched.
-- Comment body edits and moderation remain possible; source identity is immutable
-- for user-authenticated writes. Server-received timestamps are also used by QMP.
create or replace function private.buklod_comment_authoritative_source_v1()
returns trigger
language plpgsql volatile security invoker
set search_path = ''
as $source$
begin
  if (select auth.uid()) is null then return new; end if;
  if TG_OP='INSERT' then
    -- Serialize the actor's source qualification before downstream AFTER triggers.
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('buklod:comment-source:'||new.user_id::text,0)
    );
    new.created_at := pg_catalog.clock_timestamp();
  elsif TG_OP='UPDATE' then
    if new.id is distinct from old.id or new.user_id is distinct from old.user_id
       or new.post_id is distinct from old.post_id
       or new.parent_id is distinct from old.parent_id then
      raise exception 'Comment source identity is immutable' using errcode='42501';
    end if;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$source$;
revoke all on function private.buklod_comment_authoritative_source_v1() from public, anon, authenticated, service_role;
drop trigger if exists buklod_comment_authoritative_source_v1 on public.comments;
create trigger buklod_comment_authoritative_source_v1
before insert or update on public.comments
for each row execute function private.buklod_comment_authoritative_source_v1();
