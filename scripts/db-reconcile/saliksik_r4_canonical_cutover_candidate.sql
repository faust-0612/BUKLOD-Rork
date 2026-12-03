-- DEV candidate, run only against a disposable target until release review.
-- Requires a separately authenticated provider/manuscript gate. This script does not
-- invoke providers, seed manuscripts, change balances or create new API endpoints.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '15s';
do $cutover$
declare
  entry record;
  changed int;
  mode text := current_setting('buklod.saliksik_r4_cutover',true);
begin
  if mode is null or mode not in ('activate-canonical','restore-standby') then
    raise exception 'Explicit SALIKSIK cutover mode required';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('buklod.saliksik.r4.cutover',0));
  lock table public.saliksik_rollout in share row exclusive mode;
  lock table public.buklod_point_rules in share row exclusive mode;
  if (select count(*) from public.saliksik_rollout where id)=0 then
    raise exception 'Canonical rollout configuration missing';
  end if;
  if mode='activate-canonical' then
    if not exists(select 1 from public.saliksik_rollout where id and not member_enabled)
      or not exists(select 1 from storage.buckets where id='saliksik-source-originals' and not public)
      or strpos(pg_get_functiondef('public.saliksik_admin_master_review_v1(uuid,jsonb,boolean,text)'::regprocedure),'canonical_research_requires_independent_review')=0
      or strpos(pg_get_functiondef('public.saliksik_research_request_r4(uuid,text,text,text)'::regprocedure),'pg_advisory_xact_lock')=0
      or strpos(pg_get_functiondef('public.saliksik_internal_service_r4()'::regprocedure),'auth.role()')=0 then
      raise exception 'SALIKSIK standby guard verification failed';
    end if;
    if not exists(select 1 from public.bible_verses where translation_code='KJV') then
      raise exception 'Canonical KJV corpus missing';
    end if;
  end if;
  for entry in
    select p.oid, p.oid::regprocedure as signature, v.allowed
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid=p.pronamespace
    left join (values
      ('saliksik_catalog_v1(uuid)','authenticated'),
      ('saliksik_detail_v1(uuid,uuid)','authenticated'),
      ('saliksik_begin_v1(uuid,uuid)','authenticated'),
      ('saliksik_submit_v1(uuid,jsonb)','authenticated'),
      ('saliksik_master_get_v1(uuid)','authenticated'),
      ('saliksik_master_submit_v1(uuid,uuid,jsonb)','authenticated'),
      ('saliksik_manuscript_access_v1(uuid)','authenticated'),
      ('saliksik_academic_evidence_receipt_r4(uuid)','authenticated'),
      ('saliksik_my_research_r4(uuid)','authenticated'),
      ('saliksik_research_request_r4(uuid,text,text,text)','authenticated'),
      ('saliksik_research_status_r4(uuid)','authenticated'),
      ('saliksik_auto_lease_r4(uuid,uuid)','service_role'),
      ('saliksik_auto_store_r4(uuid,uuid,jsonb)','service_role'),
      ('saliksik_auto_hold_r4(uuid,uuid,text,boolean)','service_role'),
      ('saliksik_auto_master_lease_r4(uuid,uuid)','service_role'),
      ('saliksik_auto_master_settle_r4(uuid,uuid,jsonb,jsonb,boolean,text,jsonb,jsonb)','service_role'),
      ('saliksik_auto_master_hold_r4(uuid,uuid,text,boolean)','service_role')
    ) v(signature,allowed) on p.oid=to_regprocedure('public.'||v.signature)
    where n.nspname='public' and left(p.proname,9)='saliksik_'
  loop
    if mode='activate-canonical' and
      (has_function_privilege('anon',entry.oid,'execute') or has_function_privilege('authenticated',entry.oid,'execute')
       or has_function_privilege('service_role',entry.oid,'execute')) then
      raise exception 'Unexpected existing SALIKSIK access on %',entry.signature;
    end if;
    if mode='restore-standby' and entry.allowed is not null then
      execute format('revoke execute on function %s from %I',entry.signature,entry.allowed);
      if has_function_privilege(entry.allowed,entry.oid,'execute') then
        raise exception 'Residual SALIKSIK permission on %',entry.signature;
      end if;
    elsif mode='activate-canonical' and entry.allowed is not null then
      execute format('grant execute on function %s to %I',entry.signature,entry.allowed);
    end if;
  end loop;
  if mode='activate-canonical' then
    select count(*) into changed from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and left(p.proname,9)='saliksik_'
    and (has_function_privilege('authenticated',p.oid,'execute') or has_function_privilege('service_role',p.oid,'execute'));
    if changed<>17 then raise exception 'Incomplete SALIKSIK canonical grant set'; end if;
  end if;
  update public.buklod_point_rules r
    set is_active=(mode='activate-canonical')
    from (values ('saliksik_discover',10),('saliksik_investigate',20),('saliksik_master',35),('saliksik_series',50)) v(activity_type,bp)
    where r.activity_type=v.activity_type and r.base_points=v.bp and r.max_points_per_event=v.bp
    and r.is_active is distinct from (mode='activate-canonical');
  get diagnostics changed=row_count;
  if changed<>4 then raise exception 'SALIKSIK reward rule state or economics drift'; end if;
  update public.saliksik_rollout set member_enabled=(mode='activate-canonical'),updated_at=now()
    where id and member_enabled is distinct from (mode='activate-canonical');
  get diagnostics changed=row_count;
  if changed<>1 then raise exception 'SALIKSIK rollout state changed'; end if;
end;
$cutover$;
commit;
