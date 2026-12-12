-- REVIEW ONLY. Apply only after connect_alert_read_sync_v1 and full schema/ACL QA.
-- No caller-supplied timestamp, no replay of the legacy now() cursor.
begin;
create or replace function public.buklod_connect_mark_seen_message_v2(
 _expected_user uuid, _mode text, _container_id uuid, _message_id uuid
) returns jsonb
language plpgsql security definer set search_path=''
as $function$
declare
 v_user uuid := (select auth.uid());
 v_seen timestamptz;
 v_current timestamptz;
begin
 if v_user is null or v_user is distinct from _expected_user then
  raise exception using errcode='42501',message='Authentication required.';
 end if;
 if _mode='direct' then
  if not public.buklod_connect_is_direct_participant(_container_id) then
   raise exception using errcode='42501',message='Conversation not available.';
  end if;
  select m.created_at into v_seen from public.buklod_connect_direct_messages m
   where m.id=_message_id and m.thread_id=_container_id;
  if v_seen is null or v_seen>pg_catalog.now() then return jsonb_build_object('status','obsolete'); end if;
  select r.last_read_at into v_current from public.buklod_connect_direct_reads r
   where r.thread_id=_container_id and r.user_id=v_user;
  if v_current>=v_seen then return jsonb_build_object('status','confirmed'); end if;
  -- The legacy cursor has timestamp granularity. Never cover a later tied ID.
  if exists(select 1 from public.buklod_connect_direct_messages m
    where m.thread_id=_container_id and m.created_at=v_seen and m.id>_message_id) then
   return jsonb_build_object('status','ambiguous');
  end if;
  insert into public.buklod_connect_direct_reads as r(thread_id,user_id,last_read_at)
   values(_container_id,v_user,v_seen)
   on conflict(thread_id,user_id) do update set last_read_at=excluded.last_read_at
   where r.last_read_at<excluded.last_read_at;
 elsif _mode='scope' then
  if not public.buklod_connect_can_use_scope_room(_container_id) then
   raise exception using errcode='42501',message='Community room not available.';
  end if;
  select m.created_at into v_seen from public.buklod_connect_scope_messages m
   where m.id=_message_id and m.scope_id=_container_id
     and not (coalesce(m.body,'') ~* '^[[:space:]]*\[\[BUKLOD_SHARED_POST:[0-9a-f-]{36}\]\]'
      and exists(select 1 from public.buklod_scopes s where s.id=m.scope_id and s.scope_type='LOCAL'));
  if v_seen is null or v_seen>pg_catalog.now() then return jsonb_build_object('status','obsolete'); end if;
  select r.last_read_at into v_current from public.buklod_connect_scope_reads r
   where r.scope_id=_container_id and r.user_id=v_user;
  if v_current>=v_seen then return jsonb_build_object('status','confirmed'); end if;
  if exists(select 1 from public.buklod_connect_scope_messages m
    where m.scope_id=_container_id and m.created_at=v_seen and m.id>_message_id
      and not (coalesce(m.body,'') ~* '^[[:space:]]*\[\[BUKLOD_SHARED_POST:[0-9a-f-]{36}\]\]'
       and exists(select 1 from public.buklod_scopes s where s.id=m.scope_id and s.scope_type='LOCAL'))) then
   return jsonb_build_object('status','ambiguous');
  end if;
  insert into public.buklod_connect_scope_reads as r(scope_id,user_id,last_read_at)
   values(_container_id,v_user,v_seen)
   on conflict(scope_id,user_id) do update set last_read_at=excluded.last_read_at
   where r.last_read_at<excluded.last_read_at;
 else
  raise exception using errcode='22023',message='Invalid conversation type.';
 end if;
 return jsonb_build_object('status','confirmed');
end;
$function$;
revoke all on function public.buklod_connect_mark_seen_message_v2(uuid,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.buklod_connect_mark_seen_message_v2(uuid,text,uuid,uuid) to authenticated;
commit;
