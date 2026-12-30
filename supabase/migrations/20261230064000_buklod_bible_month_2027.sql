-- January Bible Month 2027. Read existing BP; publish and credit existing
-- externally funded reward wallet atomically. No financial switches changed.
create table private.buklod_bible_month_2027_results (
  singleton boolean primary key default true check (singleton),
  published_at timestamptz not null default now(),
  published_by uuid not null,
  awards jsonb not null check (jsonb_typeof(awards)='array'),
  leaderboard jsonb not null check (jsonb_typeof(leaderboard)='array')
);
alter table private.buklod_bible_month_2027_results enable row level security;
revoke all on private.buklod_bible_month_2027_results from public,anon,authenticated;

-- Date filter is index-friendly, uses Manila calendar boundaries and existing
-- server-awarded credit records, not client submissions or user input.
create function private.buklod_bible_month_2027_rankings()
returns table(user_id uuid, display_name text, total_bp bigint, active_days bigint,
 reading_bp bigint, reading_days bigint, word_bp bigint, word_days bigint,
 abaka_bp bigint, lesson_bp bigint, saliksik_bp bigint, last_credit timestamptz, place bigint)
language sql stable set search_path='' as $$
 with credits as (
  select l.user_id,l.points,l.created_at,
   case when l.activity_type in ('daily_bible','daily_bible_verification') then 'reading'
        when l.activity_type='devotional' then 'word'
        when l.activity_type='abc_growth_lesson' then 'abaka'
        when l.activity_type='formation_lesson' then 'lesson'
        when l.activity_type in ('saliksik_discover','saliksik_investigate','saliksik_master','saliksik_series') then 'saliksik'
   end as category
  from public.buklod_points_ledger l
  where l.created_at >= timestamptz '2027-01-01 00:00:00+08'
    and l.created_at < timestamptz '2027-02-01 00:00:00+08'
    and l.created_at <= now()
    and l.direction='credit' and l.points>0
    and l.claim_state in ('pending','claimed')
    and l.activity_type in ('daily_bible','daily_bible_verification','devotional',
      'abc_growth_lesson','formation_lesson','saliksik_discover','saliksik_investigate','saliksik_master','saliksik_series')
 ), scored as (
  select c.user_id, sum(c.points) total_bp,
   count(distinct (c.created_at at time zone 'Asia/Manila')::date) active_days,
   coalesce(sum(c.points) filter(where category='reading'),0) reading_bp,
   count(distinct (c.created_at at time zone 'Asia/Manila')::date) filter(where category='reading') reading_days,
   coalesce(sum(c.points) filter(where category='word'),0) word_bp,
   count(distinct (c.created_at at time zone 'Asia/Manila')::date) filter(where category='word') word_days,
   coalesce(sum(c.points) filter(where category='abaka'),0) abaka_bp,
   coalesce(sum(c.points) filter(where category='lesson'),0) lesson_bp,
   coalesce(sum(c.points) filter(where category='saliksik'),0) saliksik_bp,
   max(c.created_at) last_credit
  from credits c group by c.user_id
 ), eligible as (
  select s.user_id,coalesce(nullif(trim(pc.full_name),''),'BUKLOD member') display_name,
    s.total_bp,s.active_days,s.reading_bp,s.reading_days,s.word_bp,s.word_days,
    s.abaka_bp,s.lesson_bp,s.saliksik_bp,s.last_credit
  from scored s join public.profiles p on p.id=s.user_id
  left join public.public_profile_cards pc on pc.id=s.user_id
  where p.is_active is true and p.user_deactivated_at is null
    and p.role::text <> 'system_admin'
    and not public.buklod_is_official_system_admin(s.user_id)
 )
 select e.*,row_number() over (order by e.total_bp desc,e.active_days desc,e.last_credit,e.user_id) place
 from eligible e;
$$;
revoke all on function private.buklod_bible_month_2027_rankings() from public,anon,authenticated;

-- One fixed slot per award. A member can earn multiple distinct awards;
-- no positive qualifying score means that award remains vacant.
create function private.buklod_bible_month_2027_awards()
returns table(award_code text,award_label text,award_order integer,user_id uuid,
 display_name text,score bigint,amount_centavos bigint)
language sql stable set search_path='' as $$
 with ranked as materialized (select * from private.buklod_bible_month_2027_rankings()),
 slots as (
  select * from (values ('champion','Champion',1,100000::bigint),
   ('second','Second Place',2,70000::bigint),('third','Third Place',3,40000::bigint),
   ('reader','Most Faithful Bible Reader',4,20000::bigint),
   ('saliksik','Most Outstanding SALIKSIK Participant',5,20000::bigint),
   ('word','Most Consistent Word Participant',6,20000::bigint),
   ('abaka','Most Active ABAKA Participant',7,20000::bigint),
   ('lesson','Most Outstanding BUKLOD Lesson Learner',8,20000::bigint))
   v(code,label,ord,amount)
 ), picks as (
  select s.*,r.user_id,r.display_name,r.total_bp,r.active_days,r.last_credit,
   case s.code when 'reader' then r.reading_days
    when 'word' then r.word_days when 'abaka' then r.abaka_bp
    when 'lesson' then r.lesson_bp when 'saliksik' then r.saliksik_bp
    else r.total_bp end as score,
   case s.code when 'reader' then r.reading_bp when 'word' then r.word_bp else r.total_bp end as secondary
  from slots s cross join ranked r
  where (s.ord<=3 and r.place=s.ord) or s.ord>3
 ), best as (
  select *,row_number() over(partition by code order by score desc,secondary desc,active_days desc,last_credit,user_id) pick
  from picks where score>0
 )
 select code,label,ord,user_id,display_name,score,amount from best where pick=1 order by ord;
$$;
revoke all on function private.buklod_bible_month_2027_awards() from public,anon,authenticated;

-- The API only returns public display names, standings, and the caller's own prize.
-- No GCash account number, cash balance, receipt or private transfer identifier.
create function public.get_my_buklod_bible_month_2027_v1()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 v_actor uuid:=auth.uid(); v_result private.buklod_bible_month_2027_results%rowtype;
 v_board jsonb; v_awards jsonb; v_mine bigint:=0; v_rank bigint; v_own_bp bigint:=0; v_admin boolean;
begin
 if v_actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
 v_admin:=public.buklod_is_system_admin();
 select * into v_result from private.buklod_bible_month_2027_results where singleton;
 if found then
   select coalesce(jsonb_agg(a-'user_id' order by (a->>'award_order')::int),'[]'::jsonb),
    coalesce(sum((a->>'amount_centavos')::bigint) filter(where a->>'user_id'=v_actor::text),0)
   into v_awards,v_mine from jsonb_array_elements(v_result.awards) a;
   return jsonb_build_object('phase','published','published_at',v_result.published_at,
    'leaderboard',v_result.leaderboard,'awards',v_awards,'my_prize_centavos',v_mine);
 end if;
 with rankings as materialized (select * from private.buklod_bible_month_2027_rankings())
 select coalesce(jsonb_agg(jsonb_build_object('place',place,'display_name',display_name,'total_bp',total_bp)
   order by place) filter(where place<=20),'[]'::jsonb),
   max(place) filter(where user_id=v_actor),coalesce(max(total_bp) filter(where user_id=v_actor),0)
 into v_board,v_rank,v_own_bp from rankings;
 if v_admin and now()>=timestamptz '2027-02-01 00:00:00+08' then
  select coalesce(jsonb_agg(to_jsonb(a)-'user_id' order by a.award_order),'[]'::jsonb)
  into v_awards from private.buklod_bible_month_2027_awards() a;
 end if;
 return jsonb_build_object('phase',case when now()<timestamptz '2027-01-01 00:00:00+08' then 'upcoming'
   when now()<timestamptz '2027-02-01 00:00:00+08' then 'open' else 'awaiting_announcement' end,
   'leaderboard',v_board,'my_rank',v_rank,'my_bp',v_own_bp,'my_prize_centavos',0,
   'awards',coalesce(v_awards,'[]'::jsonb));
end; $$;
revoke all on function public.get_my_buklod_bible_month_2027_v1() from public,anon;
grant execute on function public.get_my_buklod_bible_month_2027_v1() to authenticated;

-- Publish only once, after Jan 31 closes. All cash grants route through the
-- existing System Admin verified funding RPC and canonical withdrawal ledger.
-- The snapshot, debit(s) and credits commit together or all roll back.
create function public.admin_publish_buklod_bible_month_2027_v1(p_budget_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_actor uuid:=auth.uid(); v_cfg private.buklod_pf_config%rowtype;
 v_awards jsonb; v_board jsonb; v_total bigint; v_min bigint; v_a record;
begin
 if v_actor is null or not public.buklod_is_system_admin() then
  raise exception 'System Admin only' using errcode='42501';
 end if;
 if now()<timestamptz '2027-02-01 00:00:00+08' then raise exception 'January event has not closed'; end if;
 perform pg_advisory_xact_lock(20270131,2027);
 if exists(select 1 from private.buklod_bible_month_2027_results where singleton) then
  return jsonb_build_object('published',true,'idempotent_replay',true);
 end if;
 select * into v_cfg from private.buklod_pf_config where singleton for share;
 if not coalesce(v_cfg.economics_enabled and v_cfg.withdrawal_enabled and v_cfg.payout_processing_enabled,false)
  or not exists(select 1 from private.buklod_pf_admin_reward_controls where singleton and enabled) then
  raise exception 'Existing funded reward and withdrawal controls must be enabled before announcement';
 end if;
 select coalesce(jsonb_agg(to_jsonb(a) order by a.award_order),'[]'::jsonb),
  coalesce(sum(a.amount_centavos),0),
  (select coalesce(jsonb_agg(jsonb_build_object('place',r.place,'display_name',r.display_name,
    'total_bp',r.total_bp) order by r.place),'[]'::jsonb)
   from (select * from private.buklod_bible_month_2027_rankings() order by place limit 20) r)
 into v_awards,v_total,v_board from private.buklod_bible_month_2027_awards() a;
 if v_total>310000 then raise exception 'Prize budget exceeded'; end if;
 -- Do not announce a cash prize a winner cannot withdraw because of the
 -- existing minimum. Aggregate multiple awards for the same member.
 select min(total) into v_min from (
  select sum((a->>'amount_centavos')::bigint) total from jsonb_array_elements(v_awards) a
   group by a->>'user_id') grouped;
 if coalesce(v_min,0)<v_cfg.minimum_withdrawal_centavos and v_total>0 then
  raise exception 'At least one prize is below the existing withdrawal minimum; resolve it before announcement';
 end if;
 if v_total>0 and not exists(select 1 from private.buklod_pf_admin_reward_budgets
    where id=p_budget_id and status='VERIFIED_BY_ADMIN' and remaining_centavos>=v_total) then
  raise exception 'Verified external prize funding is insufficient';
 end if;
 -- Consistent per-user order prevents concurrent funding grants from being
 -- double-counted; the canonical grant also locks the financial person.
 for v_a in select * from jsonb_to_recordset(v_awards) as a(
  award_code text,award_label text,award_order int,user_id uuid,amount_centavos bigint)
  order by a.user_id,a.award_order
 loop
  perform public.admin_transfer_buklod_pf_funded_reward_v1(
   p_budget_id,v_a.user_id,v_a.amount_centavos,
   'bible-month-2027:'||v_a.award_code,'BUKLOD Bible Month 2027: '||v_a.award_label);
 end loop;
 insert into private.buklod_bible_month_2027_results(published_by,awards,leaderboard)
 values(v_actor,v_awards,v_board);
 insert into public.notifications(user_id,title,body,kind,data)
 select distinct (a->>'user_id')::uuid,'BUKLOD Bible Month winner!',
  'Your official prize is available through the existing GCash withdrawal process. Open the event to claim.',
  'bible_month_winner',jsonb_build_object('route','/faith/bible-month')
 from jsonb_array_elements(v_awards) a;
 return jsonb_build_object('published',true,'awards',jsonb_array_length(v_awards),'total_centavos',v_total);
end; $$;
revoke all on function public.admin_publish_buklod_bible_month_2027_v1(uuid) from public,anon;
grant execute on function public.admin_publish_buklod_bible_month_2027_v1(uuid) to authenticated;
notify pgrst,'reload schema';
