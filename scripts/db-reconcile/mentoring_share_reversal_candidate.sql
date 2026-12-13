-- Review only; no automatic debit, grant to members, or activation.
begin;
create table private.buklod_mentoring_share_reversal_receipts_v1(
 source_key text primary key references private.buklod_mentoring_extended_receipts_v1(source_key),
 actor_id uuid not null references auth.users(id),
 original_bp_ledger_id uuid not null unique references public.buklod_points_ledger(id),
 qmp_event_id uuid not null unique references private.buklod_community_qmp_events(id),
 settlement_period_id uuid not null references private.buklod_community_settlement_periods(id),
 debit_bp_ledger_id uuid unique references public.buklod_points_ledger(id),
 bp integer not null check(bp>0),qmp integer not null check(qmp>0),
 disposition text not null check(disposition in ('PENDING_VOIDED','CLAIMED_DEBIT','CLOSED_PERIOD_REVIEW','SPENT_BP_REVIEW')),
 review_note text not null check(length(review_note) between 10 and 500),
 recorded_at timestamptz not null default clock_timestamp(),
 check((disposition='CLAIMED_DEBIT')=(debit_bp_ledger_id is not null))
);
alter table private.buklod_mentoring_share_reversal_receipts_v1 enable row level security;
revoke all on private.buklod_mentoring_share_reversal_receipts_v1 from public,anon,authenticated,service_role;
-- Verify immutable original learner ledger and attribution, not a replacement
-- receipt or a caller-supplied amount, account, or finding.
create function private.buklod_mentoring_share_reversal_source_v1(p_key text)
returns text language plpgsql stable set search_path='' as $source$
declare e private.buklod_mentoring_extended_receipts_v1; a private.buklod_mentoring_activity_attribution_v1; l public.buklod_points_ledger; canonical uuid;
begin
 select * into e from private.buklod_mentoring_extended_receipts_v1 where source_key=p_key and source_kind in ('daily_bible','devotional','abc_growth_lesson');
 if not found then return 'UNVERIFIED';end if;
 select * into l from public.buklod_points_ledger where id=e.source_id;
 if not found or l.user_id=e.mentor_id or l.direction<>'credit' or l.activity_type<>e.source_kind or l.points<=0 then return 'UNVERIFIED';end if;
 select * into a from private.buklod_mentoring_activity_attribution_v1 x where x.activity=e.source_kind and x.mentee_id=l.user_id and x.mentor_id=e.mentor_id
 and 'mentor_activity_share:'||x.activity||':'||x.mentee_id::text||':'||x.canonical_item=e.source_key;
 if not found or a.attribution_state<>'attributed' or a.bp<>e.bp or a.qmp<>e.qmp
 or (a.activity in ('daily_bible','devotional') and l.source_id is distinct from a.source_id)
 or (a.activity='abc_growth_lesson' and a.source_ledger_id is distinct from l.id)
 then return 'UNVERIFIED';end if;
 canonical:=private.buklod_mentoring_share_source_credit_v1(a.activity,a.mentee_id,a.canonical_item);
 if canonical is distinct from l.id or l.claim_state='voided' then return 'INVALID';end if;
 return 'VALID';
end; $source$;
revoke all on function private.buklod_mentoring_share_reversal_source_v1(text) from public,anon,authenticated,service_role;
-- Bounded cursor over credited shares; never filters all history in one RPC.
-- A page may contain valid entries; the caller continues via next_cursor.
create function public.buklod_admin_mentoring_share_reversal_page_v1(p_after text default null,p_limit integer default 20)
returns jsonb language plpgsql stable security definer set search_path='' as $page$
declare actor uuid:=auth.uid(); lim int:=greatest(1,least(coalesce(p_limit,20),25)); result jsonb;
begin
 if actor is null or not coalesce(public.buklod_is_system_admin(),false) then raise exception 'System Admin required' using errcode='42501';end if;
 with bounded as materialized (
  select e.source_key,e.bp_ledger_id,e.source_kind,e.mentor_id,e.source_id,e.bp,e.qmp
  from private.buklod_mentoring_extended_receipts_v1 e where e.source_kind in ('daily_bible','devotional','abc_growth_lesson')
   and (p_after is null or e.source_key>p_after) order by e.source_key limit lim+1
 ), page as materialized (select * from bounded order by source_key limit lim),
 visible as (
  select p.source_key,p.bp_ledger_id award_id,p.source_kind,p.bp,p.qmp,
   coalesce(r.disposition,private.buklod_mentoring_share_reversal_source_v1(p.source_key)) status
   from page p left join private.buklod_mentoring_share_reversal_receipts_v1 r using(source_key)
   where p.mentor_id<>actor and not exists(select 1 from public.buklod_points_ledger l where l.id=p.source_id and l.user_id=actor)
 )
 select jsonb_build_object('operator_enabled',exists(select 1 from private.buklod_mentoring_finance_operator_cutover_v1 where singleton and enabled),
 'awards',coalesce((select jsonb_agg(to_jsonb(v) order by v.source_key) from visible v),'[]'::jsonb),
 'next_cursor',case when (select count(*) from bounded)>lim then (select max(source_key) from page) else null end) into result;
 return result;
end; $page$;
create function public.buklod_admin_apply_mentoring_share_reversal_v1(p_award uuid,p_note text,p_confirmed boolean)
returns text language plpgsql volatile security definer set search_path='' as $apply$
declare actor uuid:=auth.uid(); active boolean; e private.buklod_mentoring_extended_receipts_v1; a private.buklod_mentoring_activity_attribution_v1;
 learner public.buklod_points_ledger; prior private.buklod_mentoring_share_reversal_receipts_v1;
 evidence record; p_status text; bp_status text; before_available bigint; after_available bigint; debit_id uuid; outcome text;
begin
 if actor is null or not coalesce(public.buklod_is_system_admin(),false) then raise exception 'System Admin required' using errcode='42501';end if;
 if p_confirmed is distinct from true then return 'CONFIRMATION_REQUIRED';end if;
 if length(trim(coalesce(p_note,''))) not between 10 and 500 then return 'REVIEW_NOTE_REQUIRED';end if;
 select enabled into active from private.buklod_mentoring_finance_operator_cutover_v1 where singleton for share;
 if active is distinct from true then return 'DISABLED';end if;
 select * into e from private.buklod_mentoring_extended_receipts_v1 where bp_ledger_id=p_award and source_kind in ('daily_bible','devotional','abc_growth_lesson');
 if not found or actor=e.mentor_id then return 'AWARD_NOT_LINKED';end if;
 select * into learner from public.buklod_points_ledger where id=e.source_id;
 if not found or actor=learner.user_id then return 'AWARD_NOT_LINKED';end if;
 select * into a from private.buklod_mentoring_activity_attribution_v1 x where x.activity=e.source_kind and x.mentee_id=learner.user_id and x.mentor_id=e.mentor_id
 and 'mentor_activity_share:'||x.activity||':'||x.mentee_id::text||':'||x.canonical_item=e.source_key;
 if not found then return 'AWARD_NOT_LINKED';end if;
 -- Lock existing exact canonical source before attribution/mentor lock;
 -- source approval writes can run the attribution trigger.
 if a.activity='daily_bible' then
  perform 1 from public.daily_bible_submissions where id=a.source_id for update;
 elsif a.activity='devotional' then
  perform 1 from public.devotional_reward_submissions where id=a.source_id for update;
 else
  perform 1 from public.buklod_abc_growth_progress where user_id=a.mentee_id and lesson_id=a.canonical_item for update;
 end if;
 perform 1 from private.buklod_mentoring_activity_attribution_v1 x where x.activity=a.activity and x.mentee_id=a.mentee_id and x.canonical_item=a.canonical_item for update;
 perform pg_advisory_xact_lock(hashtextextended('buklod:mentor-reward:'||e.mentor_id::text,0));
 perform 1 from public.buklod_points_ledger where id=e.source_id for update;
 select * into prior from private.buklod_mentoring_share_reversal_receipts_v1 where source_key=e.source_key;
 if found then return case when prior.disposition in ('PENDING_VOIDED','CLAIMED_DEBIT') then 'ALREADY_REVERSED' else 'FINANCE_REVIEW_PENDING' end;end if;
 if private.buklod_mentoring_share_reversal_source_v1(e.source_key)<>'INVALID' then return 'SOURCE_NOT_CONFIRMED_INVALID';end if;
 -- Keep exact invalidation evidence in the existing review registry. This is
 -- an audited operator decision, not a fabricated mentoring-session case.
 insert into private.buklod_mentoring_reward_review_v1(source_key,source_kind,reason) values(e.source_key,e.source_kind,'SOURCE_INVALIDATED_OR_REPLACED')
 on conflict(source_key) do update set last_seen_at=clock_timestamp();
 select * into strict evidence from private.buklod_mentoring_reward_reversal_evidence_v1(e.source_key);
 if evidence.evidence_state='CLOSED_PERIOD_REVIEW' then outcome:='CLOSED_PERIOD_REVIEW';
 elsif evidence.evidence_state<>'OPEN_PERIOD_RECEIPT_VERIFIED' then return evidence.evidence_state;
 else
  select status into p_status from private.buklod_community_settlement_periods where id=evidence.period_id for update;
  if p_status is distinct from 'OPEN' then outcome:='CLOSED_PERIOD_REVIEW';
  else
   select claim_state into bp_status from public.buklod_points_ledger where id=evidence.bp_ledger_id for update;
   if bp_status is null or bp_status not in ('pending','claimed') then return 'BP_CLAIM_STATE_REVIEW';end if;
   perform 1 from private.buklod_community_qmp_events where id=evidence.qmp_event_id for update;
   perform 1 from private.buklod_community_qmp_accounts where user_id=evidence.recipient_id and settlement_period_id=evidence.period_id for update;
   select * into strict evidence from private.buklod_mentoring_reward_reversal_evidence_v1(e.source_key);
   if evidence.evidence_state<>'OPEN_PERIOD_RECEIPT_VERIFIED' then return evidence.evidence_state;end if;
   if bp_status='pending' then
    update public.buklod_points_ledger set claim_state='voided' where id=evidence.bp_ledger_id and user_id=e.mentor_id and direction='credit' and claim_state='pending';
    if not found then raise exception 'Pending BP receipt changed during reversal';end if;
    outcome:='PENDING_VOIDED';
   else
    select available_points into before_available from public.buklod_user_points_balances where user_id=e.mentor_id for update;
    if before_available is null or before_available<evidence.bp then outcome:='SPENT_BP_REVIEW';
    else
     insert into public.buklod_points_ledger(user_id,direction,points,activity_type,source_key,source_id,description,awarded_by)
     values(e.mentor_id,'debit',evidence.bp,'mentoring_reward_reversal','mentor_reversal:'||evidence.bp_ledger_id::text,evidence.source_id,'Audited Mentoring share reversal',actor) returning id into debit_id;
     select available_points into after_available from public.buklod_user_points_balances where user_id=e.mentor_id;
     if after_available is distinct from before_available-evidence.bp then raise exception 'Canonical BP debit not applied exactly';end if;
     outcome:='CLAIMED_DEBIT';
    end if;
   end if;
   if outcome in ('PENDING_VOIDED','CLAIMED_DEBIT') then
    update private.buklod_community_qmp_events set state='REVERSED',qualification_state='DISQUALIFIED' where id=evidence.qmp_event_id and state='QUALIFIED' and qualification_state='QUALIFIED';
    if not found then raise exception 'QMP award changed during reversal';end if;
    update private.buklod_community_qmp_accounts set qualified_qmp=qualified_qmp-evidence.qmp,reversed_qmp=reversed_qmp+evidence.qmp,updated_at=clock_timestamp()
    where user_id=e.mentor_id and settlement_period_id=evidence.period_id and qualified_qmp>=evidence.qmp;
    if not found then raise exception 'QMP account was not adjusted exactly';end if;
   end if;
  end if;
 end if;
 insert into private.buklod_mentoring_share_reversal_receipts_v1(source_key,actor_id,original_bp_ledger_id,qmp_event_id,settlement_period_id,debit_bp_ledger_id,bp,qmp,disposition,review_note)
 values(e.source_key,actor,evidence.bp_ledger_id,evidence.qmp_event_id,evidence.period_id,debit_id,evidence.bp,evidence.qmp,outcome,trim(p_note));
 return case when outcome in ('PENDING_VOIDED','CLAIMED_DEBIT') then 'REVERSED' else outcome end;
end; $apply$;
revoke all on function public.buklod_admin_mentoring_share_reversal_page_v1(text,integer),public.buklod_admin_apply_mentoring_share_reversal_v1(uuid,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.buklod_admin_mentoring_share_reversal_page_v1(text,integer),public.buklod_admin_apply_mentoring_share_reversal_v1(uuid,text,boolean) to authenticated;
commit;
