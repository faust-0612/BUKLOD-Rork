-- Seed only synthetic verified sessions to test financial consumers independently of the already-passed lifecycle.
do $finance$
declare m uuid:='00000000-0000-4000-8000-000000000001';a uuid:='00000000-0000-4000-8000-000000000002';b uuid:='00000000-0000-4000-8000-000000000003';sc uuid:='00000000-0000-4000-8000-000000000010';
 u uuid;sid uuid;lesson uuid;src uuid;item uuid;source_bp uuid; period_id uuid; k text; result jsonb; i int; before_bp bigint; before_qmp bigint; ts timestamptz;
begin
 if public.buklod_credit_verified_mentoring_reward_v1('fake')->>'state'<>'disabled' or public.buklod_credit_faithful_mentor_initial_v1(m)->>'state'<>'disabled' then raise exception 'DISABLED_FINANCE_FAILURE';end if;
 foreach u in array array[m,a,b] loop
  perform set_config('request.jwt.claim.sub',u::text,false);
  perform public.buklod_accept_mentoring_commitment_v1(sc,'20261202.v1');
 end loop;
 update private.buklod_timed_reward_cutover_v1 set enabled=true,activated_at=now()-interval '2 days';
 update private.buklod_mentoring_extended_reward_cutover_v1 set enabled=true,activated_at=now()-interval '2 days';
 update private.buklod_mentor_accountability_cutover_v1 set enabled=true,activated_at=now()-interval '2 days';
 update private.buklod_mentoring_share_cutover_v1 set enabled=true,activated_at=now()-interval '2 days';
 ts:=clock_timestamp();
 period_id:=(private.buklod_community_qmp_ensure_period_v1()).id;
 -- Ensure test receipt time remains inside current Manila period even at a month boundary.
 for i in 1..3 loop
  sid:=gen_random_uuid();lesson:=gen_random_uuid();
  insert into private.buklod_mentor_timed_sessions_v1(id,mentor_id,scope_id,lesson_kind,lesson_id,lesson_version,request_id,venue,started_at,ended_at,state,evidence_path,evidence_submitted_at,mentor_checkpoint_at)
  values(sid,m,sc,'canonical',lesson,'fixture-version',gen_random_uuid(),'Synthetic venue',ts-interval '30 minutes',ts-interval '5 minutes','ended_pending_evidence',sid::text||'.jpg',ts,ts-interval '15 minutes');
  insert into private.buklod_timed_evidence_validation_v1(session_id,evidence_path,byte_sha256,perceptual_hash,validator_version)
  values(sid,sid::text||'.jpg',repeat(i::text,64),i::bit(64),'fixture');
  insert into private.buklod_timed_mentee_receipts_v1(session_id,user_id,lesson_kind,lesson_id,lesson_version,source_id,source_digest,submitted_at,confirmed_at)
  values(sid,a,'canonical',lesson,'fixture-version',gen_random_uuid(),repeat('a',64),ts,ts);
  insert into private.buklod_timed_verified_mentee_v1(session_id,user_id,lesson_kind,lesson_id) values(sid,a,'canonical',lesson);
  insert into private.buklod_timed_reward_outbox_v1(source_key,session_id,mentor_id,mentee_id,bp,qmp)
  values('mentor_session:'||sid::text,sid,m,null,50,12),('mentor_session_mentee:'||sid::text||':'||a::text,sid,m,a,5,1);
  k:='mentor_session:'||sid::text;
  if i=1 then
   update private.buklod_mentor_accountability_v1 set hold_regular_reward=true where mentor_id=m;
   if public.buklod_credit_verified_mentoring_reward_v1(k)->>'reason'<>'ACCOUNTABILITY_NOT_VERIFIED' then raise exception 'ACCOUNTABILITY_BYPASS';end if;
   update private.buklod_mentor_accountability_v1 set hold_regular_reward=false where mentor_id=m;
   -- Wrong event occupying the exact QMP source key must roll back the BP credit.
   insert into private.buklod_community_qmp_events(user_id,source_event_key,contribution_type,base_qmp,bonus_qmp,total_qmp,settlement_period_id,rule_version,state,qualification_state)
   values(b,k,'SYNTHETIC_COLLISION',1,0,1,period_id,'synthetic-v1','QUALIFIED','QUALIFIED');
   begin
    perform public.buklod_credit_verified_mentoring_reward_v1(k);
    raise exception 'COLLISION_ACCEPTED' using errcode='XX000';
   exception when raise_exception then
    if sqlerrm<>'QMP ledger receipt mismatch' then raise;end if;
   end;
   if exists(select 1 from public.buklod_points_ledger where user_id=m and source_key=k) then raise exception 'PARTIAL_BP_COMMIT';end if;
   delete from private.buklod_community_qmp_events where source_event_key=k;
  end if;
  if public.buklod_credit_verified_mentoring_reward_v1(k)->>'state'<>'credited' then raise exception 'BASE_CREDIT_FAILED';end if;
  if public.buklod_credit_verified_mentoring_reward_v1(k)->>'state'<>'credited' then raise exception 'BASE_RETRY_FAILED';end if;
  if public.buklod_credit_verified_mentoring_reward_v1('mentor_session_mentee:'||sid::text||':'||a::text)->>'state'<>'credited' then raise exception 'INDIVIDUAL_CREDIT_FAILED';end if;
  if i<3 and public.buklod_credit_faithful_mentor_initial_v1(m)->>'state'<>'pending' then raise exception 'EARLY_ACHIEVEMENT';end if;
 end loop;
 if public.buklod_credit_faithful_mentor_initial_v1(m)->>'state'<>'credited' or public.buklod_credit_faithful_mentor_initial_v1(m)->>'state'<>'already_credited' then raise exception 'ACHIEVEMENT_RETRY_FAILURE';end if;
 -- Source approvals produce attribution at verification; canonical learner ledger remains unchanged.
 src:=gen_random_uuid();item:=gen_random_uuid();
 perform public.buklod_award_verification_points_v1(a,10,'daily_bible','fixture_daily',src,'fixture',null);
 insert into public.daily_bible_submissions values(src,a,item,'approved',clock_timestamp());
 if public.buklod_credit_mentoring_activity_share_v1('daily_bible',a,item::text)->>'state'<>'credited' or public.buklod_credit_mentoring_activity_share_v1('daily_bible',a,item::text)->>'state'<>'credited' then raise exception 'DAILY_SHARE_RETRY_FAILURE';end if;
 update public.daily_bible_submissions set status='rejected' where id=src;
 -- Separate the side-effecting RPC from the receipt query: one SQL expression
 -- may evaluate its EXISTS initplan before the volatile RPC inserts the review.
 result:=public.buklod_credit_mentoring_activity_share_v1('daily_bible',a,item::text);
 if result->>'state' is distinct from 'held' or result->>'reason' is distinct from 'SOURCE_RECONCILIATION_REQUIRED' then raise exception 'INVALIDATION_NOT_HELD: %',result;end if;
 k:='mentor_activity_share:daily_bible:'||a::text||':'||item::text;
 if not exists(select 1 from private.buklod_mentoring_reward_review_v1 where source_key=k and source_kind='daily_bible' and reason='SOURCE_INVALIDATED_OR_REPLACED') then raise exception 'INVALIDATION_REVIEW_MISSING';end if;
 result:=public.buklod_credit_mentoring_activity_share_v1('daily_bible',a,item::text);
 if result->>'state' is distinct from 'held' or (select count(*) from private.buklod_mentoring_reward_review_v1 where source_key=k)<>1 then raise exception 'INVALIDATION_REPLAY_FAILED';end if;
 src:=gen_random_uuid();item:=gen_random_uuid();
 perform public.buklod_award_verification_points_v1(a,12,'devotional','fixture_word',src,'fixture',null);
 insert into public.devotional_reward_submissions values(src,a,item,'approved',clock_timestamp());
 if public.buklod_credit_mentoring_activity_share_v1('devotional',a,item::text)->>'state'<>'credited' then raise exception 'WORD_SHARE_FAILURE';end if;
 perform public.buklod_award_verification_points_v1(a,5,'abc_growth_lesson','fixture_abaka',null,'fixture',null);
 select id into source_bp from public.buklod_points_ledger where user_id=a and source_key='fixture_abaka';
 insert into public.buklod_abc_growth_progress values(a,'synthetic-abaka',clock_timestamp(),source_bp);
 if public.buklod_credit_mentoring_activity_share_v1('abc_growth_lesson',a,'synthetic-abaka')->>'state'<>'credited' then raise exception 'ABAKA_SHARE_FAILURE';end if;
 select sum(points) into before_bp from public.buklod_points_ledger where user_id=m and direction='credit';
 select qualified_qmp into before_qmp from private.buklod_community_qmp_accounts where user_id=m and settlement_period_id=period_id;
 if before_bp<>374 or before_qmp<>50 or (select sum(points) from public.buklod_points_ledger where user_id=a)<>27 then raise exception 'FINANCE_TOTAL_MISMATCH: BP %, QMP %',before_bp,before_qmp;end if;
 update private.buklod_community_settlement_periods set status='FINALIZED' where id=period_id;
 if private.buklod_credit_mentoring_extended_v1('synthetic-closed-period',m,'daily_bible',gen_random_uuid(),clock_timestamp())->>'reason'<>'SETTLEMENT_RECONCILIATION_REQUIRED' then raise exception 'FINALIZED_PERIOD_BYPASS';end if;
 if (select sum(points) from public.buklod_points_ledger where user_id=m)<>before_bp or (select qualified_qmp from private.buklod_community_qmp_accounts where user_id=m and settlement_period_id=period_id)<>before_qmp then raise exception 'CLOSED_PERIOD_MUTATION';end if;
 if has_function_privilege('authenticated','public.buklod_credit_verified_mentoring_reward_v1(text)','EXECUTE') or has_function_privilege('authenticated','public.buklod_credit_mentoring_activity_share_v1(text,uuid,text)','EXECUTE') then raise exception 'FINANCE_ACL_BYPASS';end if;
end; $finance$;
