-- Official Organization curriculum catalog. No changes to ordinary Cluster files or BP.
begin;
create table public.buklod_open_discipleship_organizations (
  organization_id uuid primary key references public.buklod_scopes(id),
  enabled boolean not null default false,
  approved_at timestamptz not null default now()
);
alter table public.buklod_open_discipleship_organizations enable row level security;
revoke all on public.buklod_open_discipleship_organizations from anon, authenticated;
grant select, insert, update on public.buklod_open_discipleship_organizations to authenticated;
-- Authorization is independent of editable scope metadata.
create function private.buklod_open_discipleship_allowed_v1(p_org uuid,p_manage boolean)
returns boolean language sql stable security definer set search_path = '' as $$
 select auth.uid() is not null and exists (
   select 1 from public.buklod_open_discipleship_organizations g
   join public.buklod_scopes s on s.id=g.organization_id
   where g.organization_id=p_org and g.enabled and s.scope_type='ORGANIZATION'
     and s.status='ACTIVE'
     and (public.buklod_is_system_admin() or
       (p_manage and exists (
          select 1 from public.buklod_scope_role_assignments r
          where r.scope_id=p_org and r.user_id=auth.uid() and r.status='ACTIVE'
            and r.role_key in ('ORG_ADMIN','ORGANIZATION_ADMIN','ADMIN')
       )) or (not p_manage and public.buklod_scope_has_active_membership_v1(p_org,auth.uid())))
 )
$$;
revoke all on function private.buklod_open_discipleship_allowed_v1(uuid,boolean) from public,anon;
grant execute on function private.buklod_open_discipleship_allowed_v1(uuid,boolean) to authenticated;
create policy open_discipleship_grant_read on public.buklod_open_discipleship_organizations
for select to authenticated using (public.buklod_is_system_admin() or private.buklod_open_discipleship_allowed_v1(organization_id,false) or private.buklod_open_discipleship_allowed_v1(organization_id,true));
create policy open_discipleship_grant_insert on public.buklod_open_discipleship_organizations
for insert to authenticated with check (public.buklod_is_system_admin() and exists(select 1 from public.buklod_scopes s where s.id=organization_id and s.scope_type='ORGANIZATION' and s.status='ACTIVE'));
create policy open_discipleship_grant_update on public.buklod_open_discipleship_organizations
for update to authenticated using (public.buklod_is_system_admin()) with check (public.buklod_is_system_admin() and exists(select 1 from public.buklod_scopes s where s.id=organization_id and s.scope_type='ORGANIZATION' and s.status='ACTIVE'));
-- Seed the explicitly identified canonical MZB root only, not editable official flags or suborganizations.
insert into public.buklod_open_discipleship_organizations(organization_id,enabled)
select id,true from public.buklod_scopes where id='413ec46f-ba67-4c40-b824-2e1931e5e345'::uuid and scope_type='ORGANIZATION' and status='ACTIVE';
create table public.buklod_open_discipleship_resources (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.buklod_open_discipleship_organizations(organization_id),
 title text not null check (char_length(btrim(title)) between 1 and 200),
 description text not null default '' check (char_length(description)<=5000),
 category text not null check (category in ('CHURCH_CURRICULUM','MINISTRY_RESOURCE')),
 source_attribution text not null check (char_length(btrim(source_attribution)) between 1 and 200),
 resource_url text not null check (resource_url ~ '^https://[^[:space:]]+$' and char_length(resource_url)<=2000),
 created_by uuid not null default auth.uid(),
 created_at timestamptz not null default now()
);
alter table public.buklod_open_discipleship_resources enable row level security;
revoke all on public.buklod_open_discipleship_resources from anon,authenticated;
grant select,insert,delete on public.buklod_open_discipleship_resources to authenticated;
create policy open_discipleship_resource_read on public.buklod_open_discipleship_resources for select to authenticated using (private.buklod_open_discipleship_allowed_v1(organization_id,false) or private.buklod_open_discipleship_allowed_v1(organization_id,true));
create policy open_discipleship_resource_insert on public.buklod_open_discipleship_resources for insert to authenticated with check (created_by=auth.uid() and private.buklod_open_discipleship_allowed_v1(organization_id,true));
create policy open_discipleship_resource_delete on public.buklod_open_discipleship_resources for delete to authenticated using (private.buklod_open_discipleship_allowed_v1(organization_id,true));
create index on public.buklod_open_discipleship_resources(organization_id,created_at desc);
-- The client checks permission through an invoker RPC; the RLS remains authoritative.
create function public.buklod_open_discipleship_permissions_v1(p_org uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('enabled',private.buklod_open_discipleship_allowed_v1(p_org,false) or private.buklod_open_discipleship_allowed_v1(p_org,true),'can_manage',private.buklod_open_discipleship_allowed_v1(p_org,true))
$$;
revoke all on function public.buklod_open_discipleship_permissions_v1(uuid) from public,anon;
grant execute on function public.buklod_open_discipleship_permissions_v1(uuid) to authenticated;
commit;
