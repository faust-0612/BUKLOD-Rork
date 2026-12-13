-- Disposable synthetic notification sink; no real notifications or accounts.
create table private.fixture_integrity_notices(id uuid primary key default gen_random_uuid(),subject_id uuid,kind text,data jsonb,dedupe text unique);
create function public.buklod_queue_notification_once_v1(uuid,text,text,text,jsonb,text) returns uuid language plpgsql as $fn$
declare result uuid;begin insert into private.fixture_integrity_notices(subject_id,kind,data,dedupe) values($1,$4,$5,$6) on conflict(dedupe) do update set dedupe=excluded.dedupe returning id into result;return result;end;$fn$;
do $test$
declare m uuid:='00000000-0000-4000-8000-000000000001'; learner uuid:='00000000-0000-4000-8000-000000000002'; admin_id uuid:='00000000-0000-4000-8000-000000000004'; sc uuid:='00000000-0000-4000-8000-000000000010'; s uuid:=gen_random_uuid(); cid uuid; result jsonb;
begin
 insert into private.buklod_mentor_timed_sessions_v1(id,mentor_id,scope_id,lesson_kind,lesson_id,lesson_version,request_id,venue,started_at,ended_at,state)
 values(s,m,sc,'canonical',gen_random_uuid(),'fixture',gen_random_uuid(),'Synthetic venue',now()-interval '1 hour',now()-interval '30 minutes','ended_pending_evidence');
 insert into private.buklod_mentor_timed_attendees_v1(session_id,user_id) values(s,learner);
 perform set_config('request.jwt.claim.sub',admin_id::text,false);
 cid:=public.buklod_admin_open_mentoring_integrity_v1(s,learner,'Synthetic participant-specific evidence');
 if public.buklod_admin_open_mentoring_integrity_v1(s,learner,'Duplicate report')<>cid then raise exception 'CASE_RETRY_FAILED';end if;
 if (select count(*) from private.fixture_integrity_notices where subject_id=learner)<>1 then raise exception 'NOTICE_DEDUPE_FAILED';end if;
 result:=public.buklod_admin_mentoring_integrity_dashboard_v1(s::text,10);
 if jsonb_array_length(result->'cases')<>1 or jsonb_array_length(result->'sessions')<>1 or jsonb_array_length(result->'sessions'->0->'participants')<>2 then raise exception 'ADMIN_DASHBOARD_MISMATCH';end if;
 begin perform public.buklod_admin_decide_mentoring_integrity_v1(cid,'cheating','Premature confirmed finding');raise exception 'MISSING_RESPONSE_GUARD' using errcode='XX000';exception when sqlstate '55000' then null;end;
 perform set_config('request.jwt.claim.sub',m::text,false);
 begin perform public.buklod_admin_mentoring_integrity_dashboard_v1(null,10);raise exception 'ADMIN_ACCESS_BYPASS' using errcode='XX000';exception when insufficient_privilege then null;end;
 if public.buklod_respond_mentoring_integrity_v1(cid,'Unrelated participant response') then raise exception 'CROSS_USER_RESPONSE';end if;
 if exists(select 1 from jsonb_array_elements(public.buklod_my_mentoring_integrity_details_v2(cid)->'cases') x where x->>'id'=cid::text) then raise exception 'CROSS_USER_CASE_READ';end if;
 perform set_config('request.jwt.claim.sub',learner::text,false);
 result:=public.buklod_my_mentoring_integrity_details_v2(cid);
 if result->'cases'->0->>'id' is distinct from cid::text then raise exception 'FOCUSED_CASE_MISSING';end if;
 if not public.buklod_respond_mentoring_integrity_v1(cid,'Synthetic explanation before decision') then raise exception 'RESPONSE_REJECTED';end if;
 if public.buklod_respond_mentoring_integrity_v1(cid,'Second response must not overwrite first') then raise exception 'RESPONSE_REPLAY_MUTATION';end if;
 perform set_config('request.jwt.claim.sub',admin_id::text,false);
 result:=public.buklod_admin_decide_mentoring_integrity_v1(cid,'cheating','Finding after participant statement');
 if result->>'state' is distinct from 'confirmed' then raise exception 'DECISION_FAILED';end if;
 if (select count(*) from private.fixture_integrity_notices where subject_id=learner)<>2 then raise exception 'DECISION_NOTICE_MISSING';end if;
 if has_function_privilege('anon','public.buklod_admin_mentoring_integrity_dashboard_v1(text,integer)','execute') or has_function_privilege('anon','public.buklod_my_mentoring_integrity_details_v2(uuid)','execute') then raise exception 'CASE_API_ACL_BYPASS';end if;
end $test$;
