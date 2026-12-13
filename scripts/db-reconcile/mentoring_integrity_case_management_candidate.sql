-- Incremental case management, private response opportunity, and notification routing.
-- No ledger mutations; no feature activation. System Admin only for case search/decision.
begin;
alter table private.buklod_mentoring_integrity_cases_v1
 add column notice_sent_at timestamptz,
 add column response_note text check(length(response_note) between 10 and 1000),
 add column responded_at timestamptz,
 add constraint buklod_integrity_response_pair_v1 check((response_note is null)=(responded_at is null));
create function private.buklod_notify_mentoring_integrity_v1(p_id uuid,p_subject uuid,p_phase text)
returns boolean language plpgsql set search_path='' as $fn$
declare nid uuid;
begin
 if p_phase not in ('opened','decided','appeal_decided') then raise exception 'Unsupported notice';end if;
 begin
  nid:=public.buklod_queue_notification_once_v1(p_subject,'Private account review',
   'A private participation review update is available. Open your account to read or respond.',
   'mentoring_integrity',jsonb_build_object('route','/mentoring?integrityCaseId='||p_id::text,'case_id',p_id),
   'mentoring_integrity:'||p_id::text||':'||p_phase);
 exception when others then
  raise warning 'Mentoring integrity notice could not be queued';return false;
 end;
 return nid is not null;
end; $fn$;
revoke all on function private.buklod_notify_mentoring_integrity_v1(uuid,uuid,text) from public,anon,authenticated,service_role;
create function public.buklod_respond_mentoring_integrity_v1(p_case uuid,p_note text)
returns boolean language plpgsql security definer set search_path='' as $fn$
begin
 if auth.uid() is null or length(trim(coalesce(p_note,''))) not between 10 and 1000 then raise exception 'Sign in and provide your statement' using errcode='42501';end if;
 update private.buklod_mentoring_integrity_cases_v1 set response_note=trim(p_note),responded_at=clock_timestamp()
 where id=p_case and subject_id=auth.uid() and state='review' and responded_at is null;
 return found;
end; $fn$;
create function public.buklod_my_mentoring_integrity_details_v2(p_case uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare actor uuid:=auth.uid();
begin
 if actor is null then raise exception 'Sign in required' using errcode='42501';end if;
 return jsonb_build_object(
 'reward_suspended',private.buklod_mentoring_integrity_suspension_v1(actor,now()),
 'confirmed_strikes',(select count(*) from private.buklod_mentoring_integrity_cases_v1 where subject_id=actor and state='confirmed' and finding in ('cheating','collusion','systematic_fraud')),
 'cases',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'session_id',c.session_id,'state',c.state,'finding',c.finding,'decision_note',c.decision_note,'decided_at',c.decided_at,'suspension_until',c.suspension_until,'requires_requalification',c.requires_requalification,'requalified_at',c.requalified_at,'appealed_at',c.appealed_at,'appeal_result',c.appeal_result,'appeal_review_note',c.appeal_review_note,'opened_at',c.opened_at,'evidence_note',c.evidence_note,'responded_at',c.responded_at,'response_note',c.response_note,'response_due_at',c.notice_sent_at+interval '24 hours') order by (c.id=p_case) desc nulls last,(c.state='review') desc,c.opened_at desc)
 from (select * from private.buklod_mentoring_integrity_cases_v1 where subject_id=actor order by (id=p_case) desc nulls last,(state='review') desc,opened_at desc limit 50) c),'[]'::jsonb));
end; $fn$;
create function public.buklod_admin_mentoring_integrity_dashboard_v1(p_search text default null,p_limit integer default 30)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare term text:=left(trim(coalesce(p_search,'')),100); lim int:=greatest(1,least(coalesce(p_limit,30),50)); is_id bool;
begin
 if auth.uid() is null or not coalesce(public.buklod_is_system_admin(),false) then raise exception 'System Admin required' using errcode='42501';end if;
 is_id:=term~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
 if length(term)=1 then raise exception 'Enter at least two search characters';end if;
 return jsonb_build_object('cases',coalesce((
 select jsonb_agg(to_jsonb(c) order by c.priority,c.opened_at desc,c.id) from (
 select x.id,x.session_id,x.subject_id,x.mentor_id,coalesce(p.full_name,'Member') subject_name,coalesce(m.full_name,'Mentor') mentor_name,x.state,x.finding,x.evidence_note,x.decision_note,x.opened_at,x.notice_sent_at,x.notice_sent_at+interval '24 hours' response_due_at,x.responded_at,x.response_note,x.decided_at,x.suspension_until,x.requires_requalification,x.requalified_at,x.appeal_note,x.appealed_at,x.appeal_result,x.appeal_review_note,
 case when x.state='review' then 0 when x.state='confirmed' and x.appealed_at is not null and x.appeal_result is null then 1 else 2 end priority
 from private.buklod_mentoring_integrity_cases_v1 x left join public.profiles p on p.id=x.subject_id left join public.profiles m on m.id=x.mentor_id
 where term='' or (is_id and (x.id::text=lower(term) or x.session_id::text=lower(term) or x.subject_id::text=lower(term))) or (not is_id and (strpos(lower(coalesce(p.full_name,'')),lower(term))>0 or strpos(lower(coalesce(m.full_name,'')),lower(term))>0))
 order by priority,x.opened_at desc,x.id limit lim
 ) c),'[]'::jsonb),
 'sessions',coalesce((
 select jsonb_agg(jsonb_build_object('id',s.id,'mentor_id',s.mentor_id,'mentor_name',s.mentor_name,'lesson_title',s.lesson_title,'started_at',s.started_at,'state',s.state,'participants',coalesce((
  select jsonb_agg(jsonb_build_object('id',z.id,'name',z.name,'role',z.role) order by z.role desc,z.name,z.id)
  from (select s.mentor_id id,s.mentor_name name,'mentor'::text role union all
  select a.user_id,coalesce(p.full_name,'Learner'),'mentee'::text from private.buklod_mentor_timed_attendees_v1 a left join public.profiles p on p.id=a.user_id where a.session_id=s.id and a.user_id<>s.mentor_id) z
 ),'[]'::jsonb)) order by s.started_at desc,s.id) from (
 select t.id,t.mentor_id,coalesce(p.full_name,'Mentor') mentor_name,t.started_at,t.state,coalesce(l.title,r.title_fil,'Official lesson') lesson_title
 from private.buklod_mentor_timed_sessions_v1 t left join public.profiles p on p.id=t.mentor_id
 left join public.learning_lessons l on t.lesson_kind='canonical' and l.id=t.lesson_id
 left join public.mentoring_lesson_releases r on t.lesson_kind='release' and r.id=t.lesson_id
 where (is_id and (t.id::text=lower(term) or t.mentor_id::text=lower(term))) or
 (not is_id and t.started_at>=now()-interval '90 days' and (term='' or strpos(lower(coalesce(p.full_name,'')),lower(term))>0))
 order by t.started_at desc,t.id limit lim
 ) s),'[]'::jsonb));
end; $fn$;
revoke all on function public.buklod_respond_mentoring_integrity_v1(uuid,text),public.buklod_my_mentoring_integrity_details_v2(uuid),public.buklod_admin_mentoring_integrity_dashboard_v1(text,integer) from public,anon,authenticated,service_role;
grant execute on function public.buklod_respond_mentoring_integrity_v1(uuid,text),public.buklod_my_mentoring_integrity_details_v2(uuid),public.buklod_admin_mentoring_integrity_dashboard_v1(text,integer) to authenticated;
CREATE OR REPLACE FUNCTION public.buklod_admin_open_mentoring_integrity_v1(p_session uuid, p_subject uuid, p_evidence_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); mentor uuid; result uuid;
begin
 if actor is null or not coalesce(public.buklod_is_system_admin(),false) then raise exception 'System Admin required' using errcode='42501';end if;
 if length(trim(coalesce(p_evidence_note,''))) not between 10 and 500 or p_subject is null or p_subject=actor then raise exception 'Specific evidence and subject required';end if;
 select s.mentor_id into mentor from private.buklod_mentor_timed_sessions_v1 s where s.id=p_session;
 if not found or (p_subject<>mentor and not exists(select 1 from private.buklod_mentor_timed_attendees_v1 a where a.session_id=p_session and a.user_id=p_subject)) then raise exception 'Not a participant of the canonical session';end if;
 perform pg_advisory_xact_lock(hashtextextended('buklod:mentor-reward:'||mentor::text,0));
 insert into private.buklod_mentoring_integrity_cases_v1(session_id,subject_id,mentor_id,opened_by,evidence_note)
 values(p_session,p_subject,mentor,actor,trim(p_evidence_note)) on conflict(session_id,subject_id) do nothing returning id into result;
 if result is null then select id into result from private.buklod_mentoring_integrity_cases_v1 where session_id=p_session and subject_id=p_subject;end if;
 if exists(select 1 from private.buklod_mentoring_integrity_cases_v1 where id=result and state='review' and notice_sent_at is null)
 and private.buklod_notify_mentoring_integrity_v1(result,p_subject,'opened') then
  update private.buklod_mentoring_integrity_cases_v1 set notice_sent_at=clock_timestamp() where id=result and notice_sent_at is null;
 end if;
 perform private.buklod_mentoring_integrity_queue_review_v1(p_session);
 return result;
end; $function$;

CREATE OR REPLACE FUNCTION public.buklod_admin_decide_mentoring_integrity_v1(p_case uuid, p_finding text, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); c private.buklod_mentoring_integrity_cases_v1; prior int; days int; ts timestamptz:=clock_timestamp(); until_at timestamptz; requal bool:=false;
begin
 if actor is null or not coalesce(public.buklod_is_system_admin(),false) then raise exception 'System Admin required' using errcode='42501';end if;
 if p_finding is null or p_finding not in ('dismissed','warning','invalid_evidence','cheating','collusion','systematic_fraud') or length(trim(coalesce(p_note,''))) not between 10 and 500 then raise exception 'Documented finding required';end if;
 select * into c from private.buklod_mentoring_integrity_cases_v1 where id=p_case;
 if not found or c.subject_id=actor then raise exception 'Case unavailable';end if;
 perform pg_advisory_xact_lock(hashtextextended('buklod:mentor-reward:'||c.mentor_id::text,0));
 perform pg_advisory_xact_lock(hashtextextended('buklod:mentor-integrity-subject:'||c.subject_id::text,0));
 select * into c from private.buklod_mentoring_integrity_cases_v1 where id=p_case for update;
 if c.state<>'review' then return jsonb_build_object('state',c.state,'finding',c.finding,'suspension_until',c.suspension_until,'requires_requalification',c.requires_requalification);end if;
 if p_finding in ('cheating','collusion','systematic_fraud') and c.responded_at is null
 and (c.notice_sent_at is null or clock_timestamp()<c.notice_sent_at+interval '24 hours') then
  raise exception 'Allow the participant to respond or wait 24 hours after the private notice was queued' using errcode='55000';
 end if;
 if p_finding in ('cheating','collusion') then
  select count(*) into prior from private.buklod_mentoring_integrity_cases_v1 where subject_id=c.subject_id and state='confirmed' and finding in ('cheating','collusion','systematic_fraud');
  days:=case when prior=0 then 7 when prior=1 then 30 else 90 end;
  until_at:=ts+make_interval(days=>days);requal:=prior>=2;
 end if;
 update private.buklod_mentoring_integrity_cases_v1 set state=case when p_finding='dismissed' then 'dismissed' else 'confirmed' end,
 finding=nullif(p_finding,'dismissed'),decision_note=trim(p_note),decided_by=actor,decided_at=ts,suspension_until=until_at,requires_requalification=requal
 where id=p_case returning * into c;
 perform private.buklod_mentoring_integrity_queue_review_v1(c.session_id);
 perform private.buklod_notify_mentoring_integrity_v1(c.id,c.subject_id,'decided');
 return jsonb_build_object('state',c.state,'finding',c.finding,'suspension_until',c.suspension_until,'requires_requalification',c.requires_requalification,'revoked',coalesce(c.finding='systematic_fraud',false));
end; $function$;

CREATE OR REPLACE FUNCTION public.buklod_admin_resolve_mentoring_integrity_appeal_v1(p_case uuid, p_overturn boolean, p_note text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); c private.buklod_mentoring_integrity_cases_v1;
begin
 if actor is null or not coalesce(public.buklod_is_system_admin(),false) then raise exception 'System Admin required' using errcode='42501';end if;
 if p_overturn is null or length(trim(coalesce(p_note,''))) not between 10 and 500 then raise exception 'Documented appeal decision required';end if;
 select * into c from private.buklod_mentoring_integrity_cases_v1 where id=p_case;
 if not found or c.subject_id=actor then return false;end if;
 perform pg_advisory_xact_lock(hashtextextended('buklod:mentor-reward:'||c.mentor_id::text,0));
 perform pg_advisory_xact_lock(hashtextextended('buklod:mentor-integrity-subject:'||c.subject_id::text,0));
 update private.buklod_mentoring_integrity_cases_v1 set appeal_result=case when p_overturn then 'overturned' else 'upheld' end,
 state=case when p_overturn then 'overturned' else 'confirmed' end,appeal_reviewed_at=clock_timestamp(),appeal_reviewed_by=actor,appeal_review_note=trim(p_note)
 where id=p_case and state='confirmed' and appealed_at is not null and appeal_result is null;
 if not found then return false;end if;
 perform private.buklod_notify_mentoring_integrity_v1(c.id,c.subject_id,'appeal_decided');
 return true;
end; $function$;
commit;
