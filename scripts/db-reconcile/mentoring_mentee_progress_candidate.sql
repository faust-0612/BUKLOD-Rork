-- Read-only Cluster Admin follow-up candidate. Install after the accountability candidate.
-- Advisory calendar-age reminders only; never drive penalties, rewards or lesson access.
begin;
create function private.buklod_cluster_mentee_progress_for_actor_v1(p_scope_id uuid,actor uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $progress$
declare ts timestamptz:=now(); result jsonb;
begin
 if actor is null or p_scope_id is null
 or not exists(select 1 from public.buklod_scopes sc where sc.id=p_scope_id and sc.scope_type='CLUSTER' and sc.status='ACTIVE')
 or not coalesce(public.buklod_user_is_active_scope_member(p_scope_id,actor),false)
 or not exists(select 1 from public.buklod_scope_role_assignments ra where ra.scope_id=p_scope_id and ra.user_id=actor and ra.status='ACTIVE' and ra.role_key in ('ADMIN','CLUSTER_ADMIN'))
 then raise exception 'Active exact-Cluster Admin required' using errcode='42501'; end if;
 if not exists(select 1 from public.profiles p where p.id=actor and p.is_active and p.user_deactivated_at is null)
 or not exists(select 1 from public.buklod_user_preferences pref where pref.user_id=actor and pref.show_faith_content is true)
 or not coalesce(public.has_capability(actor,'mentor'),false) or coalesce(private.buklod_is_platform_official_v1(actor),false)
 or exists(select 1 from public.profiles p where p.id=actor and p.role::text='system_admin')
 or exists(select 1 from public.user_roles ur where ur.user_id=actor and ur.role='system_admin' and ur.is_active)
 or exists(select 1 from public.buklod_foundation_protected_principals pp where pp.user_id=actor and pp.protected)
 then return jsonb_build_object('status','not_mentor','actor_id',actor,'scope_id',p_scope_id); end if;
 with roster as (
  select p.id,coalesce(nullif(p.full_name,''),'Member') name,max(ma.assigned_at) assigned_at
  from public.mentor_assignments ma join public.profiles p on p.id=ma.disciple_id
  where ma.mentor_id=actor and ma.is_active and p.id<>actor and p.is_active=true and p.user_deactivated_at is null
  and public.buklod_user_is_active_scope_member(p_scope_id,p.id)
  group by p.id,p.full_name
 ), catalog as (
  select l.id,'canonical'::text kind,l.track_id,l.lesson_number,t.stage_code::integer stage,l.title,
   exists(select 1 from public.member_lesson_attempts a where a.user_id=actor and a.lesson_id=l.id and a.review_status='approved' and a.is_active_attempt=true and a.reset_at is null) qualified
  from public.learning_lessons l join public.learning_tracks t on t.id=l.track_id
  where t.status='published' and l.content_ready=true and t.stage_code::text in ('101','102','103','104','105') and l.is_required
  union all
  select r.id,'release',null::uuid,null::integer,r.stage_code,r.title_fil,
   exists(select 1 from public.mentoring_release_submissions a where a.user_id=actor and a.release_id=r.id and a.status='approved')
  from public.mentoring_lesson_releases r where r.status='published' and r.stage_code in (106,107) and r.release_date<=(ts at time zone 'Asia/Manila')::date
 ), items as (
  select m.id learner,c.* from roster m cross join catalog c
  where c.kind='canonical' or exists(select 1 from public.mentoring_release_recipients rr where rr.user_id=m.id and rr.release_id=c.id)
 ), completions as (
  select i.learner,i.kind,i.id,min(p.completed_at) as progress_at
  from items i join public.lesson_progress p on p.user_id=i.learner and p.lesson_id=i.id
  where i.kind='canonical' and p.completed_at is not null and p.completed_at<=ts
  and exists(select 1 from public.member_lesson_attempts a where a.user_id=p.user_id and a.lesson_id=p.lesson_id and a.enrollment_id=p.enrollment_id and a.review_status='approved' and a.is_active_attempt=true and a.reset_at is null)
  group by i.learner,i.kind,i.id
  union all
  select i.learner,i.kind,i.id,min(s.reviewed_at)
  from items i join public.mentoring_release_submissions s on s.user_id=i.learner and s.release_id=i.id
  where i.kind='release' and s.status='approved' and s.reviewed_at is not null and s.reviewed_at<=ts group by i.learner,i.kind,i.id
 ), next_lesson as (
  select distinct on(i.learner) i.learner,i.title,i.stage
  from items i where i.qualified
  and not exists(select 1 from completions c where c.learner=i.learner and c.kind=i.kind and c.id=i.id)
  and coalesce((public.buklod_formation_evaluate_stage_access(i.learner,i.stage)->>'access_allowed')::boolean,false)
  and (i.kind='release' or not exists(select 1 from public.learning_lessons pre where pre.track_id=i.track_id and pre.is_required and pre.lesson_number<i.lesson_number
   and not exists(select 1 from public.member_lesson_attempts a where a.user_id=i.learner and a.lesson_id=pre.id and a.review_status='approved' and a.is_active_attempt=true and a.reset_at is null)))
  order by i.learner,i.stage,i.lesson_number nulls last,i.id
 ), facts as (
  select m.*,
   (select count(*) from items i where i.learner=m.id) total,
   (select count(*) from completions c where c.learner=m.id) completed,
   (select max(c.progress_at) from completions c where c.learner=m.id) last_progress,
   (select count(*) from completions c where c.learner=m.id and c.progress_at>=date_trunc('month',ts at time zone 'Asia/Manila') at time zone 'Asia/Manila') month_completed,
   (select max(v.verified_at) from private.buklod_timed_verified_mentee_v1 v join private.buklod_mentor_timed_sessions_v1 s on s.id=v.session_id where v.user_id=m.id and s.scope_id=p_scope_id and s.mentor_id=actor and v.verified_at<=ts) last_verified,
   n.title next_lesson,n.stage next_stage,private.buklod_timed_next_start_v1(m.id) next_start,
   private.buklod_has_mentoring_exemption_v1(m.id,p_scope_id) exempt,
   exists(select 1 from private.buklod_mentor_accountability_pause_v1 p where p.mentor_id=actor and p.revoked_at is null and p.starts_at<=ts and p.ends_at>ts) paused,
   exists(select 1 from private.buklod_mentoring_commitment_v1 c where c.user_id=actor and c.scope_id=p_scope_id and c.agreement_version='20261202.v1') mentor_committed,
   exists(select 1 from private.buklod_mentoring_commitment_v1 c where c.user_id=m.id and c.scope_id=p_scope_id and c.agreement_version='20261202.v1') learner_committed,
   exists(select 1 from private.buklod_mentor_timed_sessions_v1 s join private.buklod_mentor_timed_attendees_v1 a on a.session_id=s.id and a.user_id=m.id
    where s.mentor_id=actor and s.scope_id=p_scope_id and s.state='active') in_session,
   exists(select 1 from private.buklod_mentor_timed_sessions_v1 s join private.buklod_mentor_timed_attendees_v1 a on a.session_id=s.id and a.user_id=m.id
    join private.buklod_timed_evidence_validation_v1 e on e.session_id=s.id and e.evidence_path=s.evidence_path
    where s.mentor_id=actor and s.scope_id=p_scope_id and s.state='ended_pending_evidence' and s.ended_at<=ts and s.ended_at+interval '48 hours'>=ts and a.attendance_confirmed_at is not null
    and not exists(select 1 from private.buklod_timed_verified_mentee_v1 v where v.session_id=s.id and v.user_id=m.id)) valid_pending,
   exists(select 1 from private.buklod_mentor_timed_sessions_v1 s join private.buklod_mentor_timed_attendees_v1 a on a.session_id=s.id and a.user_id=m.id
    where s.mentor_id=actor and s.scope_id=p_scope_id and s.state='ended_pending_evidence' and s.ended_at+interval '48 hours'>=ts
    and not exists(select 1 from private.buklod_timed_verified_mentee_v1 v where v.session_id=s.id and v.user_id=m.id)) pending
  from roster m left join next_lesson n on n.learner=m.id
 ), aged as (
  select f.*,case when greatest(assigned_at,last_progress,last_verified) is not null and greatest(assigned_at,last_progress,last_verified)<=ts then floor(extract(epoch from ts-greatest(assigned_at,last_progress,last_verified))/86400)::integer end days
  from facts f
 ), classified as (
  select a.*,case when exempt then 'exempt' when paused then 'paused' when total>0 and completed=total then 'complete'
   when valid_pending then 'pending_verification' when in_session then 'in_session'
   when not mentor_committed or not learner_committed then 'commitment_needed'
   when next_lesson is null then 'no_eligible_lesson' when next_start>ts then 'interval_wait'
   when days is null then 'unknown' when days>=30 then 'review' when days>=21 then 'urgent'
   when days>=14 then 'priority' when days>=7 then 'follow_up' else 'on_track' end status
  from aged a
 )
 select jsonb_build_object('status','ok','scope_id',p_scope_id,'actor_id',actor,'as_of',ts,
 'learners',coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'total',total,'completed',completed,'last_progress',last_progress,
 'last_verified',last_verified,'month_completed',month_completed,'next_lesson',next_lesson,'next_stage',next_stage,'next_start',next_start,
 'days',days,'status',status,'pending',pending) order by case status when 'review' then 0 when 'urgent' then 1 when 'priority' then 2 when 'follow_up' then 3 when 'pending_verification' then 4 else 5 end,days desc nulls last,name,id),'[]'::jsonb)) into result
 from classified;
 return result;
end; $progress$;
revoke all on function private.buklod_cluster_mentee_progress_for_actor_v1(uuid,uuid) from public,anon,authenticated,service_role;
create function public.buklod_my_cluster_mentee_progress_v1(p_scope_id uuid)
returns jsonb language sql stable security definer set search_path='' as $actor$
 select private.buklod_cluster_mentee_progress_for_actor_v1(p_scope_id,auth.uid());
$actor$;
revoke all on function public.buklod_my_cluster_mentee_progress_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_my_cluster_mentee_progress_v1(uuid) to authenticated;
commit;
