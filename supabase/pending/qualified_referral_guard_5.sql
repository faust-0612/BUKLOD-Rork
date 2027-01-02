-- DEV review only. Internal projections, never a cash entitlement, a change to
-- the existing qualification threshold, or a replacement for settlement checks.
-- The operator must supply the actual approved opening. NULL fails closed.
-- No job, end-user RPC, grants on member data, writes, backfill or payout.
-- Keep private schema usage closed. Expose only the two service-role routines
-- and publish their restrictive ACLs atomically with their definitions.
begin;
create function public.buklod_referral_review_5_v1(p_referral uuid,p_opened_at timestamptz)
returns table(referrer_person uuid, referred_person uuid, qualified_day date,
              review_key text, proposed_centavos integer, payment_enabled boolean,
              prior_reward_review_required boolean)
language sql stable security definer set search_path='' set statement_timeout='3s' as $$
 with pair as (
   select r.referrer_person_id,r.referred_person_id,child.current_user_id as member_id,
          -- A legacy pending timestamp defaults to now() even before qualification.
          -- Surface the reservation for reconciliation. Never authorize a second award.
          (r.pending_reward_at is not null or r.one_time_reward_centavos>0) as prior_reward,
          greatest(r.relationship_locked_at,r.created_at,g.created_at,u.created_at) as start_time
   from private.buklod_pf_referrals r
   join private.buklod_pf_persons parent on parent.person_id=r.referrer_person_id
   join private.buklod_pf_persons child on child.person_id=r.referred_person_id
   join public.buklod_referrals g on g.referrer_id=parent.current_user_id and g.referred_id=child.current_user_id
   join public.profiles account on account.id=child.current_user_id
   join public.profiles sponsor on sponsor.id=parent.current_user_id
   join auth.users u on u.id=child.current_user_id
   where r.referral_id=p_referral and isfinite(p_opened_at) and p_opened_at<=statement_timestamp()
     and u.created_at>=p_opened_at and child.first_seen_at between p_opened_at and statement_timestamp()
     and r.relationship_locked_at>=u.created_at and g.created_at>=u.created_at
     and r.relationship_locked_at<=statement_timestamp() and g.created_at<=statement_timestamp()
     and r.status in ('PENDING','QUALIFYING','QUALIFIED') and g.status in ('pending','qualified')
     and r.reward_withdrawable_at is null
     and parent.person_id<>child.person_id and parent.current_user_id<>child.current_user_id
     and parent.risk_status='CLEAR' and child.risk_status='CLEAR' and child.recreation_count=0
     and account.is_verified is true and account.is_active is true and account.user_deactivated_at is null
     and sponsor.is_active is true and sponsor.user_deactivated_at is null
     and exists(select from private.buklod_pf_identity_signals i
                where i.person_id=child.person_id and i.confidence='STRONG'
                  and i.signal_type in ('MOBILE','AUTH_EMAIL','LOGIN_IDENTIFIER'))
     and not exists(select from private.buklod_pf_persons other
                    where other.current_user_id=child.current_user_id and other.person_id<>child.person_id)
     and not exists(select from private.buklod_pf_cash_ledger paid
                    where paid.referral_id=r.referral_id and paid.entry_type='REFERRAL_ONE_TIME_REWARD')
 ), distinct_sources as (
   -- Same source, including a replay across midnight, can only count once.
   select coalesce(l.source_id::text,nullif(btrim(l.source_key),'')) source,
          min(l.created_at) first_credit
   from pair p join public.buklod_points_ledger l on l.user_id=p.member_id
   where l.created_at<=statement_timestamp() and l.direction='credit' and l.points>0
     and l.claim_state in ('pending','claimed')
     and l.activity_type in ('daily_bible','devotional','abc_growth_lesson','formation_lesson',
        'saliksik_discover','saliksik_investigate','saliksik_master','kl_episode_completion',
        'bible_quiz_easy','bible_quiz_medium','bible_quiz_hard',
        'r36_publish_wall','r36_engager_comment','r36_engager_reply')
     and not exists(select from public.buklod_points_ledger rev where rev.user_id=l.user_id
       and rev.direction='debit' and (rev.source_id=l.id or rev.source_id=l.source_id or rev.source_key=l.source_key))
   group by 1
 ), third_day as (
   select distinct (ds.first_credit at time zone 'Asia/Manila')::date as d
   from distinct_sources ds cross join pair p where ds.source is not null and ds.first_credit>=p.start_time
   order by 1 offset 2 limit 1
 )
 select p.referrer_person_id,p.referred_person_id,t.d,
        'qualified-referral-v1/'||p.referred_person_id::text,500,false,p.prior_reward
 from pair p cross join third_day t
$$;
revoke all on function public.buklod_referral_review_5_v1(uuid,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.buklod_referral_review_5_v1(uuid,timestamptz) to service_role;

-- Separate private weekly ranking. A qualifying referral never depends on rank.
-- Call manually for review only, with a Monday in Manila. No public PII.
create function public.buklod_referral_week_5_v1(p_monday date,p_opened_at timestamptz)
returns table(referrer_person uuid, qualified_members bigint, place bigint)
language sql stable security definer set search_path='' set statement_timeout='5s' as $$
 with candidates as (
   select distinct r.referral_id
   from private.buklod_pf_referrals r
   join private.buklod_pf_persons p on p.person_id=r.referred_person_id
   join public.buklod_points_ledger l on l.user_id=p.current_user_id
   where extract(isodow from p_monday)=1 and isfinite(p_opened_at)
     and l.created_at>=p_opened_at and l.created_at>=p_monday::timestamp at time zone 'Asia/Manila'
     and l.created_at<(p_monday+7)::timestamp at time zone 'Asia/Manila'
     and l.direction='credit' and l.claim_state in ('pending','claimed')
 ), totals as (
   select q.referrer_person,count(distinct q.referred_person) n
   from candidates c cross join lateral public.buklod_referral_review_5_v1(c.referral_id,p_opened_at) q
   where q.qualified_day>=p_monday and q.qualified_day<p_monday+7 group by q.referrer_person
 )
 select t.referrer_person,t.n,dense_rank() over(order by t.n desc) from totals t
$$;
revoke all on function public.buklod_referral_week_5_v1(date,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.buklod_referral_week_5_v1(date,timestamptz) to service_role;
commit;
