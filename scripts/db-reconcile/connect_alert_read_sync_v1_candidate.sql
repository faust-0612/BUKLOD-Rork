-- REVIEW ONLY: do not run against production before isolated and full-schema QA.
-- Retain existing read RPC ACLs and membership checks; no new public RPC.
begin;
-- Exact identity + server cursor only; never use notification creation time as proof.
create or replace function private.buklod_connect_direct_alert_cursor_v1()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.notifications n set read_at = r.last_read_at
from public.buklod_connect_direct_messages m join public.buklod_connect_direct_reads r on r.thread_id=m.thread_id
where n.user_id=r.user_id and n.read_at is null
and n.kind in ('direct_message') and n.data->>'message_id' = m.id::text and n.data->>'conversation_id' = m.thread_id::text and m.created_at<=r.last_read_at and r.user_id=new.user_id and r.thread_id=new.thread_id;
  return new;
end;
$$;
revoke all on function private.buklod_connect_direct_alert_cursor_v1() from public, anon, authenticated;
drop trigger if exists buklod_connect_direct_alert_cursor_v1 on public.buklod_connect_direct_reads;
create trigger buklod_connect_direct_alert_cursor_v1 after insert or update of last_read_at on public.buklod_connect_direct_reads
for each row execute function private.buklod_connect_direct_alert_cursor_v1();

create or replace function private.buklod_connect_scope_alert_cursor_v1()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.notifications n set read_at = r.last_read_at
from public.buklod_connect_scope_messages m join public.buklod_connect_scope_reads r on r.scope_id=m.scope_id
where n.user_id=r.user_id and n.read_at is null
and n.kind in ('connect_message','scope_message','community_message','cluster_message') and n.data->>'message_id' = m.id::text and n.data->>'scope_id' = m.scope_id::text and m.created_at<=r.last_read_at and r.user_id=new.user_id and r.scope_id=new.scope_id;
  return new;
end;
$$;
revoke all on function private.buklod_connect_scope_alert_cursor_v1() from public, anon, authenticated;
drop trigger if exists buklod_connect_scope_alert_cursor_v1 on public.buklod_connect_scope_reads;
create trigger buklod_connect_scope_alert_cursor_v1 after insert or update of last_read_at on public.buklod_connect_scope_reads
for each row execute function private.buklod_connect_scope_alert_cursor_v1();

-- Delayed alerts inherit confirmed cursor state when the message already exists.
create or replace function private.buklod_connect_alert_insert_read_v1()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_read timestamptz;
begin
  if new.read_at is not null then return new; end if;
  if new.kind in ('direct_message') then
    select r.last_read_at into v_read from public.buklod_connect_direct_messages m
    join public.buklod_connect_direct_reads r on r.thread_id=m.thread_id
    where r.user_id=new.user_id and new.kind in ('direct_message') and new.data->>'message_id' = m.id::text and new.data->>'conversation_id' = m.thread_id::text and m.created_at<=r.last_read_at;
  elsif new.kind in ('connect_message','scope_message','community_message','cluster_message') then
    select r.last_read_at into v_read from public.buklod_connect_scope_messages m
    join public.buklod_connect_scope_reads r on r.scope_id=m.scope_id
    where r.user_id=new.user_id and new.kind in ('connect_message','scope_message','community_message','cluster_message') and new.data->>'message_id' = m.id::text and new.data->>'scope_id' = m.scope_id::text and m.created_at<=r.last_read_at;
  end if;
  if v_read is not null then new.read_at=v_read; end if;
  return new;
end;
$$;
revoke all on function private.buklod_connect_alert_insert_read_v1() from public, anon, authenticated;
drop trigger if exists buklod_connect_alert_insert_read_v1 on public.notifications;
create trigger buklod_connect_alert_insert_read_v1 before insert on public.notifications
for each row execute function private.buklod_connect_alert_insert_read_v1();

-- Serialize the one-time cleanup and unique index against concurrent inserts.
lock table public.notifications in share row exclusive mode;
update public.notifications n set read_at = r.last_read_at
from public.buklod_connect_direct_messages m join public.buklod_connect_direct_reads r on r.thread_id=m.thread_id
where n.user_id=r.user_id and n.read_at is null
and n.kind in ('direct_message') and n.data->>'message_id' = m.id::text and n.data->>'conversation_id' = m.thread_id::text and m.created_at<=r.last_read_at ;
update public.notifications n set read_at = r.last_read_at
from public.buklod_connect_scope_messages m join public.buklod_connect_scope_reads r on r.scope_id=m.scope_id
where n.user_id=r.user_id and n.read_at is null
and n.kind in ('connect_message','scope_message','community_message','cluster_message') and n.data->>'message_id' = m.id::text and n.data->>'scope_id' = m.scope_id::text and m.created_at<=r.last_read_at ;
-- Retain historical records for audit; one unresolved request per recipient/scope/requester.
with ranked as (
  select id, first_value(id) over w as canonical_id, row_number() over w as rn
  from public.notifications where kind='cluster_join_request'
    and coalesce(data->>'resolved','')='' and data->>'scope_id' is not null
    and data->>'requester_user_id' is not null
  window w as (partition by user_id,data->>'scope_id',data->>'requester_user_id'
    order by (read_at is null),created_at,id)
)
update public.notifications n set read_at=coalesce(n.read_at,now()),
data=n.data||jsonb_build_object('resolved','DUPLICATE','duplicate_of',ranked.canonical_id)
from ranked where n.id=ranked.id and ranked.rn>1;
create unique index if not exists buklod_cluster_join_pending_recipient_v1
on public.notifications (user_id,(data->>'scope_id'),(data->>'requester_user_id'))
where kind='cluster_join_request' and coalesce(data->>'resolved','')=''
  and data->>'scope_id' is not null and data->>'requester_user_id' is not null;

create or replace function public.buklod_cluster_membership_decision_notify()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_cluster_name text;
  v_requester_name text;
  v_resolved text;
begin
  if not exists (
    select 1
    from public.buklod_scopes s
    where s.id = new.scope_id
      and s.scope_type = 'CLUSTER'
  ) then
    return new;
  end if;

  if tg_op = 'UPDATE'
     and old.membership_status is not distinct from new.membership_status then
    return new;
  end if;

  select coalesce(nullif(btrim(s.name), ''), 'a Cluster')
    into v_cluster_name
  from public.buklod_scopes s
  where s.id = new.scope_id;

  if new.membership_status = 'PENDING'
     and upper(coalesce(new.membership_source, 'SELF')) <> 'INVITE' then
    select coalesce(
      nullif(btrim(p.full_name), ''),
      nullif(btrim(p.username), ''),
      'Someone'
    )
      into v_requester_name
    from public.profiles p
    where p.id = new.user_id;

    v_requester_name := coalesce(v_requester_name, 'Someone');

    insert into public.notifications (user_id, title, body, kind, data)
    select distinct
      ra.user_id,
      'Cluster join request',
      v_requester_name || ' wants to join ' || v_cluster_name || '.',
      'cluster_join_request',
      jsonb_build_object(
        'scope_id', new.scope_id,
        'requester_user_id', new.user_id,
        'requester_name', v_requester_name,
        'cluster_name', v_cluster_name,
        'route', '/clusters/join-requests?cluster=' || new.scope_id::text
      )
    from public.buklod_scope_role_assignments ra
    where ra.scope_id = new.scope_id
      and ra.status = 'ACTIVE'
      and ra.user_id <> new.user_id
      and upper(ra.role_key) in (
        'ADMIN',
        'CLUSTER_ADMIN',
        'ORG_ADMIN',
        'CHURCH_ADMIN'
      )
      and not exists (
        select 1
        from public.notifications n
        where n.user_id = ra.user_id
          and n.kind = 'cluster_join_request'
          and coalesce(n.data ->> 'resolved', '') = ''
          and n.data ->> 'scope_id' = new.scope_id::text
          and n.data ->> 'requester_user_id' = new.user_id::text
      )
    on conflict (user_id, (data->>'scope_id'), (data->>'requester_user_id'))
      where kind='cluster_join_request' and coalesce(data->>'resolved','')=''
        and data->>'scope_id' is not null and data->>'requester_user_id' is not null
      do nothing;
  end if;

  if new.membership_status = 'INVITED' then
    insert into public.notifications (user_id, title, body, kind, data)
    select
      new.user_id,
      'Cluster invitation',
      'You are invited to join ' || v_cluster_name || '.',
      'cluster_invite',
      jsonb_build_object(
        'scope_id', new.scope_id,
        'cluster_name', v_cluster_name,
        'route', '/clusters/' || new.scope_id::text || '?fromInvite=1'
      )
    where not exists (
      select 1
      from public.notifications n
      where n.user_id = new.user_id
        and n.kind = 'cluster_invite'
        and coalesce(n.data ->> 'resolved', '') = ''
        and n.data ->> 'scope_id' = new.scope_id::text
    );
  end if;

  if tg_op = 'UPDATE'
     and old.membership_status = 'PENDING'
     and new.membership_status is distinct from 'PENDING' then
    v_resolved := case
      when new.membership_status = 'ACTIVE' then 'APPROVED'
      else 'CLOSED'
    end;

    update public.notifications
    set
      data = coalesce(data, '{}'::jsonb) || jsonb_build_object('resolved', v_resolved),
      read_at = coalesce(read_at, pg_catalog.now())
    where kind = 'cluster_join_request'
      and coalesce(data ->> 'resolved', '') = ''
      and data ->> 'scope_id' = new.scope_id::text
      and data ->> 'requester_user_id' = new.user_id::text;
  end if;

  if tg_op = 'UPDATE'
     and old.membership_status = 'INVITED'
     and new.membership_status is distinct from 'INVITED' then
    v_resolved := case
      when new.membership_status = 'ACTIVE' then 'ACCEPTED'
      else 'DECLINED'
    end;

    update public.notifications
    set
      data = coalesce(data, '{}'::jsonb) || jsonb_build_object('resolved', v_resolved),
      read_at = coalesce(read_at, pg_catalog.now())
    where user_id = new.user_id
      and kind = 'cluster_invite'
      and coalesce(data ->> 'resolved', '') = ''
      and data ->> 'scope_id' = new.scope_id::text;
  end if;

  return new;
end;
$function$;
commit;
