-- DEV candidate. Verify under authenticated roles before coordinated activation.
create or replace function public.buklod_submit_offline_classwork_v1(
 p_expected_user uuid,p_classroom_id uuid,p_assignment_id uuid,p_request_id uuid,p_text text,p_link text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 u uuid:=auth.uid(); a public.buklod_education_classroom_assignments%rowtype;
 s public.buklod_education_classroom_submissions%rowtype;
 ctx jsonb; n integer; t text:=nullif(btrim(p_text),''); l text:=nullif(btrim(p_link),'');
begin
 if u is null or u is distinct from p_expected_user then raise exception 'Original account required' using errcode='42501'; end if;
 ctx:=public.buklod_classroom_context_v1(p_classroom_id);
 if coalesce((ctx->>'is_student')::boolean,false) is not true then raise exception 'Active student required' using errcode='42501'; end if;
 if p_request_id is null or (t is null and l is null) then raise exception 'Response required' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text||':'||p_assignment_id::text,0));
 select * into s from public.buklod_education_classroom_submissions where id=p_request_id;
 select * into a from public.buklod_education_classroom_assignments where id=p_assignment_id and classroom_id=p_classroom_id;
 if s.id is not null then
   if s.student_user_id is distinct from u or s.assignment_id is distinct from p_assignment_id or s.classroom_id is distinct from p_classroom_id or s.text_response is distinct from t or s.link_url is distinct from l then raise exception 'Request conflict' using errcode='22023'; end if;
   return jsonb_build_object('ok',true,'submission_id',s.id,'suggest_grade',coalesce(a.auto_grading_mode='RUBRIC_SUGGEST' and s.ai_suggested_score is null and s.status='SUBMITTED',false));
 end if;
 if a.id is null or a.status<>'PUBLISHED' or (a.available_from is not null and a.available_from>now()) or (a.closes_at is not null and a.closes_at<now()) then raise exception 'Assignment not open' using errcode='42501'; end if;
 if (t is not null and not coalesce('TEXT'=any(a.submission_types),false)) or (l is not null and not coalesce('LINK'=any(a.submission_types),false)) then raise exception 'Response type not accepted' using errcode='22023'; end if;
 select coalesce(max(attempt_no),0)+1 into n from public.buklod_education_classroom_submissions where student_user_id=u and assignment_id=p_assignment_id;
 insert into public.buklod_education_classroom_submissions(id,classroom_id,assignment_id,student_user_id,attempt_no,text_response,link_url,status,submitted_at)
 values(p_request_id,p_classroom_id,p_assignment_id,u,n,t,l,'SUBMITTED',now());
 insert into public.buklod_education_classroom_engagement_events(classroom_id,user_id,event_type,source_type,source_id)
 values(p_classroom_id,u,'ASSIGNMENT_SUBMITTED','ASSIGNMENT',p_assignment_id);
 return jsonb_build_object('ok',true,'submission_id',p_request_id,'suggest_grade',a.auto_grading_mode='RUBRIC_SUGGEST');
end;
$$;
revoke all on function public.buklod_submit_offline_classwork_v1(uuid,uuid,uuid,uuid,text,text) from public,anon;
grant execute on function public.buklod_submit_offline_classwork_v1(uuid,uuid,uuid,uuid,text,text) to authenticated;
