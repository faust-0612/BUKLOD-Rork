-- Free MZB Anniversary smartphone giveaway. Additive; no cash, points,
-- payment, media, recurring jobs, or advertising changes.
create table private.mzb_anniversary_2027_control (
 singleton boolean primary key default true check(singleton),
 sponsor text not null check(length(trim(sponsor)) between 2 and 120),
 prize text not null check(length(trim(prize)) between 3 and 180),
 authorization_reference text not null check(length(trim(authorization_reference)) between 8 and 240),
 qualification_start timestamptz not null check(qualification_start>=timestamptz '2026-12-30 00:00:00+08'),
 activated_at timestamptz not null default now(),
 activated_by uuid not null
);
create table private.mzb_anniversary_2027_participants (
 user_id uuid primary key,
 joined_at timestamptz not null default now()
);
-- Only a number, canonical credit ID and ownership are stored. No duplication
-- of points, activity content, or address data for entrants. One credit/slot.
create table private.mzb_anniversary_2027_slots (
 slot_no bigint generated always as identity primary key,
 credit_id uuid not null unique,
 user_id uuid not null,
 final_valid boolean not null default false
);
create index mzb_anniversary_2027_slots_owner_idx on private.mzb_anniversary_2027_slots(user_id,slot_no desc);
create table private.mzb_anniversary_2027_result (
 singleton boolean primary key default true check(singleton),
 winner_user_id uuid not null,
 winner_slot bigint not null,
 winner_display_name text not null,
 eligible_count bigint not null check(eligible_count>0),
 draw_seed uuid not null,
 pool_sha256 text not null,
 drawn_at timestamptz not null default now(),
 drawn_by uuid not null,
 claim_name text,
 claim_phone text,
 claim_address text,
 claimed_at timestamptz
);
alter table private.mzb_anniversary_2027_control enable row level security;
alter table private.mzb_anniversary_2027_participants enable row level security;
alter table private.mzb_anniversary_2027_slots enable row level security;
alter table private.mzb_anniversary_2027_result enable row level security;
revoke all on private.mzb_anniversary_2027_control,private.mzb_anniversary_2027_participants,
 private.mzb_anniversary_2027_slots,private.mzb_anniversary_2027_result from public,anon,authenticated;
revoke all on sequence private.mzb_anniversary_2027_slots_slot_no_seq from public,anon,authenticated;

-- An authenticated active account plus server-awarded credit is the
-- qualification. No new identity documents or user-supplied evidence.
create function private.mzb_anniversary_2027_eligible_user(p_user uuid)
returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from public.profiles p where p.id=p_user and p.is_active is true
  and p.user_deactivated_at is null and p.role::text<>'system_admin'
  and not public.buklod_is_official_system_admin(p.id));
$$;
revoke all on function private.mzb_anniversary_2027_eligible_user(uuid) from public,anon,authenticated;

-- Only primary, legitimate existing activity credits; never points spending,
-- referral, ad, login, reaction, chat, or secondary bonus credits. Exactly
-- five per Manila day at most. Earliest valid credits get that day's slots.
create function private.mzb_anniversary_2027_eligible_credits(p_user uuid)
returns table(credit_id uuid,user_id uuid,created_at timestamptz)
language sql stable set search_path='' as $$
 with eligible_participants as materialized (
  select p.user_id from private.mzb_anniversary_2027_participants p
  where (p_user is null or p.user_id=p_user) and private.mzb_anniversary_2027_eligible_user(p.user_id)
 ), qualified as (
  select l.id credit_id,l.user_id,l.created_at,
   row_number() over(partition by l.user_id,(l.created_at at time zone 'Asia/Manila')::date
       order by l.created_at,l.id) day_number
  from public.buklod_points_ledger l
  join eligible_participants p on p.user_id=l.user_id
  cross join private.mzb_anniversary_2027_control c
  where c.singleton and (p_user is null or l.user_id=p_user)
    and l.created_at>=c.qualification_start and l.created_at<timestamptz '2027-06-12 00:00:00+08'
    and l.created_at<=now() and l.direction='credit' and l.points>0
    and l.claim_state in ('pending','claimed')
    and l.activity_type in ('daily_bible','devotional','abc_growth_lesson','formation_lesson',
     'saliksik_discover','saliksik_investigate','saliksik_master','kl_episode_completion',
     'bible_quiz_easy','bible_quiz_medium','bible_quiz_hard',
     'r36_publish_wall','r36_engager_comment','r36_engager_reply')
 )
 select q.credit_id,q.user_id,q.created_at from qualified q where q.day_number<=5;
$$;
revoke all on function private.mzb_anniversary_2027_eligible_credits(uuid) from public,anon,authenticated;

-- Lazily materialize stable, numbered entries on the member's event screen.
-- The final draw reconciles all eligible credits, including unopened screens.
-- A revoked credit never transfers its slot number to another user.
create function private.mzb_anniversary_2027_sync_slots(p_user uuid)
returns void language sql volatile set search_path='' as $$
 insert into private.mzb_anniversary_2027_slots(credit_id,user_id)
 select e.credit_id,e.user_id from private.mzb_anniversary_2027_eligible_credits(p_user) e
 where not exists(select 1 from private.mzb_anniversary_2027_slots s where s.credit_id=e.credit_id)
 order by e.created_at,e.credit_id on conflict(credit_id) do nothing;
$$;
revoke all on function private.mzb_anniversary_2027_sync_slots(uuid) from public,anon,authenticated;

-- No campaign is active until the System Admin records real sponsor assurance,
-- exact prize, and the regulator's permit or documented applicability decision.
create function public.admin_activate_mzb_anniversary_2027_v1(
 p_sponsor text,p_prize text,p_authorization_reference text,p_qualification_start date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid(); v_start timestamptz;
begin
 if v_actor is null or not public.buklod_is_system_admin() then raise exception 'System Admin only' using errcode='42501'; end if;
 if p_qualification_start is null then raise exception 'Permit-covered qualification start required'; end if;
 v_start:=p_qualification_start::timestamp at time zone 'Asia/Manila';
 if v_start<timestamptz '2026-12-30 00:00:00+08' or v_start>now()
    or now()>=timestamptz '2027-06-12 00:00:00+08' then raise exception 'Invalid campaign dates'; end if;
 if length(trim(coalesce(p_sponsor,''))) not between 2 and 120
  or length(trim(coalesce(p_prize,''))) not between 3 and 180
  or length(trim(coalesce(p_authorization_reference,''))) not between 8 and 240 then
  raise exception 'Confirmed sponsor, exact prize and regulatory authorization reference required';
 end if;
 perform pg_advisory_xact_lock(20270612,2027);
 if exists(select 1 from private.mzb_anniversary_2027_control where singleton) then
  raise exception 'Campaign already activated; published mechanics cannot be silently changed';
 end if;
 insert into private.mzb_anniversary_2027_control(sponsor,prize,authorization_reference,qualification_start,activated_by)
 values(trim(p_sponsor),trim(p_prize),trim(p_authorization_reference),v_start,v_actor);
 return jsonb_build_object('activated',true);
end $$;
revoke all on function public.admin_activate_mzb_anniversary_2027_v1(text,text,text,date) from public,anon;
grant execute on function public.admin_activate_mzb_anniversary_2027_v1(text,text,text,date) to authenticated;

create function public.join_my_mzb_anniversary_2027_v1()
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid();
begin
 if v_actor is null or not private.mzb_anniversary_2027_eligible_user(v_actor) then raise exception 'Eligible active member required' using errcode='42501'; end if;
 perform pg_advisory_xact_lock_shared(20270612,2027);
 if now()>=timestamptz '2027-06-12 00:00:00+08'
  or not exists(select 1 from private.mzb_anniversary_2027_control where singleton) then
  raise exception 'Giveaway is not open for participation';
 end if;
 insert into private.mzb_anniversary_2027_participants(user_id) values(v_actor) on conflict(user_id) do nothing;
 perform private.mzb_anniversary_2027_sync_slots(v_actor);
 return jsonb_build_object('joined',true);
end $$;
revoke all on function public.join_my_mzb_anniversary_2027_v1() from public,anon;
grant execute on function public.join_my_mzb_anniversary_2027_v1() to authenticated;

-- One non-sensitive boolean lets Home hide the draft from ordinary members.
create function public.get_mzb_anniversary_2027_status_v1()
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(select 1 from private.mzb_anniversary_2027_control where singleton);
$$;
revoke all on function public.get_mzb_anniversary_2027_status_v1() from public,anon;
grant execute on function public.get_mzb_anniversary_2027_status_v1() to authenticated;

-- Returns own numbers only (bounded to 30 per page), public result and own
-- claim status. Fetching does not add networking to the Home screen.
create function public.get_my_mzb_anniversary_2027_v1(p_before_slot bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid(); v_ctl private.mzb_anniversary_2027_control%rowtype;
 v_result private.mzb_anniversary_2027_result%rowtype;
 v_joined boolean; v_total bigint:=0; v_slots jsonb:='[]'::jsonb; v_next bigint; v_phase text;
begin
 if v_actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
 perform pg_advisory_xact_lock_shared(20270612,2027);
 select * into v_ctl from private.mzb_anniversary_2027_control where singleton;
 if not found then return jsonb_build_object('phase','pending','joined',false,'eligible',private.mzb_anniversary_2027_eligible_user(v_actor),'slots','[]'::jsonb,'total_slots',0); end if;
 select exists(select 1 from private.mzb_anniversary_2027_participants where user_id=v_actor) into v_joined;
 select * into v_result from private.mzb_anniversary_2027_result where singleton;
 if found then
  v_phase:='drawn';
  select count(*) into v_total from private.mzb_anniversary_2027_slots s where s.user_id=v_actor and s.final_valid;
  select coalesce(jsonb_agg(s.slot_no::text order by s.slot_no desc),'[]'::jsonb),min(s.slot_no)
   into v_slots,v_next from (select slot_no from private.mzb_anniversary_2027_slots
    where user_id=v_actor and final_valid and (p_before_slot is null or slot_no<p_before_slot)
    order by slot_no desc limit 30) s;
 else
  v_phase:=case when now()<timestamptz '2027-06-12 00:00:00+08' then 'open' else 'closed' end;
  if v_joined then
   perform private.mzb_anniversary_2027_sync_slots(v_actor);
   with valid as materialized (
    select s.slot_no from private.mzb_anniversary_2027_slots s
    join private.mzb_anniversary_2027_eligible_credits(v_actor) e on e.credit_id=s.credit_id
    where s.user_id=v_actor
   ), page as (select slot_no from valid where p_before_slot is null or slot_no<p_before_slot order by slot_no desc limit 30)
   select (select count(*) from valid),coalesce(jsonb_agg(page.slot_no::text order by page.slot_no desc),'[]'::jsonb),min(page.slot_no)
    into v_total,v_slots,v_next from page;
  end if;
 end if;
 return jsonb_build_object('phase',v_phase,'joined',v_joined,'eligible',private.mzb_anniversary_2027_eligible_user(v_actor),
  'sponsor',v_ctl.sponsor,'prize',v_ctl.prize,'qualification_start',v_ctl.qualification_start,
  'authorization_reference',v_ctl.authorization_reference,
  'slots',v_slots,'total_slots',v_total,'next_before_slot',case when jsonb_array_length(v_slots)=30 then v_next::text else null end,
  'winner',case when v_phase='drawn' then jsonb_build_object('slot',v_result.winner_slot::text,
   'display_name',v_result.winner_display_name,'eligible_count',v_result.eligible_count,
   'drawn_at',v_result.drawn_at,'draw_seed',v_result.draw_seed,'pool_sha256',v_result.pool_sha256) else null end,
  'is_winner',coalesce(v_result.winner_user_id=v_actor,false),
  'claimed',coalesce(v_result.winner_user_id=v_actor and v_result.claimed_at is not null,false));
end $$;
revoke all on function public.get_my_mzb_anniversary_2027_v1(bigint) from public,anon;
grant execute on function public.get_my_mzb_anniversary_2027_v1(bigint) to authenticated;

-- One atomic draw, no admin-selected winner or reroll. Every valid slot
-- receives one SHA-256 random score using a server-generated UUID seed.
-- Freeze final eligibility and store pool count/hash and draw seed.
create function public.admin_draw_mzb_anniversary_2027_v1()
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid(); v_seed uuid; v_count bigint; v_hash text;
 v_slot bigint; v_winner uuid; v_name text;
begin
 if v_actor is null or not public.buklod_is_system_admin() then raise exception 'System Admin only' using errcode='42501'; end if;
 if now()<timestamptz '2027-06-12 00:00:00+08' then raise exception 'June 12 draw has not opened'; end if;
 perform pg_advisory_xact_lock(20270612,2027);
 if exists(select 1 from private.mzb_anniversary_2027_result where singleton) then return jsonb_build_object('drawn',true,'idempotent_replay',true); end if;
 if not exists(select 1 from private.mzb_anniversary_2027_control where singleton) then raise exception 'Giveaway not authorized'; end if;
 insert into private.mzb_anniversary_2027_slots(credit_id,user_id,final_valid)
 select e.credit_id,e.user_id,true from private.mzb_anniversary_2027_eligible_credits(null) e
 order by e.created_at,e.credit_id on conflict(credit_id) do update set final_valid=true;
 select count(*),encode(sha256(convert_to(string_agg(slot_no::text,',' order by slot_no),'UTF8')),'hex')
 into v_count,v_hash from private.mzb_anniversary_2027_slots where final_valid;
 if v_count=0 then raise exception 'No eligible slots'; end if;
 v_seed:=gen_random_uuid();
 select s.slot_no,s.user_id into v_slot,v_winner from private.mzb_anniversary_2027_slots s
 where s.final_valid order by sha256(convert_to(v_seed::text||':'||s.slot_no::text,'UTF8')),s.slot_no limit 1;
 select coalesce(nullif(trim(pc.full_name),''),'BUKLOD member') into v_name
 from public.profiles p left join public.public_profile_cards pc on pc.id=p.id where p.id=v_winner;
 insert into private.mzb_anniversary_2027_result(winner_user_id,winner_slot,winner_display_name,eligible_count,draw_seed,pool_sha256,drawn_by)
 values(v_winner,v_slot,coalesce(v_name,'BUKLOD member'),v_count,v_seed,v_hash,v_actor);
 insert into public.notifications(user_id,title,body,kind,data)
 values(v_winner,'MZB Anniversary Giveaway winner!','Your smartphone winning slot has been drawn. Open the giveaway to claim your prize.',
  'mzb_anniversary_winner',jsonb_build_object('route','/events/mzb-anniversary'));
 return jsonb_build_object('drawn',true,'winner_slot',v_slot::text,'eligible_count',v_count);
end $$;
revoke all on function public.admin_draw_mzb_anniversary_2027_v1() from public,anon;
grant execute on function public.admin_draw_mzb_anniversary_2027_v1() to authenticated;

-- Only the drawn winner can provide shipping details. No payment is taken.
-- First submission wins, retries are harmless; the admin uses the private
-- fulfillment view to coordinate shipment, not the public winner result.
create function public.claim_my_mzb_anniversary_2027_v1(p_name text,p_phone text,p_address text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid(); v_result private.mzb_anniversary_2027_result%rowtype;
begin
 if v_actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select * into v_result from private.mzb_anniversary_2027_result where singleton and winner_user_id=v_actor for update;
 if not found then raise exception 'Winner only' using errcode='42501'; end if;
 if v_result.claimed_at is not null then return jsonb_build_object('claimed',true,'idempotent_replay',true); end if;
 if length(trim(coalesce(p_name,''))) not between 2 and 120
  or length(trim(coalesce(p_phone,''))) not between 8 and 20
  or trim(coalesce(p_phone,''))!~'^\+?[0-9][0-9 ()-]*$'
  or length(trim(coalesce(p_address,''))) not between 12 and 500 then raise exception 'Valid recipient, contact and complete address required'; end if;
 update private.mzb_anniversary_2027_result set claim_name=trim(p_name),claim_phone=trim(p_phone),
  claim_address=trim(p_address),claimed_at=now() where singleton and winner_user_id=v_actor;
 return jsonb_build_object('claimed',true);
end $$;
revoke all on function public.claim_my_mzb_anniversary_2027_v1(text,text,text) from public,anon;
grant execute on function public.claim_my_mzb_anniversary_2027_v1(text,text,text) to authenticated;

create function public.admin_get_mzb_anniversary_2027_claim_v1()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_actor uuid:=auth.uid(); v_claim jsonb;
begin
 if v_actor is null or not public.buklod_is_system_admin() then raise exception 'System Admin only' using errcode='42501'; end if;
 select jsonb_build_object('claimed_at',claimed_at,'name',claim_name,'phone',claim_phone,'address',claim_address)
 into v_claim from private.mzb_anniversary_2027_result where singleton and claimed_at is not null;
 return coalesce(v_claim,'{}'::jsonb);
end $$;
revoke all on function public.admin_get_mzb_anniversary_2027_claim_v1() from public,anon;
grant execute on function public.admin_get_mzb_anniversary_2027_claim_v1() to authenticated;
notify pgrst,'reload schema';
