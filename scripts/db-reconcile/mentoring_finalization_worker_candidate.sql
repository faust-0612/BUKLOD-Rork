-- DEV candidate after all assessment and reward candidates. No cron or worker deployment.
begin;
create table private.buklod_mentoring_worker_cutover_v1(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
insert into private.buklod_mentoring_worker_cutover_v1 values(true,false);
create table private.buklod_mentoring_finalize_attempts_v1(
 session_id uuid not null,
 user_id uuid not null,
 attempts integer not null default 0 check(attempts>=0),
 next_attempt_at timestamptz not null default clock_timestamp(),
 last_attempt_at timestamptz,
 requeued_by uuid references auth.users(id),
 requeue_reason text,
 requeued_at timestamptz,
 result text not null check(result in ('pending','verified','needs_review')),
 primary key(session_id,user_id),
 foreign key(session_id,user_id) references private.buklod_timed_mentee_receipts_v1(session_id,user_id)
);
alter table private.buklod_mentoring_worker_cutover_v1 enable row level security;
alter table private.buklod_mentoring_finalize_attempts_v1 enable row level security;
revoke all on private.buklod_mentoring_worker_cutover_v1,private.buklod_mentoring_finalize_attempts_v1 from public,anon,authenticated,service_role;

-- A verified teaching receipt must originate in the exact mentored response binding,
-- not an exempt independent assessment or another session. Existing official grader stays authoritative.
create function private.buklod_timed_receipt_binding_ok_v1(p_session uuid,p_user uuid)
returns boolean language sql stable set search_path='' as $binding$
 select exists(
 select 1 from private.buklod_timed_mentee_receipts_v1 r
 join private.buklod_mentoring_response_bindings_v1 b on b.kind=r.lesson_kind and b.source_id=r.source_id
 and b.user_id=r.user_id and b.lesson_id=r.lesson_id and b.lesson_version=r.lesson_version
 and b.response_digest=r.source_digest and b.bound_at=r.submitted_at
 where r.session_id=p_session and r.user_id=p_user and b.mode='mentored' and b.session_id=r.session_id
 and b.deadline>=r.confirmed_at
 );
$binding$;
revoke all on function private.buklod_timed_receipt_binding_ok_v1(uuid,uuid) from public,anon,authenticated,service_role;
-- Pending jobs are read from existing receipts, so a crash before enqueue cannot lose work.
-- A bounded batch with a global try-lock avoids duplicate workers and starvation.
create function public.buklod_finalize_mentoring_batch_v1(p_limit integer default 25)
returns jsonb language plpgsql security definer set search_path='' as $batch$
declare r record; ok boolean; n int:=0; completed int:=0; review_count int:=0; attempt_no int; outcome text; delay_seconds int;
begin
 if not exists(select 1 from private.buklod_mentoring_worker_cutover_v1 c where c.singleton and c.enabled)
 or not exists(select 1 from private.buklod_mentoring_assessment_cutover_v1 c where c.singleton and c.enabled) then return jsonb_build_object('status','disabled'); end if;
 if not pg_try_advisory_xact_lock(hashtextextended('buklod:mentor-finalization-batch:v1',0)) then return jsonb_build_object('status','busy'); end if;
 for r in
 select rec.session_id,rec.user_id,rec.confirmed_at,coalesce(a.attempts,0) attempts
 from private.buklod_timed_mentee_receipts_v1 rec
 join private.buklod_mentor_timed_sessions_v1 s on s.id=rec.session_id
 join private.buklod_timed_evidence_validation_v1 e on e.session_id=s.id and e.evidence_path=s.evidence_path
 left join private.buklod_mentoring_finalize_attempts_v1 a on a.session_id=rec.session_id and a.user_id=rec.user_id
 where s.state='ended_pending_evidence' and (a.result is null or a.result='pending')
 and (a.next_attempt_at is null or a.next_attempt_at<=now())
 and not exists(select 1 from private.buklod_timed_verified_mentee_v1 v where v.session_id=rec.session_id and v.user_id=rec.user_id)
 order by coalesce(a.next_attempt_at,rec.confirmed_at),rec.session_id,rec.user_id limit greatest(1,least(coalesce(p_limit,25),25))
 loop
  n:=n+1;attempt_no:=r.attempts+1;ok:=false;outcome:='pending';
  begin
   if private.buklod_timed_receipt_binding_ok_v1(r.session_id,r.user_id) then
    ok:=public.buklod_finalize_timed_mentee_v1(r.session_id,r.user_id);
   else outcome:='needs_review'; end if;
  exception when others then
   -- Do not log learner answers, private proof or arbitrary SQL messages.
   ok:=false;
  end;
  if ok then outcome:='verified';completed:=completed+1;
  elsif outcome='needs_review' or attempt_no>=24 then outcome:='needs_review';review_count:=review_count+1;end if;
  delay_seconds:=least(21600,300*attempt_no);
  insert into private.buklod_mentoring_finalize_attempts_v1(session_id,user_id,attempts,next_attempt_at,last_attempt_at,result)
  values(r.session_id,r.user_id,attempt_no,clock_timestamp()+make_interval(secs=>delay_seconds),clock_timestamp(),outcome)
  on conflict(session_id,user_id) do update set attempts=excluded.attempts,next_attempt_at=excluded.next_attempt_at,last_attempt_at=excluded.last_attempt_at,result=excluded.result;
 end loop;
 return jsonb_build_object('status','processed','attempted',n,'verified',completed,'needs_review',review_count);
end; $batch$;
revoke all on function public.buklod_finalize_mentoring_batch_v1(integer) from public,anon,authenticated;
grant execute on function public.buklod_finalize_mentoring_batch_v1(integer) to service_role;
-- A timely receipt held for review may be explicitly requeued after the official grade is corrected.
-- Does not itself approve evidence, assessment, reward or public posting.
create function public.buklod_admin_retry_mentoring_finalization_v1(p_session uuid,p_user uuid,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $retry$
begin
 if auth.uid() is null or not coalesce(public.buklod_is_system_admin(),false) or length(trim(coalesce(p_reason,''))) not between 10 and 500 then raise exception 'System Admin and reason required' using errcode='42501'; end if;
 update private.buklod_mentoring_finalize_attempts_v1 set result='pending',attempts=0,next_attempt_at=clock_timestamp(),requeued_by=auth.uid(),requeue_reason=trim(p_reason),requeued_at=clock_timestamp()
 where session_id=p_session and user_id=p_user and result='needs_review';
 return found;
end; $retry$;
revoke all on function public.buklod_admin_retry_mentoring_finalization_v1(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.buklod_admin_retry_mentoring_finalization_v1(uuid,uuid,text) to authenticated;
commit;
