create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table public.test_direct_access(thread_id uuid,user_id uuid);
create table public.test_scope_access(scope_id uuid,user_id uuid);
create function public.buklod_connect_is_direct_participant(_thread_id uuid) returns boolean language sql stable as $$select exists(select 1 from public.test_direct_access where thread_id=_thread_id and user_id=auth.uid())$$;
create function public.buklod_connect_can_use_scope_room(_scope_id uuid) returns boolean language sql stable as $$select exists(select 1 from public.test_scope_access where scope_id=_scope_id and user_id=auth.uid())$$;
alter table public.buklod_connect_scope_messages add column body text default '';
