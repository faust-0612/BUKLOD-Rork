-- DEV CANDIDATE ONLY: reconcile migration history and run SQL integration tests before installing.
-- Additive commitment workflow; does NOT activate assessment locks or change rewards.
begin;
-- Keep new mentoring entry points unavailable until all required workers and
-- client/backend behavior are verified; legacy mentoring remains unchanged.
create table private.buklod_mentoring_entry_cutover_v1(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
alter table private.buklod_mentoring_entry_cutover_v1 enable row level security;
revoke all on private.buklod_mentoring_entry_cutover_v1 from public,anon,authenticated,service_role;
insert into private.buklod_mentoring_entry_cutover_v1(singleton,enabled) values(true,false);
create table if not exists private.buklod_mentoring_commitment_v1 (
 user_id uuid not null references auth.users(id) on delete cascade,
 scope_id uuid not null references public.buklod_scopes(id),
 agreement_version text not null check (agreement_version='20261202.v1'),
 accepted_at timestamptz not null default clock_timestamp(),
 primary key(user_id,scope_id,agreement_version)
);
alter table private.buklod_mentoring_commitment_v1 enable row level security;
revoke all on private.buklod_mentoring_commitment_v1 from public,anon,authenticated;

create or replace function public.buklod_my_mentoring_commitment_v1(p_scope_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); receipt timestamptz;
begin
 if actor is null or not exists(select 1 from public.buklod_scopes s
 where s.id=p_scope_id and s.scope_type='CLUSTER' and s.status='ACTIVE')
 or not public.buklod_user_is_active_scope_member(p_scope_id,actor) then
  raise exception 'Active Cluster membership required' using errcode='42501';
 end if;
 select c.accepted_at into receipt from private.buklod_mentoring_commitment_v1 c
 where c.user_id=actor and c.scope_id=p_scope_id and c.agreement_version='20261202.v1';
 return jsonb_build_object('version','20261202.v1','accepted_at',receipt);
end; $$;
revoke all on function public.buklod_my_mentoring_commitment_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_my_mentoring_commitment_v1(uuid) to authenticated;

create or replace function public.buklod_accept_mentoring_commitment_v1(p_scope_id uuid,p_version text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 perform public.buklod_my_mentoring_commitment_v1(p_scope_id);
 if p_version is distinct from '20261202.v1' then raise exception 'Agreement version changed; reload'; end if;
 insert into private.buklod_mentoring_commitment_v1(user_id,scope_id,agreement_version)
 values(actor,p_scope_id,p_version) on conflict do nothing;
 return public.buklod_my_mentoring_commitment_v1(p_scope_id);
end; $$;
revoke all on function public.buklod_accept_mentoring_commitment_v1(uuid,text) from public,anon,authenticated;
grant execute on function public.buklod_accept_mentoring_commitment_v1(uuid,text) to authenticated;
commit;
