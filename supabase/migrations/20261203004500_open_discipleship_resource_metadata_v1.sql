-- Church identity verification only; verified Church Organizations automatically unlock their catalog.
begin;
create table public.buklod_church_org_identity_verifications (
 organization_id uuid primary key references public.buklod_scopes(id),
 status text not null default 'SUBMITTED' check(status in ('SUBMITTED','VERIFIED','NEEDS_CORRECTION','REVOKED')),
 proof_reference text not null check(char_length(btrim(proof_reference)) between 8 and 500),
 submitted_by uuid not null default auth.uid(),
 submitted_at timestamptz not null default now(),
 verified_by uuid,
 verified_at timestamptz,
 review_note text check(char_length(review_note)<=500),
 check(status<>'VERIFIED' or (verified_by is not null and verified_at is not null))
);
alter table public.buklod_church_org_identity_verifications enable row level security;
revoke all on public.buklod_church_org_identity_verifications from anon,authenticated;
grant select on public.buklod_church_org_identity_verifications to authenticated;
create function private.buklod_church_org_exact_admin_v1(p_org uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists (
 select 1 from public.buklod_scopes s where s.id=p_org and s.scope_type='ORGANIZATION'
 and s.status='ACTIVE' and s.metadata->>'organization_type'='CHURCH'
 and (public.buklod_is_system_admin() or exists(select 1 from public.buklod_scope_role_assignments r
 where r.scope_id=p_org and r.user_id=auth.uid() and r.status='ACTIVE'
 and r.role_key in ('ORG_ADMIN','ORGANIZATION_ADMIN','ADMIN'))))
$$;
revoke all on function private.buklod_church_org_exact_admin_v1(uuid) from public,anon;
grant execute on function private.buklod_church_org_exact_admin_v1(uuid) to authenticated;
create policy church_identity_read on public.buklod_church_org_identity_verifications
for select to authenticated using (public.buklod_is_system_admin() or private.buklod_church_org_exact_admin_v1(organization_id));
create function public.buklod_submit_church_org_identity_v1(p_org uuid,p_proof text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not private.buklod_church_org_exact_admin_v1(p_org) then raise exception 'Declared active Church Organization admin required' using errcode='42501'; end if;
 if p_proof is null or char_length(btrim(p_proof)) not between 8 and 500 then raise exception 'Valid church identity evidence required'; end if;
 insert into public.buklod_church_org_identity_verifications(organization_id,proof_reference,submitted_by)
 values(p_org,btrim(p_proof),auth.uid())
 on conflict(organization_id) do update set proof_reference=excluded.proof_reference,submitted_by=excluded.submitted_by,submitted_at=now(),status='SUBMITTED',verified_by=null,verified_at=null,review_note=null
 where buklod_church_org_identity_verifications.status in ('NEEDS_CORRECTION','REVOKED');
 if not found then raise exception 'Identity is already submitted or verified'; end if;
end $$;
revoke all on function public.buklod_submit_church_org_identity_v1(uuid,text) from public,anon;
grant execute on function public.buklod_submit_church_org_identity_v1(uuid,text) to authenticated;
create function public.buklod_review_church_org_identity_v1(p_org uuid,p_result text,p_note text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.buklod_is_system_admin() then raise exception 'Identity verifier required' using errcode='42501'; end if;
 if p_result not in ('VERIFIED','NEEDS_CORRECTION','REVOKED') or p_note is null or char_length(btrim(p_note)) not between 1 and 500 then raise exception 'Verification result and reason required'; end if;
 if p_result='VERIFIED' and not exists(select 1 from public.buklod_scopes s where s.id=p_org and s.scope_type='ORGANIZATION' and s.status='ACTIVE' and s.metadata->>'organization_type'='CHURCH') then raise exception 'Declared active Church Organization required'; end if;
 update public.buklod_church_org_identity_verifications set status=p_result,verified_by=auth.uid(),verified_at=now(),review_note=btrim(p_note)
 where organization_id=p_org and ((status='SUBMITTED' and p_result in ('VERIFIED','NEEDS_CORRECTION')) or (status='VERIFIED' and p_result='REVOKED'));
 if not found then raise exception 'No matching pending verification or verified identity'; end if;
end $$;
revoke all on function public.buklod_review_church_org_identity_v1(uuid,text,text) from public,anon;
grant execute on function public.buklod_review_church_org_identity_v1(uuid,text,text) to authenticated;
create function private.buklod_open_discipleship_allowed_v1(p_org uuid,p_manage boolean)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists (
 select 1 from public.buklod_church_org_identity_verifications v join public.buklod_scopes s on s.id=v.organization_id
 where v.organization_id=p_org and v.status='VERIFIED' and s.scope_type='ORGANIZATION' and s.status='ACTIVE' and s.metadata->>'organization_type'='CHURCH'
 and (private.buklod_church_org_exact_admin_v1(p_org) or (not p_manage and public.buklod_scope_has_active_membership_v1(p_org,auth.uid()))))
$$;
revoke all on function private.buklod_open_discipleship_allowed_v1(uuid,boolean) from public,anon;
grant execute on function private.buklod_open_discipleship_allowed_v1(uuid,boolean) to authenticated;
create table public.buklod_open_discipleship_resources (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.buklod_church_org_identity_verifications(organization_id),
 title text not null check(char_length(btrim(title)) between 1 and 200),
 description text not null default '' check(char_length(description)<=5000),
 category text not null check(category in ('CHURCH_CURRICULUM','MINISTRY_RESOURCE')),
 source_attribution text not null check(char_length(btrim(source_attribution)) between 1 and 200),
 resource_url text not null check(resource_url ~ '^https://[^[:space:]]+$' and char_length(resource_url)<=2000),
 rights_confirmed boolean not null check(rights_confirmed),
 created_by uuid not null default auth.uid(),created_at timestamptz not null default now()
);
alter table public.buklod_open_discipleship_resources enable row level security;
revoke all on public.buklod_open_discipleship_resources from anon,authenticated;
grant select,insert on public.buklod_open_discipleship_resources to authenticated;
create policy open_discipleship_resource_read on public.buklod_open_discipleship_resources for select to authenticated using(private.buklod_open_discipleship_allowed_v1(organization_id,false));
create policy open_discipleship_resource_insert on public.buklod_open_discipleship_resources for insert to authenticated with check(created_by=auth.uid() and private.buklod_open_discipleship_allowed_v1(organization_id,true));
create index on public.buklod_open_discipleship_resources(organization_id,created_at desc);
create function public.buklod_open_discipleship_permissions_v1(p_org uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('enabled',private.buklod_open_discipleship_allowed_v1(p_org,false),'can_manage',private.buklod_open_discipleship_allowed_v1(p_org,true),'can_verify',private.buklod_church_org_exact_admin_v1(p_org),'verification_status',(select status from public.buklod_church_org_identity_verifications where organization_id=p_org))
$$;
revoke all on function public.buklod_open_discipleship_permissions_v1(uuid) from public,anon;
grant execute on function public.buklod_open_discipleship_permissions_v1(uuid) to authenticated;
commit;
