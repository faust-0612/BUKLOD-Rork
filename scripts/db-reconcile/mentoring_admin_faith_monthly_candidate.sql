-- Candidate only. Read-only query verified against existing production schema.
-- No grants/rewards/locks or changes to existing reporting functions.
begin;
-- Historical reporting excludes official/protected identities, not ordinary accounts
-- merely because they subsequently became inactive. Payout eligibility is separate.
create function private.buklod_mentoring_report_principal_ok_v1(p_user uuid)
returns boolean language sql stable set search_path='' as $reportprincipal$
 select exists(select 1 from public.profiles p where p.id=p_user and p.role::text<>'system_admin')
 and not exists(select 1 from public.user_roles r where r.user_id=p_user and r.role='system_admin' and r.is_active)
 and not exists(select 1 from public.buklod_foundation_protected_principals pp where pp.user_id=p_user and pp.protected)
 and not coalesce(private.buklod_is_platform_official_v1(p_user),true)
 and not exists(select 1 from public.buklod_scope_role_assignments ra join public.buklod_scopes sc on sc.id=ra.scope_id where ra.user_id=p_user and ra.status='ACTIVE' and ra.role_key='SYSTEM_ADMIN' and sc.scope_type='SYSTEM' and sc.status='ACTIVE');
$reportprincipal$;
revoke all on function private.buklod_mentoring_report_principal_ok_v1(uuid) from public,anon,authenticated,service_role;

create or replace function public.buklod_admin_faith_monthly_candidate_v1(p_month date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare month_start timestamptz;month_end timestamptz; report jsonb; timed jsonb;
begin
 if auth.uid() is null or not coalesce(public.buklod_is_system_admin(),false) then
  raise exception 'System Admin required' using errcode='42501';
 end if;
 if p_month is null or extract(day from p_month)<>1 or p_month>date_trunc('month',now() at time zone 'Asia/Manila')::date or p_month<(date_trunc('month',now() at time zone 'Asia/Manila')-interval '12 months')::date then
  raise exception 'Select a valid reporting month within the last 12 months' using errcode='22023';
 end if;
 month_start:=p_month::timestamp at time zone 'Asia/Manila';
 month_end:=(p_month+interval '1 month') at time zone 'Asia/Manila';
 -- Verified event date is first independently verified attendee receipt. A group counts once.
 with timed_first as (
  select s.id,s.mentor_id,s.scope_id,s.ended_at,min(v.verified_at) verified_at
  from private.buklod_mentor_timed_sessions_v1 s join private.buklod_timed_verified_mentee_v1 v on v.session_id=s.id
  join private.buklod_timed_evidence_validation_v1 e on e.session_id=s.id and e.evidence_path=s.evidence_path
  where s.state='ended_pending_evidence' and private.buklod_mentoring_report_principal_ok_v1(v.user_id) group by s.id,s.mentor_id,s.scope_id,s.ended_at
 ), timed_month as (
  select t.* from timed_first t where t.verified_at>=month_start and t.verified_at<month_end
  and private.buklod_mentoring_report_principal_ok_v1(t.mentor_id)
 ), learner_month as (
  select s.scope_id,s.mentor_id,v.session_id,v.user_id,v.verified_at from private.buklod_timed_verified_mentee_v1 v
  join private.buklod_mentor_timed_sessions_v1 s on s.id=v.session_id and s.state='ended_pending_evidence'
  join private.buklod_timed_evidence_validation_v1 e on e.session_id=s.id and e.evidence_path=s.evidence_path
  where v.verified_at>=month_start and v.verified_at<month_end and private.buklod_mentoring_report_principal_ok_v1(s.mentor_id)
  and private.buklod_mentoring_report_principal_ok_v1(v.user_id)
 ), cluster_scores as (
  select sc.id,sc.name,(select count(*) from timed_month t where t.scope_id=sc.id) sessions,
   (select count(*) from learner_month l where l.scope_id=sc.id) completions,
   (select count(distinct l.user_id) from learner_month l where l.scope_id=sc.id) learners
  from public.buklod_scopes sc where sc.scope_type='CLUSTER' and
   (exists(select 1 from timed_month t where t.scope_id=sc.id) or exists(select 1 from learner_month l where l.scope_id=sc.id))
 ), ranked_clusters as (
  select *,dense_rank() over(order by sessions desc,completions desc) rank from cluster_scores
 ), session_receipts as (
  select q.bp,q.qmp,q.credited_at from private.buklod_timed_reward_outbox_v1 q
  join public.buklod_points_ledger b on b.id=q.bp_ledger_id and b.user_id=q.mentor_id and b.direction='credit' and b.points=q.bp
  join private.buklod_community_qmp_events e on e.id=q.qmp_event_id and e.user_id=q.mentor_id and e.total_qmp=q.qmp and e.state in ('QUALIFIED','FINALIZED')
  where q.state='credited' and q.credited_at>=month_start and q.credited_at<month_end
  and private.buklod_mentoring_report_principal_ok_v1(q.mentor_id)
 ), extended_receipts as (
  select r.source_kind,r.bp,r.qmp from private.buklod_mentoring_extended_receipts_v1 r
  join public.buklod_points_ledger b on b.id=r.bp_ledger_id and b.user_id=r.mentor_id and b.direction='credit' and b.points=r.bp
  join private.buklod_community_qmp_events e on e.id=r.qmp_event_id and e.user_id=r.mentor_id and e.total_qmp=r.qmp and e.state in ('QUALIFIED','FINALIZED')
  where r.credited_at>=month_start and r.credited_at<month_end and private.buklod_mentoring_report_principal_ok_v1(r.mentor_id)
 ), latest_sessions as (
  select t.id,sc.name cluster_name,p.full_name mentor_name,t.ended_at,t.verified_at,
    (select count(*) from private.buklod_timed_verified_mentee_v1 v where v.session_id=t.id and private.buklod_mentoring_report_principal_ok_v1(v.user_id)) verified_learners
  from timed_month t join public.buklod_scopes sc on sc.id=t.scope_id join public.profiles p on p.id=t.mentor_id
  order by t.verified_at desc,t.id limit 100
 )
 select jsonb_build_object(
 'verified_sessions',(select count(*) from timed_month),
 'verified_mentee_completions',(select count(*) from learner_month),
 'unique_mentors',(select count(distinct mentor_id) from timed_month),
 'unique_mentees',(select count(distinct user_id) from learner_month),
 'awaiting_verification',(select count(*) from private.buklod_mentor_timed_sessions_v1 s where s.state='ended_pending_evidence' and s.ended_at>=month_start and s.ended_at<month_end and not exists(select 1 from timed_first t where t.id=s.id) and private.buklod_mentoring_report_principal_ok_v1(s.mentor_id)),
 'credited_session_bp',(select coalesce(sum(bp),0) from session_receipts),
 'credited_session_qmp',(select coalesce(sum(qmp),0) from session_receipts),
 'credited_activity_bp',(select coalesce(sum(bp),0) from extended_receipts where source_kind<>'faithful_mentor'),
 'credited_activity_qmp',(select coalesce(sum(qmp),0) from extended_receipts where source_kind<>'faithful_mentor'),
 'faithful_mentor_awards',(select count(*) from extended_receipts where source_kind='faithful_mentor'),
 'credited_faithful_bp',(select coalesce(sum(bp),0) from extended_receipts where source_kind='faithful_mentor'),
 'credited_faithful_qmp',(select coalesce(sum(qmp),0) from extended_receipts where source_kind='faithful_mentor'),
 'clusters',(select coalesce(jsonb_agg(to_jsonb(r) order by r.rank,r.id),'[]'::jsonb) from (select * from ranked_clusters order by rank,id limit 100) r),
 'latest_sessions',(select coalesce(jsonb_agg(to_jsonb(r) order by r.verified_at desc,r.id),'[]'::jsonb) from latest_sessions r)
 ) into timed;
 with source_events as (
 select 'daily_reading'::text kind,user_id,assignment_id::text item,min(reviewed_at) verified_at
 from public.daily_bible_submissions where status='approved' and reviewed_at is not null group by user_id,assignment_id
 union all
 select 'word',user_id,devotional_id::text,min(reviewed_at)
 from public.devotional_reward_submissions where status='approved' and reviewed_at is not null group by user_id,devotional_id
 union all
 select 'abaka',user_id,lesson_id,min(completed_at) from public.buklod_abc_growth_progress
 where completed_at is not null group by user_id,lesson_id
 union all
 select 'buklod_101_105',p.user_id,p.lesson_id::text,min(p.completed_at)
 from public.lesson_progress p join public.learning_lessons l on l.id=p.lesson_id
 join public.learning_tracks t on t.id=l.track_id
 where p.completed_at is not null and t.stage_code::text in ('101','102','103','104','105')
 and exists(select 1 from public.member_lesson_attempts a where a.user_id=p.user_id and a.lesson_id=p.lesson_id
 and a.enrollment_id=p.enrollment_id and a.review_status='approved' and a.is_active_attempt=true)
 group by p.user_id,p.lesson_id
 union all
 select 'buklod_106_107',s.user_id,s.release_id::text,min(s.reviewed_at)
 from public.mentoring_release_submissions s join public.mentoring_lesson_releases r on r.id=s.release_id
 where s.status='approved' and s.reviewed_at is not null and r.stage_code in (106,107) group by s.user_id,s.release_id
 union all
 select 'legacy_mentor_report',mentor_id,id::text,admin_reviewed_at from public.mentor_teaching_sessions
 where status='approved' and admin_reviewed_at is not null
 union all
 select 'dual_verified_session',s.mentor_id,s.id::text,min(v.verified_at)
 from private.buklod_mentor_timed_sessions_v1 s join private.buklod_timed_verified_mentee_v1 v on v.session_id=s.id
 join private.buklod_timed_evidence_validation_v1 e on e.session_id=s.id and e.evidence_path=s.evidence_path
 where s.state='ended_pending_evidence' and private.buklod_mentoring_report_principal_ok_v1(v.user_id) group by s.mentor_id,s.id
 union all
 select 'dual_verified_mentee',v.user_id,v.session_id::text,v.verified_at
 from private.buklod_timed_verified_mentee_v1 v join private.buklod_mentor_timed_sessions_v1 s on s.id=v.session_id and s.state='ended_pending_evidence'
 join private.buklod_timed_evidence_validation_v1 e on e.session_id=s.id and e.evidence_path=s.evidence_path
 where private.buklod_mentoring_report_principal_ok_v1(s.mentor_id)
), eligible as (
 select e.kind,e.user_id,e.item,e.verified_at from source_events e
 join public.profiles p on p.id=e.user_id
 where e.verified_at>=month_start and e.verified_at<month_end
 and p.role::text<>'system_admin'
 and private.buklod_mentoring_report_principal_ok_v1(e.user_id)
 and not exists(select 1 from public.user_roles ur where ur.user_id=e.user_id and ur.role='system_admin' and ur.is_active)
 and not exists(select 1 from public.buklod_foundation_protected_principals pp where pp.user_id=e.user_id and pp.protected)
 and not exists(select 1 from public.buklod_scope_role_assignments ra join public.buklod_scopes sc on sc.id=ra.scope_id where ra.user_id=e.user_id and ra.status='ACTIVE' and ra.role_key='SYSTEM_ADMIN' and sc.scope_type='SYSTEM' and sc.status='ACTIVE')
), kinds(kind) as (values ('daily_reading'),('word'),('abaka'),('buklod_101_105'),('buklod_106_107'),('legacy_mentor_report'),('dual_verified_session'),('dual_verified_mentee')),
 totals as (select k.kind,count(e.item) as events,count(distinct e.user_id) as members from kinds k left join eligible e on e.kind=k.kind group by k.kind),
 scores as (select kind,user_id,count(*) as verified_count from eligible group by kind,user_id),
 ranked as (select *,dense_rank() over(partition by kind order by verified_count desc) as rank from scores),
 top_rows as (select r.kind,r.user_id,p.full_name,r.verified_count,r.rank,
 row_number() over(partition by r.kind order by r.rank,r.user_id) as rownum
 from ranked r join public.profiles p on p.id=r.user_id)
 select jsonb_build_object('month',p_month,'time_zone','Asia/Manila',
 'unique_members',(select count(distinct user_id) from eligible where kind not in ('legacy_mentor_report','dual_verified_session')),
 'categories',(select jsonb_agg(to_jsonb(t) order by t.kind) from totals t),
 'top',(select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'name',coalesce(nullif(full_name,''),'Unnamed member'),'count',verified_count,'rank',rank) order by kind,rank,rownum),'[]'::jsonb) from top_rows where rownum<=10),
 'timed_mentoring',timed,
 'unavailable',jsonb_build_array('Notebook','SALIKSIK','finalized payout settlement and reversal reconciliation'),
 'recognition_only',true) into report;
 return report;
end; $$;
revoke all on function public.buklod_admin_faith_monthly_candidate_v1(date) from public,anon,authenticated;
grant execute on function public.buklod_admin_faith_monthly_candidate_v1(date) to authenticated;
commit;
