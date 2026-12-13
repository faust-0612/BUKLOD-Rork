-- DEV only. Install after all mentoring candidates. Does not enable any cutover.
begin;
create table private.buklod_mentoring_dispatch_cutover_v1(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
insert into private.buklod_mentoring_dispatch_cutover_v1 values(true,false);
create table private.buklod_mentoring_dispatch_attempts_v1(
 source_key text primary key,
 lane text not null check(lane in ('session','share','achievement')),
 attempts integer not null default 0 check(attempts>=0),
 next_attempt_at timestamptz not null,
 last_attempt_at timestamptz not null,
 state text not null check(state in ('pending','credited','review')),
 reason text not null
);
alter table private.buklod_mentoring_dispatch_cutover_v1 enable row level security;
alter table private.buklod_mentoring_dispatch_attempts_v1 enable row level security;
revoke all on private.buklod_mentoring_dispatch_cutover_v1,private.buklod_mentoring_dispatch_attempts_v1 from public,anon,authenticated,service_role;
create index buklod_mentoring_dispatch_due_v1 on private.buklod_mentoring_dispatch_attempts_v1(lane,state,next_attempt_at);
-- Bounded lanes prevent delayed share/settlement records from starving new session credits.
-- Underlying consumers derive rates and source from immutable records, never caller input.
create function public.buklod_dispatch_mentoring_rewards_v1(p_limit integer default 25)
returns jsonb language plpgsql security definer set search_path='' as $dispatch$
declare r record; result jsonb; outcome text; why text; attempt_no integer; n int:=0; credited int:=0; review_count int:=0; l int:=greatest(1,least(coalesce(p_limit,25),25));
begin
 if not exists(select 1 from private.buklod_mentoring_dispatch_cutover_v1 where singleton and enabled)
 or not exists(select 1 from private.buklod_mentoring_assessment_cutover_v1 where singleton and enabled)
 or not exists(select 1 from private.buklod_mentoring_worker_cutover_v1 where singleton and enabled)
 or not exists(select 1 from private.buklod_mentor_accountability_cutover_v1 where singleton and enabled)
 or not exists(select 1 from private.buklod_timed_reward_cutover_v1 where singleton and enabled)
 or not exists(select 1 from private.buklod_mentoring_share_cutover_v1 where singleton and enabled)
 or not exists(select 1 from private.buklod_mentoring_extended_reward_cutover_v1 where singleton and enabled)
 then return jsonb_build_object('status','disabled'); end if;
 if not pg_try_advisory_xact_lock(hashtextextended('buklod:mentoring-reward-dispatch:v1',0)) then return jsonb_build_object('status','busy'); end if;
 for r in
 with candidates as (
  select q.source_key k,'session'::text lane,q.created_at event_at,q.mentor_id, null::text activity,null::uuid mentee_id,null::text item
  from private.buklod_timed_reward_outbox_v1 q where q.state='pending_integration'
  union all
  select 'mentor_activity_share:'||a.activity||':'||a.mentee_id::text||':'||a.canonical_item,'share',a.observed_at,a.mentor_id,a.activity,a.mentee_id,a.canonical_item
  from private.buklod_mentoring_activity_attribution_v1 a where a.attribution_state='attributed'
  and not exists(select 1 from private.buklod_mentoring_extended_receipts_v1 e where e.source_key='mentor_activity_share:'||a.activity||':'||a.mentee_id::text||':'||a.canonical_item)
  union all
  select 'faithful_mentor:'||q.mentor_id::text||':initial','achievement',min(q.credited_at),q.mentor_id,null,null,null
  from private.buklod_timed_reward_outbox_v1 q where q.mentee_id is null and q.state='credited'
  and not exists(select 1 from private.buklod_mentoring_faithful_initial_v1 f where f.mentor_id=q.mentor_id)
  group by q.mentor_id having count(distinct q.session_id)>=3
 ), due as (
  select c.*,coalesce(a.attempts,0) attempts,row_number() over(partition by c.lane order by coalesce(a.next_attempt_at,c.event_at),c.k) rn
  from candidates c left join private.buklod_mentoring_dispatch_attempts_v1 a on a.source_key=c.k
  where (a.state is null or a.state='pending') and (a.next_attempt_at is null or a.next_attempt_at<=now())
 )
 select * from due where rn<=l order by case lane when 'session' then 0 when 'share' then 1 else 2 end,rn
 loop
  n:=n+1;attempt_no:=r.attempts+1;result:=null;outcome:='pending';why:='RETRY';
  begin
   case r.lane
    when 'session' then result:=public.buklod_credit_verified_mentoring_reward_v1(r.k);
    when 'share' then result:=public.buklod_credit_mentoring_activity_share_v1(r.activity,r.mentee_id,r.item);
    when 'achievement' then result:=public.buklod_credit_faithful_mentor_initial_v1(r.mentor_id);
   end case;
   if result->>'state' in ('credited','already_credited') then outcome:='credited';why:='CREDITED';credited:=credited+1;
   elsif result->>'reason' in ('SETTLEMENT_RECONCILIATION_REQUIRED','SOURCE_INVALIDATED_OR_REPLACED','INVALID_SOURCE_OR_PRINCIPAL','SESSION_OR_EVIDENCE_INVALID','LEARNER_NOT_VERIFIED','NO_VERIFIED_LEARNER','ATTRIBUTION_NOT_ELIGIBLE') then outcome:='review';why:=result->>'reason';
   elsif result->>'reason' in ('ACCOUNTABILITY_NOT_VERIFIED','SOURCE_RECONCILIATION_REQUIRED','QMP_RECORDING_DISABLED','THREE_VERIFIED_SESSIONS_REQUIRED','MENTOR_INELIGIBLE','PROTECTED_OR_INACTIVE_PRINCIPAL') then why:=result->>'reason';
   end if;
  exception when others then
   -- Per-item subtransaction rolls back any partial ledger write. No sensitive error text.
   why:='CONSUMER_ERROR';outcome:='pending';
  end;
  if outcome='pending' and attempt_no>=24 then outcome:='review';end if;
  if outcome='review' then review_count:=review_count+1;end if;
  insert into private.buklod_mentoring_dispatch_attempts_v1(source_key,lane,attempts,next_attempt_at,last_attempt_at,state,reason)
  values(r.k,r.lane,attempt_no,clock_timestamp()+make_interval(secs=>least(21600,300*attempt_no)),clock_timestamp(),outcome,why)
  on conflict(source_key) do update set attempts=excluded.attempts,next_attempt_at=excluded.next_attempt_at,last_attempt_at=excluded.last_attempt_at,state=excluded.state,reason=excluded.reason;
 end loop;
 return jsonb_build_object('status','processed','attempted',n,'credited',credited,'needs_review',review_count);
end; $dispatch$;
revoke all on function public.buklod_dispatch_mentoring_rewards_v1(integer) from public,anon,authenticated;
grant execute on function public.buklod_dispatch_mentoring_rewards_v1(integer) to service_role;
-- Requeue only; no direct balance mutation or override of consumer validation.
create table private.buklod_mentoring_dispatch_review_audit_v1(
 id bigint generated always as identity primary key,
 source_key text not null references private.buklod_mentoring_dispatch_attempts_v1(source_key),
 actor uuid not null references auth.users(id),
 reason text not null check(length(reason) between 10 and 500),
 created_at timestamptz not null default clock_timestamp()
);
alter table private.buklod_mentoring_dispatch_review_audit_v1 enable row level security;
revoke all on private.buklod_mentoring_dispatch_review_audit_v1 from public,anon,authenticated,service_role;
create function public.buklod_admin_retry_mentoring_reward_v1(p_key text,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $retry$
begin
 if auth.uid() is null or not coalesce(public.buklod_is_system_admin(),false) or length(trim(coalesce(p_reason,''))) not between 10 and 500 then raise exception 'System Admin and reason required' using errcode='42501'; end if;
 update private.buklod_mentoring_dispatch_attempts_v1 set state='pending',attempts=0,next_attempt_at=clock_timestamp() where source_key=p_key and state='review';
 if not found then return false; end if;
 insert into private.buklod_mentoring_dispatch_review_audit_v1(source_key,actor,reason) values(p_key,auth.uid(),trim(p_reason));
 return true;
end; $retry$;
revoke all on function public.buklod_admin_retry_mentoring_reward_v1(text,text) from public,anon,authenticated;
grant execute on function public.buklod_admin_retry_mentoring_reward_v1(text,text) to authenticated;
commit;
