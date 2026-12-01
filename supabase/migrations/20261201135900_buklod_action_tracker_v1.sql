-- DEV ONLY: Action Tracker foundation. Verify against isolated PostgreSQL before deployment.
begin;
create schema if not exists private;
create table private.buklod_action_tasks_v1 (
 id uuid primary key default gen_random_uuid(),
 scope_id uuid not null references public.buklod_scopes(id),
 assignee_id uuid not null,
 assigned_by uuid not null,
 title text not null check (length(btrim(title)) between 1 and 160),
 deliverable text not null check (length(btrim(deliverable)) between 1 and 4000),
 source_kind text not null check (source_kind in ('instruction','faith','attendance','cluster_report','meeting')),
 source_ref text not null check (length(btrim(source_ref)) between 1 and 240),
 due_date date not null,
 status text not null default 'open' check (status in ('open','acknowledged','blocked','review','revision','completed','closed')),
 version integer not null default 1,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(scope_id,assignee_id,source_kind,source_ref,title)
);
create index buklod_action_scope_status_v1 on private.buklod_action_tasks_v1(scope_id,status,due_date,id);
create index buklod_action_assignee_v1 on private.buklod_action_tasks_v1(assignee_id,status,due_date,id);
create table private.buklod_action_events_v1 (
 id uuid primary key default gen_random_uuid(),
 task_id uuid not null references private.buklod_action_tasks_v1(id),
 actor_id uuid not null,
 action text not null,
 note text not null default '',
 task_version integer not null,
 created_at timestamptz not null default now(),
 unique(task_id,task_version)
);
alter table private.buklod_action_tasks_v1 enable row level security;
alter table private.buklod_action_events_v1 enable row level security;
revoke all on private.buklod_action_tasks_v1,private.buklod_action_events_v1 from public,anon,authenticated;

-- Parent is authoritative; legacy cluster organization_id is used only without a parent.
-- UNION (not UNION ALL) bounds traversal even in a corrupt cyclic hierarchy.
create function private.buklod_action_ancestors_v1(p_scope uuid)
returns table(id uuid) language sql stable security definer set search_path='' as $$
 with recursive a(id) as (
   select s.id from public.buklod_scopes s where s.id=p_scope
    and s.scope_type in ('ORGANIZATION','CLUSTER') and s.status in ('ACTIVE','RESTRICTED')
   union
   select p.id from a join public.buklod_scopes s on s.id=a.id
    join public.buklod_scopes p on p.id=coalesce(s.parent_scope_id,case when s.scope_type='CLUSTER' then s.organization_id end)
   where p.scope_type='ORGANIZATION' and p.status in ('ACTIVE','RESTRICTED')
 ) select a.id from a
$$;
create function private.buklod_action_admin_v1(p_scope uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists (
  select 1 from private.buklod_action_ancestors_v1(p_scope) a
  join public.buklod_scopes s on s.id=a.id
  where public.buklod_is_exact_scope_admin_v1(a.id,auth.uid())
   or (s.scope_type='ORGANIZATION' and public.buklod_is_organization_admin_v1(a.id,auth.uid()))
 )
$$;
create function private.buklod_action_member_v1(p_scope uuid,p_user uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.buklod_scope_memberships m
 where m.scope_id=p_scope and m.user_id=p_user and m.membership_status='ACTIVE')
 and exists(select 1 from public.buklod_scopes s where s.id=p_scope
 and s.scope_type in ('ORGANIZATION','CLUSTER') and s.status in ('ACTIVE','RESTRICTED'))
$$;
create function private.buklod_action_descendants_v1(p_scope uuid)
returns table(id uuid) language sql stable security definer set search_path='' as $$
 with recursive d(id) as (
 select s.id from public.buklod_scopes s where s.id=p_scope and s.scope_type in ('ORGANIZATION','CLUSTER') and s.status in ('ACTIVE','RESTRICTED')
 union
 select c.id from d join public.buklod_scopes p on p.id=d.id
 join public.buklod_scopes c on coalesce(c.parent_scope_id,case when c.scope_type='CLUSTER' then c.organization_id end)=d.id
 where p.scope_type='ORGANIZATION' and c.scope_type in ('ORGANIZATION','CLUSTER') and c.status in ('ACTIVE','RESTRICTED')
 ) select d.id from d
$$;
revoke all on function private.buklod_action_ancestors_v1(uuid),private.buklod_action_admin_v1(uuid),private.buklod_action_member_v1(uuid,uuid),private.buklod_action_descendants_v1(uuid) from public,anon,authenticated;

create function public.buklod_action_dashboard_v1(p_scope uuid,p_offset integer default 0,p_status text default 'all')
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_admin boolean:=private.buklod_action_admin_v1(p_scope); v_actor uuid:=auth.uid(); v_result jsonb;
begin
 if v_actor is null or not (v_admin or private.buklod_action_member_v1(p_scope,v_actor)) then raise exception 'Action Tracker access required' using errcode='42501'; end if;
 if p_offset is null or p_offset<0 or p_status is null or p_status not in ('all','open','overdue','review','completed','closed') then raise exception 'Invalid filter'; end if;
 with allowed as (
  select d.id from private.buklod_action_descendants_v1(p_scope) d where v_admin
  union select p_scope where not v_admin
 ), visible as (
  select t.*,s.name scope_name,coalesce(p.full_name,'Member') assignee_name
  from private.buklod_action_tasks_v1 t join allowed a on a.id=t.scope_id
  join public.buklod_scopes s on s.id=t.scope_id left join public.profiles p on p.id=t.assignee_id
  where v_admin or t.assignee_id=v_actor
 ), filtered as (
  select * from visible where p_status='all'
   or (p_status='open' and status in ('open','acknowledged','blocked','revision'))
   or (p_status='overdue' and status in ('open','acknowledged','blocked','revision') and due_date<(now() at time zone 'Asia/Manila')::date)
   or status=p_status
 ), page as (
  select * from filtered order by due_date,id offset p_offset limit 100
 )
 select jsonb_build_object('admin',v_admin,'total',(select count(*) from filtered),
 'tasks',coalesce((select jsonb_agg(to_jsonb(q) order by q.due_date,q.id) from page q),'[]'::jsonb),
 'scopes',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'type',s.scope_type,'parent_scope_id',coalesce(s.parent_scope_id,case when s.scope_type='CLUSTER' then s.organization_id end),
 'open',(select count(*) from visible t where t.scope_id=s.id and t.status in ('open','acknowledged','blocked','revision')),
 'overdue',(select count(*) from visible t where t.scope_id=s.id and t.status in ('open','acknowledged','blocked','revision') and t.due_date<(now() at time zone 'Asia/Manila')::date),
 'review',(select count(*) from visible t where t.scope_id=s.id and t.status='review'),
 'completed',(select count(*) from visible t where t.scope_id=s.id and t.status='completed')) order by s.name)
 from allowed a join public.buklod_scopes s on s.id=a.id),'[]'::jsonb)) into v_result;
 return v_result;
end $$;

create function public.buklod_action_members_v1(p_scope uuid,p_query text default '')
returns table(user_id uuid,full_name text) language plpgsql stable security definer set search_path='' as $$
begin
 if not private.buklod_action_admin_v1(p_scope) then raise exception 'Action Tracker admin access required' using errcode='42501'; end if;
 return query select distinct m.user_id,coalesce(p.full_name,'Member')::text from public.buklod_scope_memberships m
 left join public.profiles p on p.id=m.user_id where m.scope_id=p_scope and m.membership_status='ACTIVE'
 and (coalesce(p_query,'')='' or strpos(lower(coalesce(p.full_name,'')),lower(left(p_query,100)))>0)
 order by 2,1 limit 50;
end $$;

create function public.buklod_action_assign_v1(p_scope uuid,p_assignees uuid[],p_title text,p_deliverable text,p_source_kind text,p_source_ref text,p_due_date date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid(); v_id uuid; v_user uuid; v_created int:=0; v_existing int:=0;
begin
 if not private.buklod_action_admin_v1(p_scope) then raise exception 'Action Tracker admin access required' using errcode='42501'; end if;
 if coalesce(cardinality(p_assignees),0) not between 1 and 50 or p_due_date is null then raise exception 'Select 1–50 members and a deadline'; end if;
 foreach v_user in array p_assignees loop
  if not private.buklod_action_member_v1(p_scope,v_user) then raise exception 'Assignee is not an active member of this workspace' using errcode='42501'; end if;
 end loop;
 foreach v_user in array p_assignees loop
  v_id:=null;
  insert into private.buklod_action_tasks_v1(scope_id,assignee_id,assigned_by,title,deliverable,source_kind,source_ref,due_date)
  values(p_scope,v_user,v_actor,btrim(p_title),btrim(p_deliverable),p_source_kind,btrim(p_source_ref),p_due_date)
  on conflict(scope_id,assignee_id,source_kind,source_ref,title) do nothing returning id into v_id;
  if v_id is not null then
   insert into private.buklod_action_events_v1(task_id,actor_id,action,task_version) values(v_id,v_actor,'assigned',1);
   v_created:=v_created+1;
  else v_existing:=v_existing+1; end if;
 end loop;
 return jsonb_build_object('created',v_created,'existing',v_existing);
end $$;

create function public.buklod_action_transition_v1(p_task uuid,p_version integer,p_action text,p_note text default '')
returns void language plpgsql security definer set search_path='' as $$
declare t private.buklod_action_tasks_v1%rowtype; v_actor uuid:=auth.uid(); v_admin boolean; v_member boolean; v_next text;
begin
 if v_actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select * into t from private.buklod_action_tasks_v1 where id=p_task for update;
 if not found then raise exception 'Task unavailable' using errcode='42501'; end if;
 v_admin:=private.buklod_action_admin_v1(t.scope_id);
 v_member:=t.assignee_id=v_actor and private.buklod_action_member_v1(t.scope_id,v_actor);
 if not (v_admin or v_member) then raise exception 'Task unavailable' using errcode='42501'; end if;
 if p_version is distinct from t.version then raise exception 'Task changed; reload before retrying' using errcode='40001'; end if;
 if length(coalesce(p_note,''))>4000 then raise exception 'Note is too long'; end if;
 if v_member and t.status in ('open','acknowledged','blocked','revision') then
  if p_action='acknowledge' and t.status='open' then v_next:='acknowledged';
  elsif p_action='block' and length(btrim(coalesce(p_note,'')))>0 then v_next:='blocked';
  elsif p_action='submit' and length(btrim(coalesce(p_note,'')))>0 then v_next:='review'; end if;
 end if;
 if v_admin and t.assignee_id<>v_actor and t.status='review' then
  if p_action='verify' then v_next:='completed';
  elsif p_action='revise' and length(btrim(coalesce(p_note,'')))>0 then v_next:='revision'; end if;
 end if;
 if v_admin and t.status not in ('completed','closed') and p_action='close' and length(btrim(coalesce(p_note,'')))>0 then v_next:='closed'; end if;
 if v_next is null then raise exception 'Action not allowed for this task state' using errcode='42501'; end if;
 update private.buklod_action_tasks_v1 set status=v_next,version=version+1,updated_at=now() where id=t.id;
 insert into private.buklod_action_events_v1(task_id,actor_id,action,note,task_version)
 values(t.id,v_actor,p_action,btrim(coalesce(p_note,'')),t.version+1);
end $$;

create function public.buklod_action_history_v1(p_task uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare t private.buklod_action_tasks_v1%rowtype;
begin
 select * into t from private.buklod_action_tasks_v1 where id=p_task;
 if not found or auth.uid() is null or not(private.buklod_action_admin_v1(t.scope_id) or (t.assignee_id=auth.uid() and private.buklod_action_member_v1(t.scope_id,auth.uid()))) then raise exception 'Task unavailable' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('action',e.action,'note',e.note,'created_at',e.created_at,'actor_id',e.actor_id,'version',e.task_version) order by e.task_version) from private.buklod_action_events_v1 e where e.task_id=t.id),'[]'::jsonb);
end $$;
revoke all on function public.buklod_action_dashboard_v1(uuid,integer,text),public.buklod_action_members_v1(uuid,text),public.buklod_action_assign_v1(uuid,uuid[],text,text,text,text,date),public.buklod_action_transition_v1(uuid,integer,text,text),public.buklod_action_history_v1(uuid) from public,anon;
grant execute on function public.buklod_action_dashboard_v1(uuid,integer,text),public.buklod_action_members_v1(uuid,text),public.buklod_action_assign_v1(uuid,uuid[],text,text,text,text,date),public.buklod_action_transition_v1(uuid,integer,text,text),public.buklod_action_history_v1(uuid) to authenticated;
commit;
