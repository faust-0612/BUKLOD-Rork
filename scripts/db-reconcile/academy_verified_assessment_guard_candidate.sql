begin;
set local lock_timeout='2s';set local statement_timeout='30s';
do $pre$ begin
 if to_regprocedure('private.buklod_academy_verified_assessment_v1(text,integer,jsonb,jsonb,text)') is not null then raise exception 'Already installed';end if;
 if pg_get_functiondef('public.buklod_academy_claim_research_review_v2(uuid,uuid)'::regprocedure) is distinct from $original$CREATE OR REPLACE FUNCTION public.buklod_academy_claim_research_review_v2(p_id uuid, p_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare rec record;
begin
 if (select auth.role()) <> 'service_role' then
  raise exception 'Trusted Academy reviewer required' using errcode='42501';
 end if;
 if p_id is null or p_token is null then raise exception 'Missing review token';end if;
 if not exists(select 1 from public.buklod_university_config where singleton and enabled)
   then raise exception 'Academy is not enabled';end if;
 update public.buklod_academy_research_submissions
 set status='REVIEWING',review_token=p_token,review_started_at=now(),
     review_attempts=review_attempts+1,updated_at=now()
 where id=p_id and (
   status='SUBMITTED'
   or (status='REVIEWING' and review_started_at<now()-interval '2 minutes')
 )
 returning id,user_id,research_key,research_type,title,method,bible_references,paper_text,
     review_attempts into rec;
 if not found then return jsonb_build_object('claimed',false);end if;
 return jsonb_build_object('claimed',true,'id',rec.id,'user_id',rec.user_id,
 'research_key',rec.research_key,'research_type',rec.research_type,
 'title',rec.title,'method',rec.method,'bible_references',rec.bible_references,
 'paper_text',rec.paper_text,'attempt',rec.review_attempts);
end;
$function$
$original$ then raise exception 'Source drift';end if;
if pg_get_functiondef('public.buklod_academy_finalize_research_review_v2(uuid,uuid,text,integer,jsonb,jsonb,text,text)'::regprocedure) is distinct from $original$CREATE OR REPLACE FUNCTION public.buklod_academy_finalize_research_review_v2(p_id uuid, p_token uuid, p_decision text, p_score integer, p_rubric jsonb, p_feedback jsonb, p_model text, p_evidence_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare rec record; amount integer; inserted integer:=0;
begin
 if (select auth.role()) <> 'service_role' then
  raise exception 'Trusted Academy reviewer required' using errcode='42501';end if;
 if p_decision not in ('VERIFIED','REWORK') or p_score not between 0 and 100
   or length(coalesce(p_model,'')) not between 3 and 100
   or p_evidence_hash !~ '^[a-f0-9]{64}$'
   or jsonb_typeof(p_rubric)<>'object' or jsonb_typeof(p_feedback)<>'object'
 then raise exception 'Invalid automated assessment payload';end if;
 update public.buklod_academy_research_submissions set
  status=p_decision,review_token=null,review_started_at=null,reviewed_at=now(),
  reviewer_note=left(coalesce(p_feedback->>'headline',''),500),
  ai_model=p_model,
  feedback_json=p_feedback,citations_verified=(p_decision='VERIFIED'),
  originality_checked=(p_decision='VERIFIED'),
  rubric_score=p_score,content_hash=p_evidence_hash,updated_at=now()
 where id=p_id and review_token=p_token and status='REVIEWING'
 returning user_id,research_key,research_type,review_attempts into rec;
 if not found then return jsonb_build_object('finalized',false,'reason','review_claim_expired');end if;
 insert into public.buklod_academy_research_review_history
  (submission_id,user_id,attempt_number,decision,score,rubric,feedback,evidence_hash,model)
 values(p_id,rec.user_id,rec.review_attempts,p_decision,p_score,p_rubric,p_feedback,p_evidence_hash,p_model)
 on conflict(submission_id,attempt_number) do nothing;
 amount:=case rec.research_type when 'design' then 40 when 'exegesis' then 60
  when 'comparative' then 80 when 'bachelors_capstone' then 100
  when 'masters_capstone' then 150 else 0 end;
 if p_decision='VERIFIED' then
  insert into public.buklod_university_uc_ledger
   (user_id,source_module,source_key,uc,verified_at,policy_version)
  values(rec.user_id,'saliksik_research',rec.research_key,amount,now(),'BU-ACADEMY-5')
  on conflict(user_id,source_module,source_key) do nothing;
  get diagnostics inserted = row_count;
 end if;
 return jsonb_build_object('finalized',true,'approved',p_decision='VERIFIED',
   'new_uc',case when inserted=1 then amount else 0 end,'score',p_score);
end;
$function$
$original$ then raise exception 'Source drift';end if;
if pg_get_functiondef('public.buklod_academy_release_research_review_v2(uuid,uuid)'::regprocedure) is distinct from $original$CREATE OR REPLACE FUNCTION public.buklod_academy_release_research_review_v2(p_id uuid, p_token uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if (select auth.role()) <> 'service_role' then
  raise exception 'Trusted Academy reviewer required' using errcode='42501';end if;
 update public.buklod_academy_research_submissions
 set status='SUBMITTED',review_token=null,review_started_at=null,updated_at=now()
 where id=p_id and review_token=p_token and status='REVIEWING';
 return found;
end;
$function$
$original$ then raise exception 'Source drift';end if;
if pg_get_functiondef('public.buklod_academy_reserve_ai_request_v2(uuid,text)'::regprocedure) is distinct from $original$CREATE OR REPLACE FUNCTION public.buklod_academy_reserve_ai_request_v2(p_user uuid, p_action text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare max_requests integer; current_requests integer;
begin
 if (select auth.role()) <> 'service_role' then
  raise exception 'Trusted reviewer required' using errcode='42501';
 end if;
 if p_user is null or p_action not in ('review','coach') then return false;end if;
 max_requests:=case when p_action='review' then 12 else 8 end;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(p_user::text||':'||p_action));
 select count(*)::integer into current_requests
 from public.buklod_academy_ai_usage
 where user_id=p_user and action=p_action and created_at>now()-interval '1 hour';
 if current_requests>=max_requests then return false;end if;
 insert into public.buklod_academy_ai_usage(user_id,action) values(p_user,p_action);
 return true;
end;$function$
$original$ then raise exception 'Source drift';end if;
 if has_function_privilege('service_role','public.buklod_academy_finalize_research_review_v2(uuid,uuid,text,integer,jsonb,jsonb,text,text)','execute') then raise exception 'Finalizer no longer on standby';end if;
end $pre$;
create function private.buklod_academy_verified_rubric_score_v1(p_rubric jsonb)
returns integer language plpgsql immutable security invoker set search_path='' as $fn$
declare k text; n integer; total integer:=0;
begin
 if jsonb_typeof(p_rubric) is distinct from 'object' then return null;end if;
 foreach k in array array['biblical_grounding','research_method','critical_reasoning','clarity','application'] loop
  if jsonb_typeof(p_rubric->k) is distinct from 'number' or coalesce(p_rubric->>k,'') !~ '^(100|[0-9]{1,2})$' then return null;end if;
  n:=(p_rubric->>k)::integer;
  if n < (case k when 'biblical_grounding' then 78 when 'research_method' then 65 when 'critical_reasoning' then 75 when 'clarity' then 60 else 0 end) then return null;end if;
  total:=total+n*(case k when 'biblical_grounding' then 25 when 'research_method' then 20 when 'critical_reasoning' then 25 when 'clarity' then 20 else 10 end);
 end loop;
 return (total+50)/100;
end $fn$;
revoke all on function private.buklod_academy_verified_rubric_score_v1(jsonb) from public,anon,authenticated,service_role;
create function private.buklod_academy_verified_assessment_v1(p_type text,p_score integer,p_rubric jsonb,p_feedback jsonb,p_model text)
returns boolean language plpgsql immutable security invoker set search_path='' as $fn$
declare first_score integer; second_score integer; threshold integer; second_pass jsonb;
begin
 threshold:=case p_type when 'design' then 80 when 'exegesis' then 80 when 'comparative' then 82 when 'bachelors_capstone' then 84 when 'masters_capstone' then 86 end;
 first_score:=private.buklod_academy_verified_rubric_score_v1(p_rubric);
 if threshold is null or first_score is null or first_score<threshold or p_score is null or (p_feedback->'source_verified') is distinct from 'true'::jsonb or coalesce(p_model,'') !~ '^gemini-[a-zA-Z0-9.-]+$' then return false;end if;
 if p_type in ('bachelors_capstone','masters_capstone') then
  second_pass:=p_feedback->'second_pass';
  second_score:=private.buklod_academy_verified_rubric_score_v1(second_pass->'rubric');
  return coalesce(p_feedback->>'method'='ai_canonical_bible_dual_pass_v3' and (second_pass->'agreement')='true'::jsonb and second_score>=threshold and (second_pass->'score')=to_jsonb(second_score) and coalesce(second_pass->>'model','') ~ '^gemini-[a-zA-Z0-9.-]+$' and p_score=least(first_score,second_score),false);
 end if;
 return coalesce(p_feedback->>'method'='ai_canonical_bible_review_v2' and p_score=first_score,false);
end $fn$;
revoke all on function private.buklod_academy_verified_assessment_v1(text,integer,jsonb,jsonb,text) from public,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.buklod_academy_claim_research_review_v2(p_id uuid, p_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare rec record;
begin
 if (select auth.role()) is distinct from 'service_role' then
  raise exception 'Trusted Academy reviewer required' using errcode='42501';
 end if;
 if p_id is null or p_token is null then raise exception 'Missing review token';end if;
 if not exists(select 1 from public.buklod_university_config where singleton and enabled)
   then raise exception 'Academy is not enabled';end if;
 update public.buklod_academy_research_submissions
 set status='REVIEWING',review_token=p_token,review_started_at=now(),
     review_attempts=review_attempts+1,updated_at=now()
 where id=p_id and (
   status='SUBMITTED'
   or (status='REVIEWING' and review_started_at<now()-interval '2 minutes')
 )
 returning id,user_id,research_key,research_type,title,method,bible_references,paper_text,
     review_attempts into rec;
 if not found then return jsonb_build_object('claimed',false);end if;
 return jsonb_build_object('claimed',true,'id',rec.id,'user_id',rec.user_id,
 'research_key',rec.research_key,'research_type',rec.research_type,
 'title',rec.title,'method',rec.method,'bible_references',rec.bible_references,
 'paper_text',rec.paper_text,'attempt',rec.review_attempts);
end;
$function$;

CREATE OR REPLACE FUNCTION public.buklod_academy_finalize_research_review_v2(p_id uuid, p_token uuid, p_decision text, p_score integer, p_rubric jsonb, p_feedback jsonb, p_model text, p_evidence_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare rec record; amount integer; inserted integer:=0; assessment_type text;
begin
 if (select auth.role()) is distinct from 'service_role' then
  raise exception 'Trusted Academy reviewer required' using errcode='42501';end if;
 if p_decision is null or p_score is null or p_evidence_hash is null or p_rubric is null or p_feedback is null or p_decision not in ('VERIFIED','REWORK') or p_score not between 0 and 100
   or length(coalesce(p_model,'')) not between 3 and 100
   or p_evidence_hash !~ '^[a-f0-9]{64}$'
   or jsonb_typeof(p_rubric)<>'object' or jsonb_typeof(p_feedback)<>'object'
 then raise exception 'Invalid automated assessment payload';end if;
 if p_decision='VERIFIED' then
  select research_type into assessment_type from public.buklod_academy_research_submissions where id=p_id and review_token=p_token and status='REVIEWING' for update;
  if not found then return jsonb_build_object('finalized',false,'reason','review_claim_expired');end if;
  if not private.buklod_academy_verified_assessment_v1(assessment_type,p_score,p_rubric,p_feedback,p_model) then raise exception 'Verified assessment does not satisfy academic rubric policy';end if;
 end if;
 update public.buklod_academy_research_submissions set
  status=p_decision,review_token=null,review_started_at=null,reviewed_at=now(),
  reviewer_note=left(coalesce(p_feedback->>'headline',''),500),
  ai_model=p_model,
  feedback_json=p_feedback,citations_verified=(p_decision='VERIFIED'),
  originality_checked=(p_decision='VERIFIED'),
  rubric_score=p_score,content_hash=p_evidence_hash,updated_at=now()
 where id=p_id and review_token=p_token and status='REVIEWING'
 returning user_id,research_key,research_type,review_attempts into rec;
 if not found then return jsonb_build_object('finalized',false,'reason','review_claim_expired');end if;
 insert into public.buklod_academy_research_review_history
  (submission_id,user_id,attempt_number,decision,score,rubric,feedback,evidence_hash,model)
 values(p_id,rec.user_id,rec.review_attempts,p_decision,p_score,p_rubric,p_feedback,p_evidence_hash,p_model)
 on conflict(submission_id,attempt_number) do nothing;
 amount:=case rec.research_type when 'design' then 40 when 'exegesis' then 60
  when 'comparative' then 80 when 'bachelors_capstone' then 100
  when 'masters_capstone' then 150 else 0 end;
 if p_decision='VERIFIED' then
  insert into public.buklod_university_uc_ledger
   (user_id,source_module,source_key,uc,verified_at,policy_version)
  values(rec.user_id,'saliksik_research',rec.research_key,amount,now(),'BU-ACADEMY-5')
  on conflict(user_id,source_module,source_key) do nothing;
  get diagnostics inserted = row_count;
 end if;
 return jsonb_build_object('finalized',true,'approved',p_decision='VERIFIED',
   'new_uc',case when inserted=1 then amount else 0 end,'score',p_score);
end;
$function$;

CREATE OR REPLACE FUNCTION public.buklod_academy_release_research_review_v2(p_id uuid, p_token uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if (select auth.role()) is distinct from 'service_role' then
  raise exception 'Trusted Academy reviewer required' using errcode='42501';end if;
 update public.buklod_academy_research_submissions
 set status='SUBMITTED',review_token=null,review_started_at=null,updated_at=now()
 where id=p_id and review_token=p_token and status='REVIEWING';
 return found;
end;
$function$;

CREATE OR REPLACE FUNCTION public.buklod_academy_reserve_ai_request_v2(p_user uuid, p_action text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare max_requests integer; current_requests integer;
begin
 if (select auth.role()) is distinct from 'service_role' then
  raise exception 'Trusted reviewer required' using errcode='42501';
 end if;
 if p_user is null or p_action not in ('review','coach') then return false;end if;
 max_requests:=case when p_action='review' then 12 else 8 end;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(p_user::text||':'||p_action));
 select count(*)::integer into current_requests
 from public.buklod_academy_ai_usage
 where user_id=p_user and action=p_action and created_at>now()-interval '1 hour';
 if current_requests>=max_requests then return false;end if;
 insert into public.buklod_academy_ai_usage(user_id,action) values(p_user,p_action);
 return true;
end;$function$;

revoke all on function public.buklod_academy_claim_research_review_v2(uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function public.buklod_academy_finalize_research_review_v2(uuid,uuid,text,integer,jsonb,jsonb,text,text) from public,anon,authenticated,service_role;
revoke all on function public.buklod_academy_release_research_review_v2(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.buklod_academy_release_research_review_v2(uuid,uuid) to service_role;
revoke all on function public.buklod_academy_reserve_ai_request_v2(uuid,text) from public,anon,authenticated,service_role;
do $test$ declare r jsonb:='{"biblical_grounding":90,"research_method":90,"critical_reasoning":90,"clarity":90,"application":90}'; f jsonb:='{"source_verified":true,"method":"ai_canonical_bible_review_v2"}'; dual jsonb;begin
 if not private.buklod_academy_verified_assessment_v1('design',90,r,f,'gemini-test') then raise exception 'Valid design rejected';end if;
 if private.buklod_academy_verified_assessment_v1('design',100,r,f,'gemini-test') or private.buklod_academy_verified_assessment_v1('design',90,r||'{"evidence":100,"biblical_grounding":null}',f,'gemini-test') or private.buklod_academy_verified_assessment_v1('design',90,r||'{"critical_reasoning":50}',f,'gemini-test') or private.buklod_academy_verified_assessment_v1('design',90,r,'{}','gemini-test') or private.buklod_academy_verified_assessment_v1('masters_capstone',90,r,f,'gemini-test') then raise exception 'Invalid evidence accepted';end if;
 dual:=jsonb_build_object('source_verified',true,'method','ai_canonical_bible_dual_pass_v3','second_pass',jsonb_build_object('agreement',true,'score',90,'rubric',r,'model','gemini-test'));
 if not private.buklod_academy_verified_assessment_v1('masters_capstone',90,r,dual,'gemini-test') or private.buklod_academy_verified_assessment_v1('masters_capstone',90,r,jsonb_set(dual,'{second_pass,agreement}','false'),'gemini-test') then raise exception 'Dual grading assertion failed';end if;
 if has_function_privilege('service_role','public.buklod_academy_finalize_research_review_v2(uuid,uuid,text,integer,jsonb,jsonb,text,text)','execute') or has_function_privilege('authenticated','public.buklod_academy_finalize_research_review_v2(uuid,uuid,text,integer,jsonb,jsonb,text,text)','execute') then raise exception 'Standby altered';end if;
end $test$;
commit;
