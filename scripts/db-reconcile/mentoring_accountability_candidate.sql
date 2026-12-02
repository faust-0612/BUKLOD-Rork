-- DEV candidate, install after commitment/timed/verification/exemption/reward/share candidates.
-- No existing balances reset or historical deductions. No automatic scheduler enabled.
-- Sample coverage is conservative: missed/stale observations never count against a mentor.
begin;
create table private.buklod_mentor_accountability_cutover_v1(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 activated_at timestamptz,
 check(not enabled or activated_at is not null)
);
insert into private.buklod_mentor_accountability_cutover_v1(singleton,enabled) values(true,false);
create table private.buklod_mentor_accountability_v1(
 mentor_id uuid primary key references auth.users(id),
 last_verified_end timestamptz,
 observed_at timestamptz not null,
 eligible_seconds bigint not null default 0 check(eligible_seconds>=0),
 eligible_now boolean not null,
 reason text not null,
 status text not null check(status in ('active','reminder','overdue','restricted','suspended','paused')),
 hold_share boolean not null,
 restrict_assignments boolean not null,
 hold_achievement boolean not null,
 hold_regular_reward boolean not null
);
create table private.buklod_mentor_accountability_pause_v1(
 id uuid primary key default gen_random_uuid(),
 mentor_id uuid not null references auth.users(id),
 starts_at timestamptz not null,
 ends_at timestamptz not null,
 reason_code text not null check(reason_code in ('APPROVED_LEAVE','APPROVED_EMERGENCY','SYSTEM_OUTAGE')),
 reason text not null check(length(reason) between 10 and 500),
 approved_by uuid not null references auth.users(id),
 created_at timestamptz not null default clock_timestamp(),
 revoked_at timestamptz,
 check(ends_at>starts_at and approved_by<>mentor_id)
);
alter table private.buklod_mentor_accountability_cutover_v1 enable row level security;
alter table private.buklod_mentor_accountability_v1 enable row level security;
alter table private.buklod_mentor_accountability_pause_v1 enable row level security;
revoke all on private.buklod_mentor_accountability_cutover_v1,private.buklod_mentor_accountability_v1,private.buklod_mentor_accountability_pause_v1 from public,anon,authenticated,service_role;

-- A mentor is eligible to make progress only if an actual assigned learner can take
-- an actual official lesson that the mentor has passed. No fixed lesson count or level deadline.
create function private.buklod_mentor_has_teaching_opportunity_v1(p_mentor uuid)
returns boolean language sql stable set search_path='' as $opportunity$
 with eligible_learner as (
 select distinct ma.disciple_id learner
 from public.mentor_assignments ma
 join public.profiles mp on mp.id=ma.mentor_id and mp.is_active=true and mp.user_deactivated_at is null
 join public.profiles lp on lp.id=ma.disciple_id and lp.is_active=true and lp.user_deactivated_at is null
 join public.buklod_scope_memberships mm on mm.user_id=ma.mentor_id and mm.membership_status='ACTIVE'
 join public.buklod_scope_memberships lm on lm.user_id=ma.disciple_id and lm.scope_id=mm.scope_id and lm.membership_status='ACTIVE'
 join public.buklod_scopes sc on sc.id=mm.scope_id and sc.scope_type='CLUSTER' and sc.status='ACTIVE'
 where ma.mentor_id=p_mentor and ma.is_active and ma.disciple_id<>p_mentor
 and not private.buklod_has_mentoring_exemption_v1(ma.disciple_id,sc.id)
 and mp.role::text<>'system_admin' and not private.buklod_is_platform_official_v1(p_mentor)
 and not exists(select 1 from public.user_roles ur where ur.user_id=p_mentor and ur.role='system_admin' and ur.is_active)
 and not exists(select 1 from public.buklod_foundation_protected_principals pp where pp.user_id=p_mentor and pp.protected)
 and coalesce(public.has_capability(p_mentor,'mentor'),false)
 and exists(select 1 from public.buklod_scope_role_assignments ra where ra.scope_id=sc.id and ra.user_id=p_mentor and ra.status='ACTIVE' and ra.role_key in ('ADMIN','CLUSTER_ADMIN'))
 and exists(select 1 from private.buklod_mentoring_commitment_v1 c where c.user_id=p_mentor and c.scope_id=sc.id and c.agreement_version='20261202.v1')
 and exists(select 1 from private.buklod_mentoring_commitment_v1 c where c.user_id=ma.disciple_id and c.scope_id=sc.id and c.agreement_version='20261202.v1')
 ), qualified_canonical as (
 select l.id,l.track_id,l.lesson_number,t.stage_code::integer stage
 from public.learning_lessons l join public.learning_tracks t on t.id=l.track_id
 where t.status='published' and l.content_ready=true and t.stage_code::text in ('101','102','103','104','105')
 and exists(select 1 from public.member_lesson_attempts a where a.user_id=p_mentor and a.lesson_id=l.id and a.review_status='approved' and a.is_active_attempt=true and a.reset_at is null)
 ), qualified_release as (
 select r.id,r.stage_code stage from public.mentoring_lesson_releases r
 where r.status='published' and r.stage_code in (106,107) and r.release_date<=(now() at time zone 'Asia/Manila')::date
 and exists(select 1 from public.mentoring_release_submissions a where a.user_id=p_mentor and a.release_id=r.id and a.status='approved')
 )
 select exists(select 1 from eligible_learner e cross join qualified_canonical l
 where not exists(select 1 from public.member_lesson_attempts a where a.user_id=e.learner and a.lesson_id=l.id and a.review_status='approved' and a.is_active_attempt=true and a.reset_at is null)
 and coalesce((public.buklod_formation_evaluate_stage_access(e.learner,l.stage)->>'access_allowed')::boolean,false)
 and not exists(select 1 from public.learning_lessons pre where pre.track_id=l.track_id and pre.is_required and pre.lesson_number<l.lesson_number
 and not exists(select 1 from public.member_lesson_attempts a where a.user_id=e.learner and a.lesson_id=pre.id and a.review_status='approved' and a.is_active_attempt=true and a.reset_at is null)))
 or exists(select 1 from eligible_learner e cross join qualified_release r
 join public.mentoring_release_recipients rr on rr.release_id=r.id and rr.user_id=e.learner
 where coalesce((public.buklod_formation_evaluate_stage_access(e.learner,r.stage)->>'access_allowed')::boolean,false)
 and not exists(select 1 from public.mentoring_release_submissions a where a.user_id=e.learner and a.release_id=r.id and a.status='approved'));
$opportunity$;
revoke all on function private.buklod_mentor_has_teaching_opportunity_v1(uuid) from public,anon,authenticated;
-- Only System Admin may add a documented leave/emergency/outage pause; never self-approval.
create function public.buklod_admin_mentor_accountability_pause_v1(p_mentor uuid,p_starts timestamptz,p_ends timestamptz,p_code text,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $pause$
declare result uuid;
begin
 if auth.uid() is null or not coalesce(public.buklod_is_system_admin(),false) or auth.uid()=p_mentor then raise exception 'Independent System Admin approval required' using errcode='42501'; end if;
 if p_mentor is null or p_starts is null or p_ends is null or p_ends<=p_starts or p_code is null or p_code not in ('APPROVED_LEAVE','APPROVED_EMERGENCY','SYSTEM_OUTAGE') or length(trim(coalesce(p_reason,''))) not between 10 and 500 then raise exception 'Valid documented pause required'; end if;
 insert into private.buklod_mentor_accountability_pause_v1(mentor_id,starts_at,ends_at,reason_code,reason,approved_by)
 values(p_mentor,p_starts,p_ends,p_code,trim(p_reason),auth.uid()) returning id into result;
 return result;
end; $pause$;
revoke all on function public.buklod_admin_mentor_accountability_pause_v1(uuid,timestamptz,timestamptz,text,text) from public,anon,authenticated;
grant execute on function public.buklod_admin_mentor_accountability_pause_v1(uuid,timestamptz,timestamptz,text,text) to authenticated;
-- Trusted hourly observation. Both bounding observations must show an opportunity.
-- A gap over 2 hours, a pause, or unknown coverage does not accumulate inactivity.
-- This conservative design must be validated with scheduler/availability history before activation.
create function public.buklod_reconcile_mentor_accountability_v1(p_mentor uuid)
returns jsonb language plpgsql security definer set search_path='' as $reconcile$
declare cfg private.buklod_mentor_accountability_cutover_v1; prior private.buklod_mentor_accountability_v1;
 ts timestamptz; verified_end timestamptz; anchor timestamptz; first_pending_end timestamptz; seconds bigint:=0;
 has_opportunity boolean; reason text:='TEACHING_OPPORTUNITY'; phase text; gap_seconds bigint; recovered boolean:=false;
begin
 if p_mentor is null then return jsonb_build_object('status','unavailable'); end if;
 select * into cfg from private.buklod_mentor_accountability_cutover_v1 where singleton=true;
 if not found or not cfg.enabled then return jsonb_build_object('status','disabled'); end if;
 perform pg_advisory_xact_lock(hashtextextended('buklod:mentor-accountability:'||p_mentor::text,0));
 ts:=clock_timestamp();
 select * into prior from private.buklod_mentor_accountability_v1 where mentor_id=p_mentor for update;
 select max(s.ended_at) into verified_end from private.buklod_mentor_timed_sessions_v1 s
 where s.mentor_id=p_mentor and s.state='ended_pending_evidence' and s.started_at>=cfg.activated_at
 and exists(select 1 from private.buklod_timed_verified_mentee_v1 v where v.session_id=s.id)
 and exists(select 1 from private.buklod_timed_evidence_validation_v1 e where e.session_id=s.id and e.evidence_path=s.evidence_path);
 anchor:=greatest(cfg.activated_at,coalesce(verified_end,cfg.activated_at));
 if prior.mentor_id is not null and verified_end is not null and (prior.last_verified_end is null or verified_end>prior.last_verified_end) then recovered:=true; end if;
 if prior.mentor_id is not null and not recovered then seconds:=prior.eligible_seconds; end if;
 has_opportunity:=coalesce(private.buklod_mentor_has_teaching_opportunity_v1(p_mentor),false);
 if not has_opportunity then reason:='NO_ELIGIBLE_LEARNER_OR_LESSON'; end if;
 if exists(select 1 from private.buklod_mentor_accountability_pause_v1 p where p.mentor_id=p_mentor and p.revoked_at is null and p.starts_at<=ts and p.ends_at>ts) then
  has_opportunity:=false;reason:='APPROVED_PAUSE';
 end if;
 -- Only the first evidence-validated pending session since the last verified session
 -- can pause the clock, and at most to that session's own 48-hour deadline.
 select min(s.ended_at) into first_pending_end from private.buklod_mentor_timed_sessions_v1 s
 where s.mentor_id=p_mentor and s.state='ended_pending_evidence' and s.ended_at>anchor
 and exists(select 1 from private.buklod_timed_evidence_validation_v1 e where e.session_id=s.id and e.evidence_path=s.evidence_path)
 and exists(select 1 from private.buklod_mentor_timed_attendees_v1 a where a.session_id=s.id and a.attendance_confirmed_at is not null)
 and not exists(select 1 from private.buklod_timed_verified_mentee_v1 v where v.session_id=s.id);
 if first_pending_end is not null and ts<=first_pending_end+interval '48 hours' then has_opportunity:=false;reason:='PENDING_VALID_VERIFICATION'; end if;
 if prior.mentor_id is not null and not recovered and prior.eligible_now and has_opportunity then
  gap_seconds:=floor(extract(epoch from ts-greatest(prior.observed_at,anchor)))::bigint;
  if gap_seconds between 0 and 7200 and not exists(select 1 from private.buklod_mentor_accountability_pause_v1 p where p.mentor_id=p_mentor and p.revoked_at is null and p.starts_at<ts and p.ends_at>prior.observed_at) then seconds:=seconds+gap_seconds; end if;
 end if;
 phase:=case when not has_opportunity then 'paused' when seconds>=2592000 then 'suspended' when seconds>=1814400 then 'restricted' when seconds>=1209600 then 'overdue' when seconds>=604800 then 'reminder' else 'active' end;
 insert into private.buklod_mentor_accountability_v1(mentor_id,last_verified_end,observed_at,eligible_seconds,eligible_now,reason,status,hold_share,restrict_assignments,hold_achievement,hold_regular_reward)
 values(p_mentor,verified_end,ts,seconds,has_opportunity,reason,phase,has_opportunity and seconds>=1209600,has_opportunity and seconds>=1814400,has_opportunity and seconds>=1814400,has_opportunity and seconds>=2592000)
 on conflict(mentor_id) do update set last_verified_end=excluded.last_verified_end,observed_at=excluded.observed_at,eligible_seconds=excluded.eligible_seconds,eligible_now=excluded.eligible_now,reason=excluded.reason,status=excluded.status,hold_share=excluded.hold_share,restrict_assignments=excluded.restrict_assignments,hold_achievement=excluded.hold_achievement,hold_regular_reward=excluded.hold_regular_reward;
 return jsonb_build_object('status',phase,'reason',reason,'eligible_seconds',seconds,'hold_share',has_opportunity and seconds>=1209600,'restrict_assignments',has_opportunity and seconds>=1814400,'hold_achievement',has_opportunity and seconds>=1814400,'hold_regular_reward',has_opportunity and seconds>=2592000,'teaching_open',true,'recovered',recovered,'observed_at',ts);
end; $reconcile$;
revoke all on function public.buklod_reconcile_mentor_accountability_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_reconcile_mentor_accountability_v1(uuid) to service_role;
-- A newly verified recovery session resets the mentor clock without blocking teaching.
create function private.buklod_mentor_accountability_recovery_v1()
returns trigger language plpgsql security definer set search_path='' as $recovery$
declare mentor uuid;
begin
 select s.mentor_id into mentor from private.buklod_mentor_timed_sessions_v1 s where s.id=new.session_id;
 perform public.buklod_reconcile_mentor_accountability_v1(mentor);
 return new;
end; $recovery$;
revoke all on function private.buklod_mentor_accountability_recovery_v1() from public,anon,authenticated;
create trigger buklod_mentor_accountability_recovery_v1 after insert on private.buklod_timed_verified_mentee_v1 for each row execute function private.buklod_mentor_accountability_recovery_v1();
-- Restrict only new assignments, never end/cancel/start/recovery or existing learner relationships.
-- Stale observation is not grounds for a penalty. Existing assignment authorization stays intact.
create function private.buklod_guard_new_mentor_assignment_accountability_v1()
returns trigger language plpgsql security definer set search_path='' as $assignment$
begin
 if not exists(select 1 from private.buklod_mentor_accountability_cutover_v1 c where c.singleton and c.enabled) or not new.is_active then return new; end if;
 if tg_op='UPDATE' then
  if old.is_active and old.mentor_id=new.mentor_id and old.disciple_id=new.disciple_id then return new; end if;
 end if;
 if exists(select 1 from private.buklod_mentor_accountability_v1 a where a.mentor_id=new.mentor_id and a.restrict_assignments and a.observed_at>=now()-interval '2 hours') then
  raise exception 'New mentee assignment temporarily restricted; verified recovery mentoring remains available';
 end if;
 return new;
end; $assignment$;
revoke all on function private.buklod_guard_new_mentor_assignment_accountability_v1() from public,anon,authenticated;
create trigger buklod_guard_new_mentor_assignment_accountability_v1 before insert or update on public.mentor_assignments for each row execute function private.buklod_guard_new_mentor_assignment_accountability_v1();
create function public.buklod_my_mentor_accountability_v1()
returns jsonb language plpgsql stable security definer set search_path='' as $myaccountability$
declare a private.buklod_mentor_accountability_v1;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if not exists(select 1 from private.buklod_mentor_accountability_cutover_v1 c where c.singleton and c.enabled) then return jsonb_build_object('status','disabled'); end if;
 select * into a from private.buklod_mentor_accountability_v1 where mentor_id=auth.uid();
 if not found or a.observed_at<now()-interval '2 hours' then return jsonb_build_object('status','unknown','teaching_open',true); end if;
 return jsonb_build_object('status',a.status,'reason',a.reason,'eligible_seconds',a.eligible_seconds,'last_verified_end',a.last_verified_end,'hold_share',a.hold_share,'restrict_assignments',a.restrict_assignments,'hold_achievement',a.hold_achievement,'hold_regular_reward',a.hold_regular_reward,'teaching_open',true,'observed_at',a.observed_at);
end; $myaccountability$;
revoke all on function public.buklod_my_mentor_accountability_v1() from public,anon,authenticated;
grant execute on function public.buklod_my_mentor_accountability_v1() to authenticated;
-- No automatic job installed. Before enablement, add bounded hourly service scheduler,
-- verify no opportunity / pending / leave coverage, mentor transfers, delayed approvals,
-- finance receipt event-time binding and reversal. Mentee and exempted learner clocks remain separate.

-- Bounded service batch, prioritizing mentors with missing/stale observations.
-- No schedule is installed here. Scheduler must invoke repeatedly to cover all active mentors.
create function public.buklod_reconcile_mentor_accountability_batch_v1(p_limit integer default 100)
returns jsonb language plpgsql security definer set search_path='' as $batch$
declare r record; n int:=0; errors int:=0; result jsonb;
begin
 if not exists(select 1 from private.buklod_mentor_accountability_cutover_v1 c where c.singleton and c.enabled) then return jsonb_build_object('status','disabled'); end if;
 if not pg_try_advisory_xact_lock(hashtextextended('buklod:mentor-accountability-batch:v1',0)) then return jsonb_build_object('status','busy'); end if;
 for r in
 select ids.mentor_id from (select distinct ma.mentor_id from public.mentor_assignments ma where ma.is_active
 union select a.mentor_id from private.buklod_mentor_accountability_v1 a where a.eligible_now) ids
 left join private.buklod_mentor_accountability_v1 a on a.mentor_id=ids.mentor_id
 where a.observed_at is null or a.observed_at<now()-interval '45 minutes'
 order by a.observed_at nulls first,ids.mentor_id limit greatest(1,least(coalesce(p_limit,100),100))
 loop
  begin
   result:=public.buklod_reconcile_mentor_accountability_v1(r.mentor_id);n:=n+1;
  exception when others then errors:=errors+1;
  end;
 end loop;
 return jsonb_build_object('status','processed','observations',n,'errors',errors);
end; $batch$;
revoke all on function public.buklod_reconcile_mentor_accountability_batch_v1(integer) from public,anon,authenticated;
grant execute on function public.buklod_reconcile_mentor_accountability_batch_v1(integer) to service_role;

commit;
