-- Candidate only. Read-only query verified against existing production schema.
-- No grants/rewards/locks or changes to existing reporting functions.
begin;
create or replace function public.buklod_admin_faith_monthly_candidate_v1(p_month date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare month_start timestamptz;month_end timestamptz; report jsonb;
begin
 if auth.uid() is null or not coalesce(public.buklod_is_system_admin(),false) then
  raise exception 'System Admin required' using errcode='42501';
 end if;
 if p_month is null or extract(day from p_month)<>1 or p_month>date_trunc('month',now() at time zone 'Asia/Manila')::date or p_month<(date_trunc('month',now() at time zone 'Asia/Manila')-interval '12 months')::date then
  raise exception 'Select a valid reporting month within the last 12 months' using errcode='22023';
 end if;
 month_start:=p_month::timestamp at time zone 'Asia/Manila';
 month_end:=(p_month+interval '1 month') at time zone 'Asia/Manila';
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
), eligible as (
 select e.kind,e.user_id,e.item,e.verified_at from source_events e
 join public.profiles p on p.id=e.user_id
 where e.verified_at>=month_start and e.verified_at<month_end
 and p.role::text<>'system_admin'
 and not exists(select 1 from public.user_roles ur where ur.user_id=e.user_id and ur.role='system_admin' and ur.is_active)
 and not exists(select 1 from public.buklod_foundation_protected_principals pp where pp.user_id=e.user_id and pp.protected)
 and not exists(select 1 from public.buklod_scope_role_assignments ra join public.buklod_scopes sc on sc.id=ra.scope_id where ra.user_id=e.user_id and ra.status='ACTIVE' and ra.role_key='SYSTEM_ADMIN' and sc.scope_type='SYSTEM' and sc.status='ACTIVE')
), kinds(kind) as (values ('daily_reading'),('word'),('abaka'),('buklod_101_105'),('buklod_106_107'),('legacy_mentor_report')),
 totals as (select k.kind,count(e.item) as events,count(distinct e.user_id) as members from kinds k left join eligible e on e.kind=k.kind group by k.kind),
 scores as (select kind,user_id,count(*) as verified_count from eligible group by kind,user_id),
 ranked as (select *,dense_rank() over(partition by kind order by verified_count desc) as rank from scores),
 top_rows as (select r.kind,r.user_id,p.full_name,r.verified_count,r.rank,
 row_number() over(partition by r.kind order by r.rank,r.user_id) as rownum
 from ranked r join public.profiles p on p.id=r.user_id)
 select jsonb_build_object('month',p_month,'time_zone','Asia/Manila',
 'unique_members',(select count(distinct user_id) from eligible where kind<>'legacy_mentor_report'),
 'categories',(select jsonb_agg(to_jsonb(t) order by t.kind) from totals t),
 'top',(select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'name',coalesce(nullif(full_name,''),'Unnamed member'),'count',verified_count,'rank',rank) order by kind,rank,rownum),'[]'::jsonb) from top_rows where rownum<=10),
 'unavailable',jsonb_build_array('Notebook','SALIKSIK','dual_verified_mentoring','cluster_rankings','reward_settlement'),
 'recognition_only',true) into report;
 return report;
end; $$;
revoke all on function public.buklod_admin_faith_monthly_candidate_v1(date) from public,anon,authenticated;
grant execute on function public.buklod_admin_faith_monthly_candidate_v1(date) to authenticated;
commit;
