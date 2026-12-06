-- Candidate only. No automatic reversal, balance adjustment, new schedule or activation.
begin;
create table private.buklod_mentoring_share_scan_state_v1(
 singleton boolean primary key default true check(singleton),
 after_key text, completed_passes bigint not null default 0,
 last_scanned_at timestamptz
);
insert into private.buklod_mentoring_share_scan_state_v1(singleton) values(true);
alter table private.buklod_mentoring_share_scan_state_v1 enable row level security;
revoke all on private.buklod_mentoring_share_scan_state_v1 from public,anon,authenticated,service_role;
create index buklod_mentoring_share_scan_key_v1 on private.buklod_mentoring_extended_receipts_v1(source_key)
 where source_kind in ('daily_bible','devotional','abc_growth_lesson');
create function private.buklod_scan_mentoring_share_invalidations_v1(p_limit integer default 100)
returns jsonb language plpgsql volatile set search_path='' as $scan$
declare cursor_key text; last_key text; r record; checked int:=0; queued int:=0; inserted int; source_state text; lim int:=greatest(1,least(coalesce(p_limit,100),100));
begin
 if not exists(select 1 from private.buklod_mentoring_dispatch_cutover_v1 where singleton and enabled)
 or not exists(select 1 from private.buklod_mentoring_share_cutover_v1 where singleton and enabled)
 or not exists(select 1 from private.buklod_mentoring_extended_reward_cutover_v1 where singleton and enabled)
 then return jsonb_build_object('status','disabled');end if;
 if not pg_try_advisory_xact_lock(hashtextextended('buklod:mentor-share-invalidation-scan:v1',0)) then return jsonb_build_object('status','busy');end if;
 select after_key into strict cursor_key from private.buklod_mentoring_share_scan_state_v1 where singleton for update;
 for r in select e.source_key,e.source_kind from private.buklod_mentoring_extended_receipts_v1 e
  where e.source_kind in ('daily_bible','devotional','abc_growth_lesson')
   and (cursor_key is null or e.source_key>cursor_key)
  order by e.source_key limit lim
 loop
  checked:=checked+1;last_key:=r.source_key;
  if exists(select 1 from private.buklod_mentoring_share_reversal_receipts_v1 x where x.source_key=r.source_key) then continue;end if;
  source_state:=private.buklod_mentoring_share_reversal_source_v1(r.source_key);
  if source_state in ('INVALID','UNVERIFIED') then
   insert into private.buklod_mentoring_reward_review_v1(source_key,source_kind,reason)
   values(r.source_key,r.source_kind,case when source_state='INVALID' then 'SOURCE_INVALIDATED_OR_REPLACED' else 'SOURCE_LINK_UNVERIFIED' end)
   on conflict(source_key) do nothing;
   get diagnostics inserted=row_count;queued:=queued+inserted;
  end if;
 end loop;
 update private.buklod_mentoring_share_scan_state_v1
 set after_key=case when checked<lim then null else last_key end,
 completed_passes=completed_passes+case when checked<lim then 1 else 0 end,last_scanned_at=clock_timestamp()
 where singleton;
 return jsonb_build_object('status','processed','checked',checked,'new_reviews',queued,'cycle_complete',checked<lim);
end; $scan$;
revoke all on function private.buklod_scan_mentoring_share_invalidations_v1(integer) from public,anon,authenticated,service_role;
-- Use the existing service-only dispatcher and its existing cron. Require an
-- exact catalog-definition comparison before deploying this replacement.
CREATE OR REPLACE FUNCTION public.buklod_dispatch_mentoring_rewards_v1(p_limit integer DEFAULT 25)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r record; result jsonb; outcome text; why text; attempt_no integer; n int:=0; credited int:=0; review_count int:=0; scan_result jsonb; l int:=greatest(1,least(coalesce(p_limit,25),25));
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
 -- Isolate detection from normal reward dispatch. No financial mutations in scanner.
 begin
  scan_result:=private.buklod_scan_mentoring_share_invalidations_v1(100);
 exception when others then
  scan_result:=jsonb_build_object('status','retry_required');
 end;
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
  and (c.lane='achievement' or c.event_at+interval '48 hours'<=now())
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
   elsif result->>'reason'='INTEGRITY_CASE_REVIEW' then why:='INTEGRITY_CASE_REVIEW';attempt_no:=r.attempts;
   elsif result->>'reason' in ('INTEGRITY_REWARD_DISQUALIFIED','INTEGRITY_REWARD_SUSPENDED') then outcome:='review';why:=result->>'reason';
   elsif result->>'reason'='REWARD_INTEGRITY_HOLD' then why:='REWARD_INTEGRITY_HOLD';attempt_no:=r.attempts;
   elsif result->>'reason' in ('SETTLEMENT_RECONCILIATION_REQUIRED','SOURCE_INVALIDATED_OR_REPLACED','INVALID_SOURCE_OR_PRINCIPAL','SESSION_OR_EVIDENCE_INVALID','LEARNER_NOT_VERIFIED','NO_VERIFIED_LEARNER','ATTRIBUTION_NOT_ELIGIBLE') then outcome:='review';why:=result->>'reason';
   elsif result->>'reason' in ('ACCOUNTABILITY_NOT_VERIFIED','SOURCE_RECONCILIATION_REQUIRED','QMP_RECORDING_DISABLED','THREE_VERIFIED_SESSIONS_REQUIRED','MENTOR_INELIGIBLE','PROTECTED_OR_INACTIVE_PRINCIPAL') then why:=result->>'reason';
   end if;
  exception when others then
   -- Per-item subtransaction rolls back any partial ledger write. No sensitive error text.
   why:='CONSUMER_ERROR';outcome:='pending';
  end;
  if outcome='pending' and why not in ('REWARD_INTEGRITY_HOLD','INTEGRITY_CASE_REVIEW') and attempt_no>=24 then outcome:='review';end if;
  if outcome='review' then review_count:=review_count+1;end if;
  insert into private.buklod_mentoring_dispatch_attempts_v1(source_key,lane,attempts,next_attempt_at,last_attempt_at,state,reason)
  values(r.k,r.lane,attempt_no,case when why='INTEGRITY_CASE_REVIEW' then clock_timestamp()+interval '6 hours' when why='REWARD_INTEGRITY_HOLD' then greatest(clock_timestamp()+interval '5 minutes',(result->>'eligible_at')::timestamptz) else clock_timestamp()+make_interval(secs=>least(21600,300*attempt_no)) end,clock_timestamp(),outcome,why)
  on conflict(source_key) do update set attempts=excluded.attempts,next_attempt_at=excluded.next_attempt_at,last_attempt_at=excluded.last_attempt_at,state=excluded.state,reason=excluded.reason;
 end loop;
 return jsonb_build_object('status','processed','attempted',n,'credited',credited,'needs_review',review_count,'share_invalidation_scan',scan_result);
end; $function$;
commit;
