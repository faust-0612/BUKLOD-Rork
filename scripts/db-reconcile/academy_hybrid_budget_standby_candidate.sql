-- Exact independent budget/control slice from 3f40024229b3bbb090ad3834ed168c6d9d83bb92, migration blob 867282c1476c665bc91da71474feb40df1b9b3ae.
-- No Bible queue, trigger, historical settlement or automatic AI activation.
begin;
set local lock_timeout='2s';
set local statement_timeout='30s';
do $pre$ begin
 if to_regclass('private.buklod_bible_hybrid_control') is not null or to_regclass('private.buklod_bible_hybrid_budget') is not null or to_regprocedure('public.buklod_hybrid_reserve_learning_call()') is not null or to_regprocedure('public.buklod_hybrid_pause_learning_provider(text)') is not null then raise exception 'Budget baseline changed; reconcile';end if;
end $pre$;
create table if not exists private.buklod_bible_hybrid_control (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 deterministic_settlement_enabled boolean not null default false,
 shadow_cache_enabled boolean not null default false,
 learning_pilot_enabled boolean not null default false,
 evidence_pilot_enabled boolean not null default false,
 daily_calls integer not null default 20 check(daily_calls between 0 and 20),
 provider_pause_until timestamptz,
 provider_blocked boolean not null default false
);
insert into private.buklod_bible_hybrid_control(singleton) values(true) on conflict do nothing;
create table if not exists private.buklod_bible_hybrid_budget (
 day date primary key, reserved_calls integer not null default 0 check(reserved_calls>=0)
);

alter table private.buklod_bible_hybrid_control enable row level security;
alter table private.buklod_bible_hybrid_budget enable row level security;
revoke all on private.buklod_bible_hybrid_control,private.buklod_bible_hybrid_budget from public,anon,authenticated,service_role;
create or replace function public.buklod_hybrid_reserve_learning_call()
returns boolean language plpgsql security definer set search_path='' as $$
declare cfg record; used int; d date:=(now() at time zone 'Asia/Manila')::date;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service only';end if;
 select * into cfg from private.buklod_bible_hybrid_control where singleton for update;
 if not found or not cfg.learning_pilot_enabled or cfg.daily_calls<1 or cfg.provider_blocked or coalesce(cfg.provider_pause_until>now(),false) then return false;end if;
 insert into private.buklod_bible_hybrid_budget(day) values(d) on conflict do nothing;
 select reserved_calls into used from private.buklod_bible_hybrid_budget where day=d for update;
 if used+1>cfg.daily_calls then return false;end if;
 update private.buklod_bible_hybrid_budget set reserved_calls=reserved_calls+1 where day=d;
 return true;
end;
$$;
revoke all on function public.buklod_hybrid_reserve_learning_call() from public,anon,authenticated;
grant execute on function public.buklod_hybrid_reserve_learning_call() to service_role;
create or replace function public.buklod_hybrid_pause_learning_provider(p_reason text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service only';end if;
 if p_reason is null or p_reason not in ('quota_exhausted','provider_blocked') then raise exception 'Invalid reason';end if;
 update private.buklod_bible_hybrid_control set provider_pause_until=greatest(coalesce(provider_pause_until,now()),now()+interval '24 hours'),
 provider_blocked=provider_blocked or p_reason='provider_blocked' where singleton and learning_pilot_enabled;
 return found;
end;
$$;
revoke all on function public.buklod_hybrid_pause_learning_provider(text) from public,anon,authenticated;
grant execute on function public.buklod_hybrid_pause_learning_provider(text) to service_role;


-- Transaction-local fictional claim probes. Roll back every synthetic reservation
-- and control change by catching the dedicated subtransaction sentinel.
do $qa$
declare i int;
begin
 if has_function_privilege('anon','public.buklod_hybrid_reserve_learning_call()','execute') or has_function_privilege('authenticated','public.buklod_hybrid_reserve_learning_call()','execute') or not has_function_privilege('service_role','public.buklod_hybrid_reserve_learning_call()','execute') then raise exception 'Unsafe reserve ACL';end if;
 if has_function_privilege('anon','public.buklod_hybrid_pause_learning_provider(text)','execute') or has_function_privilege('authenticated','public.buklod_hybrid_pause_learning_provider(text)','execute') or not has_function_privilege('service_role','public.buklod_hybrid_pause_learning_provider(text)','execute') then raise exception 'Unsafe pause ACL';end if;
 perform set_config('request.jwt.claim.role','',true);
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 if public.buklod_hybrid_reserve_learning_call() is distinct from false then raise exception 'Disabled reserve permitted';end if;
 begin
  update private.buklod_bible_hybrid_control set learning_pilot_enabled=true where singleton;
  for i in 1..20 loop
   if public.buklod_hybrid_reserve_learning_call() is distinct from true then raise exception 'Valid budget denied at %',i;end if;
  end loop;
  if public.buklod_hybrid_reserve_learning_call() is distinct from false then raise exception 'Daily cap exceeded';end if;
  if public.buklod_hybrid_pause_learning_provider('quota_exhausted') is distinct from true then raise exception 'Pause failed';end if;
  if not exists(select 1 from private.buklod_bible_hybrid_control where singleton and provider_pause_until>now()) then raise exception 'Pause missing';end if;
  raise exception using errcode='ZX001',message='rollback synthetic checks';
 exception when sqlstate 'ZX001' then null;
 end;
 if exists(select 1 from private.buklod_bible_hybrid_budget) or exists(select 1 from private.buklod_bible_hybrid_control where enabled or deterministic_settlement_enabled or shadow_cache_enabled or learning_pilot_enabled or evidence_pilot_enabled or provider_blocked or provider_pause_until is not null) then raise exception 'Synthetic state leaked';end if;
 perform set_config('request.jwt.claims','{"role":"authenticated"}',true);
 begin
  perform public.buklod_hybrid_reserve_learning_call();
  raise exception using errcode='ZX002',message='Unexpected member success';
 exception when raise_exception then
  if sqlerrm <> 'Service only' then raise;end if;
 end;
 perform set_config('request.jwt.claims','{}',true);
end $qa$;
commit;
