-- Additive DEV bridge. Existing enrollments and grades are never overwritten.
create table public.buklod_classroom_cluster_links (
 classroom_id uuid primary key references public.buklod_education_classrooms(id) on delete restrict,
 scope_id uuid not null references public.buklod_scopes(id) on delete restrict,
 linked_at timestamptz not null default now()
);
create index on public.buklod_classroom_cluster_links(scope_id);
alter table public.buklod_classroom_cluster_links enable row level security;
revoke all on public.buklod_classroom_cluster_links from public, anon, authenticated;

create function public.buklod_classroom_link_cluster_v1(p_classroom_id uuid,p_scope_id uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 perform 1 from public.buklod_education_classrooms c
 where c.id=p_classroom_id and c.faculty_user_id=auth.uid() and c.status='ACTIVE' for update;
 if not found then raise exception 'Active classroom ownership required'; end if;
 if not exists(select 1 from public.buklod_scopes s join public.buklod_scope_role_assignments a on a.scope_id=s.id
 join public.buklod_scope_memberships m on m.scope_id=s.id and m.user_id=a.user_id
 where s.id=p_scope_id and s.scope_type='CLUSTER' and s.status='ACTIVE'
 and a.user_id=auth.uid() and a.status='ACTIVE' and a.role_key='ADMIN' and m.membership_status='ACTIVE')
 then raise exception 'Active Cluster admin access required'; end if;
 insert into public.buklod_classroom_cluster_links(classroom_id,scope_id)
 values(p_classroom_id,p_scope_id) on conflict(classroom_id) do nothing;
 if not exists(select 1 from public.buklod_classroom_cluster_links where classroom_id=p_classroom_id and scope_id=p_scope_id)
 then raise exception 'Classroom already linked to a different Cluster'; end if;
 insert into public.buklod_education_enrollments(classroom_id,student_user_id,status)
 select p_classroom_id,m.user_id,'ACTIVE' from public.buklod_scope_memberships m
 where m.scope_id=p_scope_id and m.membership_status='ACTIVE' and m.user_id<>auth.uid()
 and not exists(select 1 from public.buklod_scope_role_assignments a where a.scope_id=m.scope_id and a.user_id=m.user_id and a.status='ACTIVE' and a.role_key in ('ADMIN','ORG_ADMIN'))
 on conflict(classroom_id,student_user_id) do nothing;
 get diagnostics n=row_count;
 return n;
end; $$;
revoke all on function public.buklod_classroom_link_cluster_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.buklod_classroom_link_cluster_v1(uuid,uuid) to authenticated;

create function public.buklod_classroom_cluster_enroll_v1()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.membership_status <> 'ACTIVE' then return new; end if;
 insert into public.buklod_education_enrollments(classroom_id,student_user_id,status)
 select c.id,new.user_id,'ACTIVE' from public.buklod_classroom_cluster_links l
 join public.buklod_education_classrooms c on c.id=l.classroom_id
 join public.buklod_scopes s on s.id=l.scope_id
 where l.scope_id=new.scope_id and c.status='ACTIVE' and s.status='ACTIVE'
 and c.faculty_user_id<>new.user_id
 and not exists(select 1 from public.buklod_scope_role_assignments a where a.scope_id=new.scope_id and a.user_id=new.user_id and a.status='ACTIVE' and a.role_key in ('ADMIN','ORG_ADMIN'))
 on conflict(classroom_id,student_user_id) do nothing;
 return new;
end; $$;
revoke all on function public.buklod_classroom_cluster_enroll_v1() from public,anon,authenticated;
create trigger buklod_classroom_cluster_enroll_v1 after insert or update of membership_status on public.buklod_scope_memberships
for each row execute function public.buklod_classroom_cluster_enroll_v1();
