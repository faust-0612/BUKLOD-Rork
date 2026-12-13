-- Real migrated functions on fictional rows; no live DB.
do $qa$
declare
  u uuid := '10000000-0000-4000-8000-000000000001';
  creator uuid;
  post_id uuid;
  event_id uuid;
  r jsonb;
  total bigint;
  n integer;
  day_start timestamptz := ((now() at time zone 'Asia/Manila')::date)::timestamp at time zone 'Asia/Manila';
begin
  -- 4 creators, 4 events each. Per-creator ceiling 6 BP, total ceiling 20 BP.
  for j in 1..4 loop
    creator := gen_random_uuid();
    post_id := gen_random_uuid();
    insert into public.community_posts values(post_id,creator);
    for i in 1..4 loop
      event_id := gen_random_uuid();
      insert into private.buklod_r36_social_impact_events values
        (event_id,u,creator,post_id,'comment','qualified',1,'fixture',now()+make_interval(secs=>i+j*10));
      r:=private.buklod_r36_settle_engager_event_v1(event_id,'fixture');
      -- Same event must not create a second BP ledger row.
      perform private.buklod_r36_settle_engager_event_v1(event_id,'fixture');
    end loop;
    select coalesce(sum(l.points),0) into total
      from public.buklod_points_ledger l join private.buklod_r36_social_impact_events e on e.id=l.source_id
      where l.user_id=u and e.creator_user_id=creator and l.direction='credit';
    if total>6 then raise exception 'Creator pair cap exceeded: %',total; end if;
  end loop;
  select sum(points),count(*) into total,n from public.buklod_points_ledger
    where user_id=u and direction='credit' and activity_type='r36_engager_comment';
  if total<>20 or n<>10 then raise exception 'Expected 20 BP and 10 rows, got %/%',total,n; end if;
  -- Same budget across old/new paths; this legitimate source cannot mint extra BP.
  event_id:=gen_random_uuid();
  insert into public.comments(id,user_id,post_id,body) values(event_id,u,post_id,'Fixture valid comment');
  perform public.credit_community_social_points_v2(u,'community_comment','community_comment:'||event_id::text,event_id);
  if exists(select 1 from public.buklod_points_ledger where source_id=event_id) then raise exception 'Legacy cap bypass'; end if;
  -- Existing historical credit unchanged.
  if not exists(select 1 from public.buklod_points_ledger where source_key='historical-fixture' and points=2 and claim_state='claimed' and created_at<day_start) then raise exception 'Historical credit changed'; end if;
  if (select coalesce(sum(units),0) from private.buklod_r36_bcu_ledger where user_id=u)<>2 then raise exception 'BCU cap changed'; end if;
  perform public.reconcile_ministry_service_points_v2('30000000-0000-4000-8000-000000000001');
  perform public.reconcile_ministry_service_points_v2('30000000-0000-4000-8000-000000000001');
  if (select sum(points) from public.buklod_points_ledger where activity_type='ministry_activity')<>15 then raise exception 'Ministry replay'; end if;
  perform public.reconcile_weekly_consistency_v2(u, date_trunc('week',now() at time zone 'Asia/Manila')::date+1);
  if exists(select 1 from public.buklod_points_ledger where activity_type='weekly_consistency') then raise exception 'Overlapping week credited'; end if;
  perform public.reconcile_weekly_consistency_v2(u, date_trunc('week',now() at time zone 'Asia/Manila')::date);
  perform public.reconcile_weekly_consistency_v2(u, date_trunc('week',now() at time zone 'Asia/Manila')::date);
  if (select sum(points) from public.buklod_points_ledger where activity_type='weekly_consistency')<>20 then raise exception 'Weekly replay'; end if;
  if has_function_privilege('anon','public.credit_community_social_points_v2(uuid,text,text,uuid)','EXECUTE') then raise exception 'Anonymous mint remains executable'; end if;
  if not has_function_privilege('service_role','public.credit_community_social_points_v2(uuid,text,text,uuid)','EXECUTE') then raise exception 'Service role access lost'; end if;
end
$qa$;
-- Authenticated source timestamps and identity cannot be manipulated.
grant select,insert,update on public.comments to authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
insert into public.comments(id,user_id,post_id,body,created_at)
select '40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','Body','2001-01-01'::timestamptz;
update public.comments set body='Edited body',created_at='2002-01-01' where id='40000000-0000-4000-8000-000000000001';
do $qa$
begin
 if not exists(select 1 from public.comments where id='40000000-0000-4000-8000-000000000001' and body='Edited body' and created_at>now()-interval '1 minute') then raise exception 'Server time or edit failed'; end if;
 begin
  update public.comments set post_id=gen_random_uuid() where id='40000000-0000-4000-8000-000000000001';
  raise exception 'Comment identity unexpectedly mutable';
 exception when insufficient_privilege then null; end;
end
$qa$;
reset role;
select set_config('request.jwt.claim.sub','',false);
select 'ANTIFARMING_FIXTURE_PASS' as verdict;
