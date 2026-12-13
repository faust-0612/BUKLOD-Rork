-- Synthetic fixture: explicitly emulate the authorized System Admin, never live identity.
create or replace function public.buklod_is_system_admin() returns bool language sql stable as $$select auth.uid()='00000000-0000-4000-8000-000000000004'::uuid$$;
do $test$
declare m uuid:='00000000-0000-4000-8000-000000000001'; a uuid:='00000000-0000-4000-8000-000000000002'; admin_id uuid:='00000000-0000-4000-8000-000000000004'; sc uuid:='00000000-0000-4000-8000-000000000010'; s uuid; c uuid; c1 uuid; result jsonb; n int; count_before bigint; qmp_before bigint;
begin
 select count(*) into count_before from public.buklod_points_ledger;
 select count(*) into qmp_before from private.buklod_community_qmp_events;
 for n in 1..3 loop
  s:=gen_random_uuid();
  insert into private.buklod_mentor_timed_sessions_v1(id,mentor_id,scope_id,lesson_kind,lesson_id,lesson_version,request_id,venue,started_at,ended_at,state)
  values(s,m,sc,'canonical',gen_random_uuid(),'fixture',gen_random_uuid(),'Synthetic venue',now()-interval '1 hour',now()-interval '30 minutes','ended_pending_evidence');
  insert into private.buklod_mentor_timed_attendees_v1(session_id,user_id) values(s,a);
  perform set_config('request.jwt.claim.sub',a::text,false);
  begin perform public.buklod_admin_open_mentoring_integrity_v1(s,m,'Fixture evidence report');raise exception 'Unauthorized case accepted' using errcode='XX000';exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claim.sub',admin_id::text,false);
  c:=public.buklod_admin_open_mentoring_integrity_v1(s,m,'Fixture evidence report');
  if public.buklod_admin_open_mentoring_integrity_v1(s,m,'Duplicate report')<>c then raise exception 'CASE_DUPLICATE';end if;
  if private.buklod_mentoring_integrity_timed_reason_v1(s,null) is distinct from 'INTEGRITY_CASE_REVIEW' then raise exception 'OPEN_CASE_NOT_HELD';end if;
  result:=public.buklod_admin_decide_mentoring_integrity_v1(c,'cheating','Fixture confirmed violation');
  if (result->>'suspension_until')::timestamptz<clock_timestamp()+make_interval(days=>case n when 1 then 7 when 2 then 30 else 90 end)-interval '1 minute' or (result->>'requires_requalification')::bool is distinct from (n=3) then raise exception 'PENALTY_TIER_MISMATCH %',result;end if;
  if private.buklod_mentoring_integrity_timed_reason_v1(s,null) is distinct from 'INTEGRITY_REWARD_DISQUALIFIED' then raise exception 'INVALID_SOURCE_NOT_BLOCKED';end if;
  if not private.buklod_mentoring_integrity_suspension_v1(m,clock_timestamp()) then raise exception 'SUSPENSION_NOT_ACTIVE';end if;
  if n=1 then c1:=c;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',a::text,false);
 if public.buklod_appeal_mentoring_integrity_v1(c1,'Unrelated participant appeal') then raise exception 'CROSS_USER_APPEAL';end if;
 perform set_config('request.jwt.claim.sub',m::text,false);
 if not public.buklod_appeal_mentoring_integrity_v1(c1,'Fixture request for appeal') then raise exception 'APPEAL_NOT_ACCEPTED';end if;
 if public.buklod_appeal_mentoring_integrity_v1(c1,'Duplicate appeal request') then raise exception 'DUPLICATE_APPEAL';end if;
 if jsonb_array_length(public.buklod_my_mentoring_integrity_v1()->'cases')<>3 then raise exception 'OWN_CASES_MISSING';end if;
 perform set_config('request.jwt.claim.sub',admin_id::text,false);
 if not public.buklod_admin_resolve_mentoring_integrity_appeal_v1(c1,true,'Fixture correction on appeal') then raise exception 'APPEAL_RESOLUTION_FAILED';end if;
 if public.buklod_admin_requalify_mentoring_integrity_v1(c,'Too early to requalify') then raise exception 'EARLY_REQUALIFICATION';end if;
 if (select count(*) from public.buklod_points_ledger)<>count_before or (select count(*) from private.buklod_community_qmp_events)<>qmp_before then raise exception 'PENALTY_MUTATED_EXISTING_LEDGER';end if;
 if has_function_privilege('anon','public.buklod_my_mentoring_integrity_v1()','execute') or has_table_privilege('authenticated','private.buklod_mentoring_integrity_cases_v1','select') then raise exception 'INTEGRITY_ACL_BYPASS';end if;
end $test$;
