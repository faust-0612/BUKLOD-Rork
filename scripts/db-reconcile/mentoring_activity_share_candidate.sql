-- DEV candidate. Install only after timed-session, commitment, verification, reward and accountability candidates.
-- Capture at the verified source transition, not when a delayed credit is claimed.
-- This file does not credit a ledger, alter mentee points, or activate any production switch.
begin;
create table private.buklod_mentoring_share_cutover_v1(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 activated_at timestamptz,
 check(not enabled or activated_at is not null)
);
insert into private.buklod_mentoring_share_cutover_v1(singleton,enabled) values(true,false);
alter table private.buklod_mentoring_share_cutover_v1 enable row level security;
revoke all on private.buklod_mentoring_share_cutover_v1 from public,anon,authenticated,service_role;

-- One immutable attribution per canonical completion, independent of future transfers.
create table private.buklod_mentoring_activity_attribution_v1(
 activity text not null check(activity in ('daily_bible','devotional','abc_growth_lesson')),
 mentee_id uuid not null references auth.users(id),
 canonical_item text not null,
 source_id uuid,
 source_ledger_id uuid references public.buklod_points_ledger(id),
 mentor_id uuid references auth.users(id),
 scope_id uuid references public.buklod_scopes(id),
 observed_at timestamptz not null,
 accountability_observed_at timestamptz,
 accountability_status text,
 bp integer not null,
 qmp integer not null check(qmp=2),
 attribution_state text not null check(attribution_state in ('attributed','no_eligible_mentor','ambiguous','accountability_review','inactive_period')),
 primary key(activity,mentee_id,canonical_item),
 check((activity in ('daily_bible','devotional') and bp=2 and source_id is not null) or (activity='abc_growth_lesson' and bp=5 and source_ledger_id is not null)),
 check((mentor_id is null and scope_id is null) or (mentor_id is not null and scope_id is not null and mentor_id<>mentee_id))
);
alter table private.buklod_mentoring_activity_attribution_v1 enable row level security;
revoke all on private.buklod_mentoring_activity_attribution_v1 from public,anon,authenticated,service_role;
create index buklod_mentoring_activity_attribution_mentor_v1 on private.buklod_mentoring_activity_attribution_v1(mentor_id,observed_at);
-- Use verified transition time, not timestamps or mentor IDs supplied by the learner.
-- A canonical activity row cannot be reused by a second mentor after transfer or retry.
create function private.buklod_capture_mentoring_share_v1()
returns trigger language plpgsql security definer set search_path='' as $share$
declare cfg private.buklod_mentoring_share_cutover_v1; learner uuid; activity_key text; item text; src uuid; ledger uuid;
 bp_rate int; event_time timestamptz; matches int; mentor uuid; scope uuid; outcome text; acc private.buklod_mentor_accountability_v1;
begin
 select * into cfg from private.buklod_mentoring_share_cutover_v1 where singleton=true;
 if not found or not cfg.enabled then return new; end if;
 event_time:=clock_timestamp();
 if event_time<cfg.activated_at then return new; end if;
 if tg_table_name='daily_bible_submissions' then
  if new.status is distinct from 'approved' or new.reviewed_at is null or new.reviewed_at<cfg.activated_at then return new; end if;
  if tg_op='UPDATE' then if old.status='approved' then return new; end if; end if;
  learner:=new.user_id;activity_key:='daily_bible';item:=new.assignment_id::text;src:=new.id;bp_rate:=2;
 elsif tg_table_name='devotional_reward_submissions' then
  if new.status is distinct from 'approved' or new.reviewed_at is null or new.reviewed_at<cfg.activated_at then return new; end if;
  if tg_op='UPDATE' then if old.status='approved' then return new; end if; end if;
  learner:=new.user_id;activity_key:='devotional';item:=new.devotional_id::text;src:=new.id;bp_rate:=2;
 elsif tg_table_name='buklod_abc_growth_progress' then
  if new.completed_at is null or new.completed_at<cfg.activated_at or new.point_ledger_id is null then return new; end if;
  if tg_op='UPDATE' then if old.completed_at is not null and old.point_ledger_id is not null then return new; end if; end if;
  learner:=new.user_id;activity_key:='abc_growth_lesson';item:=new.lesson_id;ledger:=new.point_ledger_id;bp_rate:=5;
 else raise exception 'Unexpected mentoring share source'; end if;
 if learner is null or item is null or trim(item)='' then return new; end if;
 if exists(select 1 from private.buklod_mentoring_activity_attribution_v1 a where a.activity=activity_key and a.mentee_id=learner and a.canonical_item=item) then return new; end if;
 -- A share can only be attributed to an authorized, active mentor in the same exact Cluster.
 -- Assignment and scope state are captured in this transaction, never reconstructed from a later claim.
 select count(*)::int,(array_agg(q.mentor_id order by q.mentor_id,q.id))[1],(array_agg(q.id order by q.mentor_id,q.id))[1] into matches,mentor,scope from (
  select distinct ma.mentor_id,sc.id from public.mentor_assignments ma
  join public.profiles mp on mp.id=ma.mentor_id
  join public.buklod_scope_memberships mm on mm.user_id=ma.mentor_id and mm.membership_status='ACTIVE'
  join public.buklod_scope_memberships lm on lm.user_id=learner and lm.scope_id=mm.scope_id and lm.membership_status='ACTIVE'
  join public.buklod_scopes sc on sc.id=mm.scope_id and sc.scope_type='CLUSTER' and sc.status='ACTIVE'
  where ma.disciple_id=learner and ma.is_active and ma.assigned_at<=event_time and ma.mentor_id<>learner
  and mp.is_active=true and mp.user_deactivated_at is null and mp.role::text<>'system_admin'
  and not exists(select 1 from public.user_roles ur where ur.user_id=ma.mentor_id and ur.role='system_admin' and ur.is_active)
  and not exists(select 1 from public.buklod_foundation_protected_principals pp where pp.user_id=ma.mentor_id and pp.protected)
  and not private.buklod_is_platform_official_v1(ma.mentor_id)
  and coalesce(public.has_capability(ma.mentor_id,'mentor'),false)
  and exists(select 1 from public.buklod_scope_role_assignments ra where ra.scope_id=sc.id and ra.user_id=ma.mentor_id and ra.status='ACTIVE' and ra.role_key in ('ADMIN','CLUSTER_ADMIN'))
  and exists(select 1 from private.buklod_mentoring_commitment_v1 c where c.user_id=ma.mentor_id and c.scope_id=sc.id and c.agreement_version='20261202.v1')
  and exists(select 1 from private.buklod_mentoring_commitment_v1 c where c.user_id=learner and c.scope_id=sc.id and c.agreement_version='20261202.v1')
 ) q;
 if matches=1 then
  select * into acc from private.buklod_mentor_accountability_v1 a where a.mentor_id=mentor and a.observed_at<=event_time and a.observed_at>=event_time-interval '2 hours';
  if not found or not exists(select 1 from private.buklod_mentor_accountability_cutover_v1 c where c.singleton and c.enabled and c.activated_at<=event_time) then
   outcome:='accountability_review';
  elsif acc.hold_share then outcome:='inactive_period';
  else outcome:='attributed'; end if;
 elsif matches=0 then mentor:=null;scope:=null;outcome:='no_eligible_mentor';
 else mentor:=null;scope:=null;outcome:='ambiguous'; end if;
 insert into private.buklod_mentoring_activity_attribution_v1(activity,mentee_id,canonical_item,source_id,source_ledger_id,mentor_id,scope_id,observed_at,accountability_observed_at,accountability_status,bp,qmp,attribution_state)
 values(activity_key,learner,item,src,ledger,mentor,scope,event_time,acc.observed_at,acc.status,bp_rate,2,outcome)
 on conflict on constraint buklod_mentoring_activity_attribution_v1_pkey do nothing;
 return new;
end; $share$;
revoke all on function private.buklod_capture_mentoring_share_v1() from public,anon,authenticated;
create trigger buklod_mentor_share_daily_v1 after insert or update on public.daily_bible_submissions for each row execute function private.buklod_capture_mentoring_share_v1();
create trigger buklod_mentor_share_word_v1 after insert or update on public.devotional_reward_submissions for each row execute function private.buklod_capture_mentoring_share_v1();
create trigger buklod_mentor_share_abaka_v1 after insert or update on public.buklod_abc_growth_progress for each row execute function private.buklod_capture_mentoring_share_v1();

-- A service consumer must re-read the exact canonical source and existing learner ledger.
-- This excludes bonus, claim and replay events; no client-supplied BP or QMP.
create function private.buklod_mentoring_share_source_credit_v1(p_activity text,p_mentee uuid,p_item text)
returns uuid language plpgsql stable set search_path='' as $source$
declare a private.buklod_mentoring_activity_attribution_v1; l_id uuid;
begin
 select * into a from private.buklod_mentoring_activity_attribution_v1 where activity=p_activity and mentee_id=p_mentee and canonical_item=p_item;
 if not found or a.mentor_id is null or a.scope_id is null or a.attribution_state<>'attributed' then return null; end if;
 if a.activity='daily_bible' then
  select l.id into l_id from public.daily_bible_submissions s join public.buklod_points_ledger l on l.source_id=s.id and l.user_id=s.user_id
  where s.id=a.source_id and s.user_id=a.mentee_id and s.assignment_id::text=a.canonical_item and s.status='approved'
  and l.direction='credit' and l.activity_type='daily_bible' and l.points>0 order by l.created_at,l.id limit 1;
 elsif a.activity='devotional' then
  select l.id into l_id from public.devotional_reward_submissions s join public.buklod_points_ledger l on l.source_id=s.id and l.user_id=s.user_id
  where s.id=a.source_id and s.user_id=a.mentee_id and s.devotional_id::text=a.canonical_item and s.status='approved'
  and l.direction='credit' and l.activity_type='devotional' and l.points>0 order by l.created_at,l.id limit 1;
 else
  select l.id into l_id from public.buklod_abc_growth_progress g join public.buklod_points_ledger l on l.id=g.point_ledger_id and l.user_id=g.user_id
  where g.user_id=a.mentee_id and g.lesson_id=a.canonical_item and g.completed_at is not null and g.point_ledger_id=a.source_ledger_id
  and l.direction='credit' and l.activity_type='abc_growth_lesson' and l.points>0 limit 1;
 end if;
 return l_id;
end; $source$;
revoke all on function private.buklod_mentoring_share_source_credit_v1(text,uuid,text) from public,anon,authenticated;
-- No award consumer or reversal here. Source-credit presence alone is not permission to award.
commit;
