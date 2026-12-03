-- REVIEW CANDIDATE ONLY. Do not apply to shared production before isolated SQL and call-path tests.
-- Use the normal migration workflow to generate a migration from this reconciled candidate.
begin;
create schema if not exists connect_safety;
revoke all on schema connect_safety from public, anon, authenticated;
create table if not exists connect_safety.blocks (
  owner_id uuid not null references auth.users(id) on delete cascade,
  peer_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(owner_id,peer_id), check(owner_id<>peer_id)
);
create index if not exists connect_safety_blocks_peer_idx on connect_safety.blocks(peer_id,owner_id);
alter table connect_safety.blocks enable row level security;
revoke all on connect_safety.blocks from public, anon, authenticated;
create or replace function connect_safety.lock_pair(a uuid,b uuid) returns void
language sql set search_path='' as $$
 select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(least(a,b)::text||':'||greatest(a,b)::text,0));
$$;
revoke all on function connect_safety.lock_pair(uuid,uuid) from public, anon, authenticated;
create or replace function connect_safety.pair_blocked(a uuid,b uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from connect_safety.blocks s where (s.owner_id=a and s.peer_id=b) or (s.owner_id=b and s.peer_id=a));
$$;
revoke all on function connect_safety.pair_blocked(uuid,uuid) from public, anon, authenticated;
create or replace function public.buklod_connect_block_state_v1(p_peer uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or p_peer is null or p_peer=u then raise exception 'Invalid safety request' using errcode='42501'; end if;
 return jsonb_build_object('blocked_by_me',exists(select 1 from connect_safety.blocks where owner_id=u and peer_id=p_peer),'contact_allowed',not connect_safety.pair_blocked(u,p_peer));
end; $$;
revoke all on function public.buklod_connect_block_state_v1(uuid) from public, anon, authenticated;
grant execute on function public.buklod_connect_block_state_v1(uuid) to authenticated;
create or replace function public.buklod_connect_set_block_v1(p_peer uuid,p_block boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or p_peer is null or p_peer=u or p_block is null then raise exception 'Invalid safety request' using errcode='42501'; end if;
 perform connect_safety.lock_pair(u,p_peer);
 if p_block then
  insert into connect_safety.blocks(owner_id,peer_id) values(u,p_peer) on conflict do nothing;
 else
  delete from connect_safety.blocks where owner_id=u and peer_id=p_peer;
 end if;
 return public.buklod_connect_block_state_v1(p_peer);
end; $$;
revoke all on function public.buklod_connect_set_block_v1(uuid,boolean) from public, anon, authenticated;
grant execute on function public.buklod_connect_set_block_v1(uuid,boolean) to authenticated;
-- Protect modern and legacy direct messages, including retries from older clients.
-- Preserve existing RLS and historical messages; group rooms are not deleted.
create or replace function connect_safety.guard_direct_message() returns trigger
language plpgsql security definer set search_path='' as $$
declare a uuid; b uuid;
begin
 if tg_table_name='buklod_connect_direct_messages' then
  select user_one,user_two into a,b from public.buklod_connect_direct_threads where id=new.thread_id;
 elsif tg_table_name='direct_messages' then
  select user_low,user_high into a,b from public.direct_conversations where id=new.conversation_id;
 else raise exception 'Invalid safety trigger'; end if;
 if a is null or b is null or new.sender_id is null or new.sender_id not in (a,b) then raise exception 'Conversation unavailable' using errcode='42501'; end if;
 perform connect_safety.lock_pair(a,b);
 if connect_safety.pair_blocked(a,b) then raise exception 'Direct messaging is unavailable for this conversation' using errcode='42501'; end if;
 return new;
end; $$;
revoke all on function connect_safety.guard_direct_message() from public, anon, authenticated;
create trigger connect_safety_direct_insert before insert on public.buklod_connect_direct_messages for each row execute function connect_safety.guard_direct_message();
create trigger connect_safety_legacy_insert before insert on public.direct_messages for each row execute function connect_safety.guard_direct_message();
-- Separate reports so existing wall moderation types and RPCs stay unchanged.
create table if not exists connect_safety.reports (
 id uuid primary key default gen_random_uuid(),
 reporter_id uuid references auth.users(id) on delete set null,
 entity_type text not null check(entity_type in ('connect_direct_message','connect_scope_message','connect_user')),
 entity_id uuid not null,
 reason text not null check(reason in ('spam','harassment','privacy','misinformation','inappropriate','other')),
 details text check(length(details)<=2000),
 snippet text check(length(snippet)<=500),
 status text not null default 'open' check(status in ('open','actioned')),
 resolution text, reviewed_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), reviewed_at timestamptz,
 unique(reporter_id,entity_type,entity_id)
);
alter table connect_safety.reports enable row level security;
revoke all on connect_safety.reports from public, anon, authenticated;
create or replace function public.buklod_connect_report_v1(p_entity_type text,p_entity_id uuid,p_reason text,p_details text default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); v_sender uuid; v_context uuid; v_snippet text; v_id uuid;
begin
 if u is null or p_entity_id is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_reason is null or p_reason not in ('spam','harassment','privacy','misinformation','inappropriate','other') or length(coalesce(p_details,''))>2000 then raise exception 'Invalid report'; end if;
 if p_entity_type='connect_direct_message' then
  select sender_id,thread_id,left(body,500) into v_sender,v_context,v_snippet from public.buklod_connect_direct_messages where id=p_entity_id and deleted_at is null;
  if v_context is null or not public.buklod_connect_is_direct_participant(v_context) then raise exception 'Content unavailable' using errcode='42501'; end if;
 elsif p_entity_type='connect_scope_message' then
  select sender_id,scope_id,left(body,500) into v_sender,v_context,v_snippet from public.buklod_connect_scope_messages where id=p_entity_id and deleted_at is null;
  if v_context is null or not public.buklod_connect_can_use_scope_room(v_context) then raise exception 'Content unavailable' using errcode='42501'; end if;
 elsif p_entity_type='connect_user' then
  if not exists(select 1 from public.buklod_connect_direct_threads where (user_one=u and user_two=p_entity_id) or (user_two=u and user_one=p_entity_id)) then raise exception 'User unavailable' using errcode='42501'; end if;
  v_sender:=p_entity_id;
 else raise exception 'Invalid report type'; end if;
 if v_sender is null or v_sender=u then raise exception 'Invalid report target'; end if;
 -- Serialise this reporter's requests; limit spam without restricting other users.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('connect-report:'||u::text,0));
 select id into v_id from connect_safety.reports where reporter_id=u and entity_type=p_entity_type and entity_id=p_entity_id;
 if v_id is not null then return v_id; end if;
 if (select count(*) from connect_safety.reports where reporter_id=u and created_at>now()-interval '1 hour')>=20 then raise exception 'Report limit reached; try later'; end if;
 insert into connect_safety.reports(reporter_id,entity_type,entity_id,reason,details,snippet) values(u,p_entity_type,p_entity_id,p_reason,nullif(trim(p_details),''),v_snippet) returning id into v_id;
 return v_id;
end; $$;
revoke all on function public.buklod_connect_report_v1(text,uuid,text,text) from public, anon, authenticated;
grant execute on function public.buklod_connect_report_v1(text,uuid,text,text) to authenticated;
create or replace function public.buklod_connect_moderation_queue_v1() returns table(id uuid,entity_type text,entity_id text,reason text,details text,status text,resolution text,created_at timestamptz,reporter_name text,snippet text)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not coalesce(public.buklod_actor_is_system_admin_v1(),false) then raise exception 'System Admin required' using errcode='42501'; end if;
 return query select r.id,r.entity_type,r.entity_id::text,r.reason,r.details,r.status,r.resolution,r.created_at,coalesce(nullif(p.full_name,''),'Member'),r.snippet
 from connect_safety.reports r left join public.profiles p on p.id=r.reporter_id order by (r.status='open') desc,r.created_at desc limit 200;
end; $$;
revoke all on function public.buklod_connect_moderation_queue_v1() from public, anon, authenticated;
grant execute on function public.buklod_connect_moderation_queue_v1() to authenticated;
create or replace function public.buklod_connect_resolve_report_v1(p_id uuid,p_hide boolean,p_resolution text) returns void
language plpgsql security definer set search_path='' as $$
declare r connect_safety.reports%rowtype; u uuid:=auth.uid();
begin
 if u is null or not coalesce(public.buklod_actor_is_system_admin_v1(),false) then raise exception 'System Admin required' using errcode='42501'; end if;
 select * into r from connect_safety.reports where id=p_id for update;
 if not found then raise exception 'Report unavailable'; end if;
 if r.status='actioned' then return; end if;
 if nullif(trim(p_resolution),'') is null or length(p_resolution)>2000 then raise exception 'Resolution required'; end if;
 if p_hide then
   if r.entity_type='connect_direct_message' then update public.buklod_connect_direct_messages set deleted_at=now(),deleted_by=u where id=r.entity_id and deleted_at is null;
   elsif r.entity_type='connect_scope_message' then update public.buklod_connect_scope_messages set deleted_at=now(),deleted_by=u where id=r.entity_id and deleted_at is null;
   else raise exception 'User reports require account review, not message removal'; end if;
 end if;
 update connect_safety.reports set status='actioned',resolution=p_resolution,reviewed_by=u,reviewed_at=now() where id=p_id;
end; $$;
revoke all on function public.buklod_connect_resolve_report_v1(uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.buklod_connect_resolve_report_v1(uuid,boolean,text) to authenticated;
commit;
