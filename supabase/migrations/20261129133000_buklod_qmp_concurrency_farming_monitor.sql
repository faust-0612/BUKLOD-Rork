-- DEV only until isolated database and client QA. No historical mutations.
-- Serialize QMP cap read + credit per recipient, including cross-period velocity checks.
-- A comment can award both actor and creator: acquire the same locks in UUID order.
create or replace function private.buklod_qmp_lock_recipients_v1(p_first uuid,p_second uuid default null)
returns void language plpgsql volatile security invoker set search_path='' as $lock$
declare v_user uuid;
begin
  if pg_catalog.current_setting('transaction_isolation') not in ('read committed','read uncommitted') then
    raise exception 'QMP settlement requires a fresh transaction snapshot' using errcode='40001';
  end if;
  for v_user in select distinct x from unnest(array[p_first,p_second]) t(x) where x is not null order by x loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('buklod:qmp-recipient:'||v_user::text,0));
  end loop;
end;
$lock$;
revoke all on function private.buklod_qmp_lock_recipients_v1(uuid,uuid) from public,anon,authenticated,service_role;

do $patch$
declare v_def text; v_anchor text;
begin
  v_def:=pg_get_functiondef('private.buklod_community_qmp_record_event_v1(uuid,uuid,text,text,bigint,bigint,text,text,text,jsonb)'::regprocedure);
  if position('private.buklod_qmp_lock_recipients_v1(' in v_def)=0 then
    v_anchor:=$a$  select id into v_existing from private.buklod_community_qmp_events where source_event_key=p_source_event_key;$a$;
    if (length(v_def)-length(replace(v_def,v_anchor,'')))/length(v_anchor)<>1 then raise exception 'QMP record source drift'; end if;
    v_def:=replace(v_def,v_anchor,$a$  perform private.buklod_qmp_lock_recipients_v1(p_user_id);
  select id into v_existing from private.buklod_community_qmp_events where source_event_key=left(p_source_event_key,220) and user_id=p_user_id;$a$);
    -- Return an ID only for a newly inserted event. Callers use non-null
    -- to advance missions; an old ID would let replay advance mission progress.
    v_anchor:=$a$  if v_existing is not null then return v_existing; end if;$a$;
    if (length(v_def)-length(replace(v_def,v_anchor,'')))/length(v_anchor)<>1 then raise exception 'QMP existing source drift'; end if;
    v_def:=replace(v_def,v_anchor,$a$  if v_existing is not null then return null; end if;$a$);
    v_anchor:=$a$  ) returning id into v_id;
  insert into private.buklod_community_qmp_accounts$a$;
    if (length(v_def)-length(replace(v_def,v_anchor,'')))/length(v_anchor)<>1 then raise exception 'QMP insert source drift'; end if;
    v_def:=replace(v_def,v_anchor,$a$  ) on conflict(source_event_key) do nothing returning id into v_id;
  if v_id is null then return null; end if;
  insert into private.buklod_community_qmp_accounts$a$);
    execute v_def;
  end if;
  v_def:=pg_get_functiondef('private.buklod_community_qmp_after_comment_v1()'::regprocedure);
  if position('private.buklod_qmp_lock_recipients_v1(' in v_def)=0 then
    v_anchor:=$a$  select p.user_id into v_creator from public.community_posts p where p.id=new.post_id;$a$;
    if (length(v_def)-length(replace(v_def,v_anchor,'')))/length(v_anchor)<>1 then raise exception 'QMP comment source drift'; end if;
    execute replace(v_def,v_anchor,v_anchor||$a$
  perform private.buklod_qmp_lock_recipients_v1(new.user_id,v_creator);
  if exists(select 1 from private.buklod_community_qmp_events e
    where e.source_event_key='comment:'||new.id::text) then return new; end if;$a$);
  end if;
  v_def:=pg_get_functiondef('private.buklod_community_qmp_after_post_v1()'::regprocedure);
  if position('private.buklod_qmp_lock_recipients_v1(' in v_def)=0 then
    v_anchor:=$a$  if new.user_id is null or new.is_reel=true or new.is_hidden or new.deleted_at is not null then return new; end if;$a$;
    if (length(v_def)-length(replace(v_def,v_anchor,'')))/length(v_anchor)<>1 then raise exception 'QMP post source drift'; end if;
    execute replace(v_def,v_anchor,v_anchor||$a$
  perform private.buklod_qmp_lock_recipients_v1(new.user_id);
  if exists(select 1 from private.buklod_community_qmp_events e
    where e.source_event_key='post:'||new.id::text) then return new; end if;$a$);
  end if;
end;
$patch$;

-- Aggregate-only System Admin monitor. Authenticated RPC has an explicit server-side
-- System Admin gate; no user identifiers, content, evidence, raw keys, or mutation.
create or replace function public.admin_get_buklod_point_farming_monitor_v1()
returns jsonb language plpgsql stable security definer set search_path='' as $monitor$
declare v_report jsonb;
begin
  if (select auth.uid()) is null or not public.is_system_admin() then
    raise exception 'System Admin access required' using errcode='42501';
  end if;
  select report into v_report from (
with bounds as (select statement_timestamp() as as_of,statement_timestamp()-interval '7 days' as start_at),
credits as (select l.user_id,l.activity_type,l.points,l.claim_state,l.source_key,l.created_at from public.buklod_points_ledger l,bounds b where l.direction='credit' and l.created_at>=b.start_at and l.created_at<b.as_of),
daily as (select activity_type,user_id,(created_at at time zone 'Asia/Manila')::date local_day,count(*) events,sum(points) bp from credits group by 1,2,3),
activity as (select activity_type,count(*) events,sum(points) bp,coalesce(sum(points) filter(where claim_state='pending'),0) pending_bp,count(*) filter(where nullif(btrim(source_key),'') is null) missing_source_keys from credits group by 1),
peaks as (select activity_type,max(events) max_events_per_user_day,max(bp) max_bp_per_user_day,count(*) filter(where events>10) user_days_over_ten from daily group by 1),
qmp as (select count(*) filter(where e.state in ('QUALIFIED','FINALIZED')) qualified,count(*) filter(where e.state='DISQUALIFIED') disqualified,count(*) filter(where e.state in ('PENDING','HELD')) pending_or_held from private.buklod_community_qmp_events e,bounds b where e.created_at>=b.start_at and e.created_at<b.as_of),
social as (select count(*) filter(where e.qualification_state='qualified') qualified,count(*) filter(where e.qualification_state='held') held,count(*) filter(where e.qualification_reason='self_interaction') self_excluded from private.buklod_r36_social_impact_events e,bounds b where e.created_at>=b.start_at and e.created_at<b.as_of)
select jsonb_build_object('as_of',b.as_of,'start_at',b.start_at,'timezone','Asia/Manila','activities',coalesce((select jsonb_agg(to_jsonb(a)||to_jsonb(k) order by a.bp desc,a.activity_type) from activity a join peaks k using(activity_type)),'[]'::jsonb),'qmp',to_jsonb(q),'social',to_jsonb(s),'referral_flags',(select count(*) from private.buklod_r38_fraud_flags f where f.created_at>=b.start_at and f.created_at<b.as_of),'anon_mint_open',has_function_privilege('anon','public.credit_community_social_points_v2(uuid,text,text,uuid)','execute'),'comment_budget_present',to_regprocedure('private.buklod_comment_bp_budget_v1(uuid,uuid,text,integer)') is not null) report from bounds b cross join qmp q cross join social s
  ) summary;
  return v_report;
end;
$monitor$;
revoke all on function public.admin_get_buklod_point_farming_monitor_v1() from public,anon,authenticated,service_role;
grant execute on function public.admin_get_buklod_point_farming_monitor_v1() to authenticated;
