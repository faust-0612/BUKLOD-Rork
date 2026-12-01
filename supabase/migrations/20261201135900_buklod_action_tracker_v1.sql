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
 reminder_enabled boolean not null default false,
 reminder_muted boolean not null default false,
 reminder_pause_until date,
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
   or (s.scope_type='ORGANIZATION' and public.buklod_user_has_scope_roles(a.id,auth.uid(),array['ORG_ADMIN','ADMIN','ORGANIZATION_ADMIN']))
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

-- All personal tasks: no selected-workspace dependency and no inherited admin grants.
create function public.buklod_action_my_tasks_v1(p_offset integer default 0,p_status text default 'open')
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_actor uuid:=auth.uid(); v_result jsonb;
begin
 if v_actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_offset is null or p_offset<0 or p_status is null or p_status not in ('all','open','overdue','review','completed','closed') then raise exception 'Invalid filter'; end if;
 with visible as (
 select t.*,s.name scope_name,coalesce(p.full_name,'Member') assignee_name
 from private.buklod_action_tasks_v1 t join public.buklod_scopes s on s.id=t.scope_id
 left join public.profiles p on p.id=t.assignee_id
 where t.assignee_id=v_actor and private.buklod_action_member_v1(t.scope_id,v_actor)
 ), filtered as (
 select * from visible where p_status='all' or status=p_status
 or (p_status='open' and status in ('open','acknowledged','blocked','revision'))
 or (p_status='overdue' and status in ('open','acknowledged','blocked','revision') and due_date<(now() at time zone 'Asia/Manila')::date)
 ), page as (select * from filtered order by due_date,id offset p_offset limit 100)
 select jsonb_build_object('admin',false,'total',(select count(*) from filtered),
 'tasks',coalesce((select jsonb_agg(to_jsonb(q) order by q.due_date,q.id) from page q),'[]'::jsonb),'scopes','[]'::jsonb) into v_result;
 return v_result;
end $$;

-- Only metadata/aggregate counts across descendant workspaces. Do not leak
-- report contents, member remarks, facial data or attachment paths.
-- The report entitlement gate is retained; unavailable data is never zero.
create function public.buklod_action_report_overview_v1(p_scope uuid,p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s record; v_rows jsonb:='[]'::jsonb; v_faith jsonb; v_report jsonb; v_att jsonb;
begin
 if not private.buklod_action_admin_v1(p_scope) then raise exception 'Action Tracker admin access required' using errcode='42501'; end if;
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>92 then raise exception 'Select a period of at most 93 days'; end if;
 for s in select sc.id,sc.name,sc.scope_type from private.buklod_action_descendants_v1(p_scope) d join public.buklod_scopes sc on sc.id=d.id order by sc.name loop
  v_faith:=null; v_report:=null; v_att:=null;
  -- Faith's existing read authority is deliberately preserved.
  begin
   v_faith:=public.buklod_scope_faith_monitoring_summary_v3(s.id);
   v_faith:=jsonb_build_object('status','available','active_members',v_faith->'active_members','as_of',(now() at time zone 'Asia/Manila')::date,
     'reading_approved',v_faith->'daily_reading'->'approved_today','reading_submitted',v_faith->'daily_reading'->'submitted_today',
     'devotion_approved',v_faith->'devotion'->'approved_today','devotion_submitted',v_faith->'devotion'->'submitted_today');
  exception when others then v_faith:=jsonb_build_object('status','unavailable'); end;
  begin
   if public.buklod_report_scope_entitled_v1(s.id) then
    select jsonb_build_object('status','available','assigned',count(*),
      'submitted',count(*) filter(where a.assignment_status='SUBMITTED'),
      'overdue',count(*) filter(where a.assignment_status not in ('SUBMITTED','CANCELLED','EXCUSED') and a.deadline_at<now()),
      'open_report_actions',(select count(*) from public.buklod_report_actions ra where ra.scope_id=s.id and ra.status not in ('DONE','CANCELLED') and ra.action_type not in ('REASSIGNMENT_REVIEW','SUSPENSION_REVIEW','DISMISSAL_REVIEW') and coalesce(ra.due_at,ra.created_at)>=(p_from::timestamp at time zone 'Asia/Manila') and coalesce(ra.due_at,ra.created_at)<((p_to+1)::timestamp at time zone 'Asia/Manila')))
      into v_report from public.buklod_report_assignments a where a.scope_id=s.id
      and a.deadline_at>=(p_from::timestamp at time zone 'Asia/Manila') and a.deadline_at<((p_to+1)::timestamp at time zone 'Asia/Manila');
   else v_report:=jsonb_build_object('status','not_enabled'); end if;
  exception when others then v_report:=jsonb_build_object('status','unavailable'); end;
  begin
   with events as (
    select e.id from public.attendance_events e where e.scope_id=s.id and e.starts_at>=(p_from::timestamp at time zone 'Asia/Manila') and e.starts_at<((p_to+1)::timestamp at time zone 'Asia/Manila')
   ), logs as (
    select r.event_id,'member:'||r.user_id::text person_key,lower(r.status) status,lower(r.method) method from public.attendance_records r join events e on e.id=r.event_id
    union all
    select r.event_id,'person:'||r.person_id::text,lower(r.status),lower(r.method) from public.attendance_person_records r join events e on e.id=r.event_id
   ), person_events as (
    select event_id,person_key,count(distinct status)>1 conflict,min(status) status,
      bool_or(method in ('qr','face','device_biometric','location')) verified
    from logs group by event_id,person_key
   )
   select jsonb_build_object('status','available','events',(select count(*) from events),'records',count(*),
     'present',count(*) filter(where not conflict and status='present'),'late',count(*) filter(where not conflict and status='late'),
     'absent_recorded',count(*) filter(where not conflict and status='absent'),'excused',count(*) filter(where not conflict and status='excused'),
     'conflicts',count(*) filter(where conflict),'verified',count(*) filter(where not conflict and verified and status in ('present','late')),
     'missing','not_inferred_without_expected_roster','cluster_self_checkins',(select count(distinct (c.user_id,c.checkin_date)) from public.buklod_cluster_attendance c where c.scope_id=s.id and c.checkin_date between p_from and p_to))
     into v_att from person_events;
  exception when others then v_att:=jsonb_build_object('status','unavailable'); end;
  v_rows:=v_rows||jsonb_build_array(jsonb_build_object('scope_id',s.id,'scope_name',s.name,'scope_type',s.scope_type,'faith',v_faith,'report',v_report,'attendance',v_att));
 end loop;
 return v_rows;
end $$;

-- Scope-authorized editing of reminder preference, with audit and optimistic locking.
create function public.buklod_action_reminder_setting_v1(p_task uuid,p_version integer,p_enabled boolean)
returns void language plpgsql security definer set search_path='' as $$
declare t private.buklod_action_tasks_v1%rowtype;
begin
 select * into t from private.buklod_action_tasks_v1 where id=p_task for update;
 if not found or not private.buklod_action_admin_v1(t.scope_id) then raise exception 'Task unavailable' using errcode='42501'; end if;
 if p_version is distinct from t.version then raise exception 'Task changed; reload before retrying' using errcode='40001'; end if;
 if p_enabled is null or t.status in ('completed','closed') then raise exception 'Task reminder is not available'; end if;
 if p_enabled and not (t.source_kind in ('instruction','meeting') or (t.source_kind='faith' and private.buklod_action_evidence_state_v1(t)='missing')) then
  raise exception 'Automatic reminders require a manual task or exact published missing Faith evidence';
 end if;
 if t.reminder_enabled=p_enabled then return; end if;
 update private.buklod_action_tasks_v1 set reminder_enabled=p_enabled,version=version+1,updated_at=now() where id=t.id;
 insert into private.buklod_action_events_v1(task_id,actor_id,action,note,task_version)
 values(t.id,auth.uid(),case when p_enabled then 'reminders_enabled' else 'reminders_disabled' end,'',t.version+1);
end $$;

-- One private notification per recipient per Manila day, including manual send.
-- Exact published missing Faith evidence is checked again at dispatch time.
-- Review/blocked/completed tasks, muted recipients and unknown attendance/report evidence are excluded.
create table private.buklod_action_reminder_dispatch_v1(
 recipient_id uuid not null, local_day date not null, notification_id uuid,
 created_at timestamptz not null default now(), primary key(recipient_id,local_day)
);
alter table private.buklod_action_reminder_dispatch_v1 enable row level security;
revoke all on private.buklod_action_reminder_dispatch_v1 from public,anon,authenticated;
create function private.buklod_action_send_recipient_v1(p_user uuid,p_day date,p_scope uuid default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_receipt uuid; v_count integer; v_inserted integer;
begin
 -- Lock qualifying task rows before rechecking; a concurrent completion waits
 -- until this transaction is ordered, and cannot be misclassified after commit.
 select count(*) into v_count from (
  select t.id from private.buklod_action_tasks_v1 t
  where t.assignee_id=p_user and private.buklod_action_reminder_candidate_v1(t,p_day)
   and ((p_scope is null and t.reminder_enabled) or (p_scope is not null and exists(select 1 from private.buklod_action_descendants_v1(p_scope) d where d.id=t.scope_id)))
  order by t.id for update
 ) locked;
 if v_count=0 then return false; end if;
 insert into private.buklod_action_reminder_dispatch_v1(recipient_id,local_day) values(p_user,p_day) on conflict do nothing;
 get diagnostics v_inserted=row_count;
 if v_inserted=0 then return false; end if;
 v_receipt:=public.buklod_queue_notification_once_v1(p_user,'BUKLOD · Pending action','May nakabinbing action. Buksan ang Mga Dapat Kong Tapusin. Maaari kang mag-submit o humingi ng tulong.','follow_up_action_tracker',jsonb_build_object('scope_id',null),'action-tracker:'||p_day::text);
 -- A null receipt is not a delivered notification. Roll back the reservation
 -- in the caller's per-recipient subtransaction and allow a later retry.
 if v_receipt is null then raise exception 'Notification queue returned no receipt' using errcode='P0001'; end if;
 update private.buklod_action_reminder_dispatch_v1 set notification_id=v_receipt where recipient_id=p_user and local_day=p_day;
 return true;
end $$;
create function public.buklod_action_send_overdue_v1(p_scope uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_day date:=(now() at time zone 'Asia/Manila')::date; r record; v_sent integer:=0; v_failed integer:=0; v_examined integer:=0;
begin
 if not private.buklod_action_admin_v1(p_scope) then raise exception 'Action Tracker admin access required' using errcode='42501'; end if;
 for r in select distinct t.assignee_id from private.buklod_action_tasks_v1 t join private.buklod_action_descendants_v1(p_scope) d on d.id=t.scope_id
  where private.buklod_action_reminder_candidate_v1(t,v_day)
   and not exists(select 1 from private.buklod_action_reminder_dispatch_v1 x where x.recipient_id=t.assignee_id and x.local_day=v_day)
  order by t.assignee_id limit 201
 loop
  if v_examined=200 then
   return jsonb_build_object('queued',v_sent,'failed',v_failed,'batch_limit',200,'more_pending',true);
  end if;
  v_examined:=v_examined+1;
  begin
   if private.buklod_action_send_recipient_v1(r.assignee_id,v_day,p_scope) then v_sent:=v_sent+1; end if;
  exception when others then
   v_failed:=v_failed+1;
   raise warning 'Action Tracker recipient dispatch failed (SQLSTATE %)',SQLSTATE;
  end;
 end loop;
 return jsonb_build_object('queued',v_sent,'failed',v_failed,'batch_limit',200,'more_pending',false);
end $$;
-- Private bounded scheduled worker. Register cron only after isolated DB QA,
-- verified notification navigation and authorized release; never auto-activate
-- this worker merely by applying the schema in the shared production project.
create function private.buklod_action_dispatch_daily_v1()
returns integer language plpgsql security definer set search_path='' as $$
declare v_day date:=(now() at time zone 'Asia/Manila')::date; r record; v_sent integer:=0;
begin
 for r in select distinct t.assignee_id from private.buklod_action_tasks_v1 t
  where t.reminder_enabled and private.buklod_action_reminder_candidate_v1(t,v_day)
   and not exists(select 1 from private.buklod_action_reminder_dispatch_v1 x where x.recipient_id=t.assignee_id and x.local_day=v_day)
  order by t.assignee_id limit 200
 loop
  begin
   if private.buklod_action_send_recipient_v1(r.assignee_id,v_day,null) then v_sent:=v_sent+1; end if;
  exception when others then
   -- Isolate a failed recipient without committing a false daily receipt.
   raise warning 'Action Tracker daily dispatch failed (SQLSTATE %)',SQLSTATE;
  end;
 end loop;
 return v_sent;
end $$;
revoke all on function private.buklod_action_send_recipient_v1(uuid,date,uuid),private.buklod_action_dispatch_daily_v1() from public,anon,authenticated;
revoke all on function public.buklod_action_my_tasks_v1(integer,text),public.buklod_action_report_overview_v1(uuid,date,date),public.buklod_action_reminder_setting_v1(uuid,integer,boolean),public.buklod_action_send_overdue_v1(uuid) from public,anon;
grant execute on function public.buklod_action_my_tasks_v1(integer,text),public.buklod_action_report_overview_v1(uuid,date,date),public.buklod_action_reminder_setting_v1(uuid,integer,boolean),public.buklod_action_send_overdue_v1(uuid) to authenticated;

-- Document intake drafts: only the authorized scope can approve; original binary
-- retention is not claimed. The reviewed transcription and source hash are durable.
create table private.buklod_action_sources_v1(
 id uuid primary key default gen_random_uuid(),scope_id uuid not null references public.buklod_scopes(id),
 source_kind text not null check(source_kind in ('meeting','instruction')), filename text not null check(length(filename) between 1 and 180),
 source_hash text not null check(source_hash ~ '^[0-9a-f]{64}$'),source_text text not null check(length(source_text) between 1 and 30000),
 proposals jsonb not null check(jsonb_typeof(proposals)='array' and jsonb_array_length(proposals) between 0 and 25),
 resolved_keys integer[] not null default '{}',created_by uuid not null,created_at timestamptz not null default now(),
 approved_by uuid,approved_at timestamptz,unique(scope_id,source_hash)
);
create table private.buklod_action_source_links_v1(
 source_id uuid not null references private.buklod_action_sources_v1(id),item_index integer not null,
 task_id uuid not null references private.buklod_action_tasks_v1(id),locator text not null check(length(locator) between 1 and 160),
 linked_by uuid not null,linked_at timestamptz not null default now(),primary key(source_id,item_index)
);
create index buklod_action_source_task_v1 on private.buklod_action_source_links_v1(task_id);
create table private.buklod_action_ai_quota_v1(actor_id uuid not null,local_day date not null,requests integer not null default 1,primary key(actor_id,local_day));
alter table private.buklod_action_sources_v1 enable row level security;
alter table private.buklod_action_source_links_v1 enable row level security;
alter table private.buklod_action_ai_quota_v1 enable row level security;
revoke all on private.buklod_action_sources_v1,private.buklod_action_source_links_v1,private.buklod_action_ai_quota_v1 from public,anon,authenticated;
create function public.buklod_action_intake_reserve_v1(p_scope uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_count integer;
begin
 if not private.buklod_action_admin_v1(p_scope) then raise exception 'Action Tracker admin access required' using errcode='42501'; end if;
 insert into private.buklod_action_ai_quota_v1(actor_id,local_day) values(auth.uid(),(now() at time zone 'Asia/Manila')::date)
 on conflict(actor_id,local_day) do update set requests=private.buklod_action_ai_quota_v1.requests+1 where private.buklod_action_ai_quota_v1.requests<10;
 get diagnostics v_count=row_count;
 return v_count=1;
end $$;
create function public.buklod_action_save_draft_v1(p_scope uuid,p_kind text,p_filename text,p_hash text,p_text text,p_proposals jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d private.buklod_action_sources_v1%rowtype;
begin
 if not private.buklod_action_admin_v1(p_scope) then raise exception 'Action Tracker admin access required' using errcode='42501'; end if;
 insert into private.buklod_action_sources_v1(scope_id,source_kind,filename,source_hash,source_text,proposals,created_by)
 values(p_scope,p_kind,p_filename,p_hash,p_text,p_proposals,auth.uid()) on conflict(scope_id,source_hash) do nothing;
 select * into d from private.buklod_action_sources_v1 where scope_id=p_scope and source_hash=p_hash;
 return jsonb_build_object('id',d.id,'filename',d.filename,'source_text',d.source_text,'proposals',d.proposals,'resolved_keys',d.resolved_keys,'approved_at',d.approved_at);
end $$;
-- Match exact active names only. Ambiguous matches stay in the review queue.
create function public.buklod_action_find_matches_v1(p_scope uuid,p_name text,p_title text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not private.buklod_action_admin_v1(p_scope) then raise exception 'Action Tracker admin access required' using errcode='42501'; end if;
 if length(btrim(coalesce(p_name,''))) not between 1 and 160 then return '[]'::jsonb; end if;
 return coalesce((select jsonb_agg(to_jsonb(x)) from (
 select distinct m.user_id,sc.id scope_id,sc.name scope_name,p.full_name,
 (select jsonb_build_object('id',t.id,'version',t.version,'due_date',t.due_date,'deliverable',t.deliverable,'source_ref',t.source_ref) from private.buklod_action_tasks_v1 t
 where t.scope_id=sc.id and t.assignee_id=m.user_id and lower(btrim(t.title))=lower(btrim(p_title)) and t.status in ('open','acknowledged','blocked','revision') order by t.created_at desc limit 1) existing
 from private.buklod_action_descendants_v1(p_scope) d join public.buklod_scopes sc on sc.id=d.id join public.buklod_scope_memberships m on m.scope_id=sc.id and m.membership_status='ACTIVE'
 join public.profiles p on p.id=m.user_id where lower(btrim(p.full_name))=lower(btrim(p_name))
 order by sc.name,p.full_name,m.user_id limit 25
 ) x),'[]'::jsonb);
end $$;
create function public.buklod_action_approve_source_v1(p_source uuid,p_reviewed_text text,p_items jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d private.buklod_action_sources_v1%rowtype; t private.buklod_action_tasks_v1%rowtype; i jsonb; n integer; v_scope uuid; v_user uuid; v_task uuid; v_existing uuid; v_locator text; v_title text; v_deliverable text; v_due date; v_count integer:=0;
begin
 select * into d from private.buklod_action_sources_v1 where id=p_source for update;
 if not found or not private.buklod_action_admin_v1(d.scope_id) then raise exception 'Source unavailable' using errcode='42501'; end if;
 if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 25 or length(btrim(coalesce(p_reviewed_text,''))) not between 1 and 30000 then raise exception 'Invalid approval'; end if;
 if d.approved_at is not null and p_reviewed_text is distinct from d.source_text then raise exception 'Approved source transcription is immutable'; end if;
 for i in select value from jsonb_array_elements(p_items) loop
  n:=(i->>'index')::integer;v_scope:=(i->>'scope_id')::uuid;v_user:=(i->>'assignee_id')::uuid;
  v_title:=btrim(i->>'title');v_deliverable:=btrim(i->>'deliverable');v_due:=(i->>'due_date')::date;v_locator:=btrim(i->>'locator');v_existing:=nullif(i->>'existing_id','')::uuid;
  if n is null or n<0 or n>=jsonb_array_length(d.proposals) or n=any(d.resolved_keys) then raise exception 'Item already resolved or invalid'; end if;
  if not exists(select 1 from private.buklod_action_descendants_v1(d.scope_id) x where x.id=v_scope) or not private.buklod_action_admin_v1(v_scope) or not private.buklod_action_member_v1(v_scope,v_user) then raise exception 'Assignment outside authorized active membership' using errcode='42501'; end if;
  if coalesce(length(v_locator),0) not between 1 and 160 or coalesce(length(v_title),0) not between 1 and 160 or coalesce(length(v_deliverable),0) not between 1 and 4000 or v_due is null then raise exception 'Complete deliverable, source locator and deadline'; end if;
  -- Serialize same member/scope/title matching for concurrent meeting approvals.
  perform pg_advisory_xact_lock(hashtextextended(v_scope::text||':'||v_user::text||':'||lower(v_title),0));
  if v_existing is not null then
   select * into t from private.buklod_action_tasks_v1 where id=v_existing for update;
   if not found or t.scope_id<>v_scope or t.assignee_id<>v_user or t.status not in ('open','acknowledged','blocked','revision') or t.version is distinct from (i->>'existing_version')::integer then raise exception 'Existing assignment changed; review again'; end if;
   update private.buklod_action_tasks_v1 set title=v_title,deliverable=v_deliverable,due_date=v_due,version=version+1,updated_at=now() where id=t.id;
   insert into private.buklod_action_events_v1(task_id,actor_id,action,note,task_version)
    values(t.id,auth.uid(),'approved_source_update',jsonb_build_object('old_title',t.title,'old_deliverable',t.deliverable,'old_due_date',t.due_date,'new_source',d.id,'locator',v_locator)::text,t.version+1);
   v_task:=t.id;
  else
   if exists(select 1 from private.buklod_action_tasks_v1 t0 where t0.scope_id=v_scope and t0.assignee_id=v_user and lower(btrim(t0.title))=lower(v_title) and t0.status in ('open','acknowledged','blocked','revision','review')) then raise exception 'Matching task already exists; review proposed update'; end if;
   insert into private.buklod_action_tasks_v1(scope_id,assignee_id,assigned_by,title,deliverable,source_kind,source_ref,due_date)
    values(v_scope,v_user,auth.uid(),v_title,v_deliverable,d.source_kind,'doc:'||d.id::text||':'||v_locator,v_due) returning id into v_task;
   insert into private.buklod_action_events_v1(task_id,actor_id,action,task_version) values(v_task,auth.uid(),'assigned_from_approved_source',1);
  end if;
  insert into private.buklod_action_source_links_v1(source_id,item_index,task_id,locator,linked_by) values(d.id,n,v_task,v_locator,auth.uid());
  d.resolved_keys:=array_append(d.resolved_keys,n);v_count:=v_count+1;
 end loop;
 update private.buklod_action_sources_v1 set source_text=p_reviewed_text,resolved_keys=d.resolved_keys,approved_at=coalesce(approved_at,now()),approved_by=coalesce(approved_by,auth.uid()) where id=d.id;
 return jsonb_build_object('approved',v_count,'resolved_keys',d.resolved_keys,'remaining',jsonb_array_length(d.proposals)-cardinality(d.resolved_keys));
end $$;
create function public.buklod_action_recall_v1(p_scope uuid,p_limit integer default 3)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not private.buklod_action_admin_v1(p_scope) then raise exception 'Action Tracker admin access required' using errcode='42501'; end if;
 if p_limit is null or p_limit not between 1 and 20 then raise exception 'Invalid meeting limit'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'filename',d.filename,'scope_name',s.name,'approved_at',d.approved_at,'approved_text',d.source_text,
 'unresolved_items',jsonb_array_length(d.proposals)-cardinality(d.resolved_keys),
 'tasks',coalesce((select jsonb_agg(jsonb_build_object('task_id',t.id,'title',t.title,'deliverable',t.deliverable,'status',t.status,'due_date',t.due_date,'assignee_name',coalesce(p.full_name,'Member'),'locator',l.locator,'updated_at',t.updated_at) order by t.due_date,t.id)
 from private.buklod_action_source_links_v1 l join private.buklod_action_tasks_v1 t on t.id=l.task_id left join public.profiles p on p.id=t.assignee_id where l.source_id=d.id and private.buklod_action_admin_v1(t.scope_id)),'[]'::jsonb)) order by d.approved_at desc,d.id)
 from (select x.* from private.buklod_action_sources_v1 x join private.buklod_action_descendants_v1(p_scope) ds on ds.id=x.scope_id where x.approved_at is not null and x.source_kind='meeting' order by x.approved_at desc,x.id limit p_limit) d join public.buklod_scopes s on s.id=d.scope_id),'[]'::jsonb);
end $$;
revoke all on function public.buklod_action_intake_reserve_v1(uuid),public.buklod_action_save_draft_v1(uuid,text,text,text,text,jsonb),public.buklod_action_find_matches_v1(uuid,text,text),public.buklod_action_approve_source_v1(uuid,text,jsonb),public.buklod_action_recall_v1(uuid,integer) from public,anon;
grant execute on function public.buklod_action_intake_reserve_v1(uuid),public.buklod_action_save_draft_v1(uuid,text,text,text,text,jsonb),public.buklod_action_find_matches_v1(uuid,text,text),public.buklod_action_approve_source_v1(uuid,text,jsonb),public.buklod_action_recall_v1(uuid,integer) to authenticated;
-- Recipient eligibility must not depend on a scheduler's absent auth.uid().
-- An administrator's visibility of Faith cards never obligates another member.
create function private.buklod_action_member_faith_eligible_v1(p_scope uuid,p_user uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select private.buklod_action_member_v1(p_scope,p_user)
 and exists(select 1 from public.profiles p where p.id=p_user and p.is_active=true)
 and exists(select 1 from public.buklod_scopes s where s.id=p_scope and (
  (s.scope_type='ORGANIZATION' and lower(coalesce(s.metadata->>'faith_content_mandatory','false')) in ('true','1','yes','on'))
  or exists(select 1 from public.buklod_user_preferences u where u.user_id=p_user and u.show_faith_content=true)
 ))
$$;
revoke all on function private.buklod_action_member_faith_eligible_v1(uuid,uuid) from public,anon,authenticated;

-- Exact source proof adapters. Never infer spiritual compliance or absence
-- from free text, a missing record, or an AI conclusion.
create function private.buklod_action_evidence_state_v1(t private.buklod_action_tasks_v1)
returns text language plpgsql stable security definer set search_path='' as $$
declare v_ref uuid; v_status text; v_count integer; v_conflict boolean; v_verified boolean;
begin
 if not private.buklod_action_member_v1(t.scope_id,t.assignee_id) then return 'unknown'; end if;
 if t.source_kind not in ('faith','attendance','cluster_report') then return 'manual'; end if;
 if t.source_kind='faith' and not private.buklod_action_member_faith_eligible_v1(t.scope_id,t.assignee_id) then return 'unknown'; end if;
 if t.source_ref !~ '^(faith-reading|faith-devotion|attendance-event|report-assignment):[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then return 'unknown'; end if;
 v_ref:=split_part(t.source_ref,':',2)::uuid;
 if t.source_kind='faith' and t.source_ref like 'faith-reading:%' then
  if not exists(select 1 from public.daily_bible_assignments a where a.id=v_ref and a.is_published=true) then return 'unknown'; end if;
  select coalesce(a.status,case s.status when 'approved' then 'APPROVED' when 'rejected' then 'REJECTED' else 'PENDING' end)
   into v_status from public.daily_bible_submissions s
   left join lateral(select x.status from public.buklod_scope_formation_approvals_v2 x where x.learner_id=s.user_id and x.item_id=s.id and x.item_kind='DAILY_READING' and x.scope_id=s.cluster_id order by x.created_at desc limit 1)a on true
   where s.user_id=t.assignee_id and s.assignment_id=v_ref order by s.submitted_at desc limit 1;
  return case when v_status='APPROVED' then 'verified' when v_status in ('PENDING','EVALUATING') then 'checking' when v_status='REJECTED' then 'revision' else 'missing' end;
 elsif t.source_kind='faith' and t.source_ref like 'faith-devotion:%' then
  if not exists(select 1 from public.devotionals d where d.id=v_ref and d.is_published=true) then return 'unknown'; end if;
  select coalesce(a.status,case s.status when 'approved' then 'APPROVED' when 'rejected' then 'REJECTED' else 'PENDING' end)
   into v_status from public.devotional_reward_submissions s
   left join lateral(select x.status from public.buklod_scope_formation_approvals_v2 x where x.learner_id=s.user_id and x.item_id=s.id and x.item_kind='DAILY_DEVOTION' and x.scope_id=t.scope_id order by x.created_at desc limit 1)a on true
   where s.user_id=t.assignee_id and s.devotional_id=v_ref order by s.submitted_at desc limit 1;
  return case when v_status='APPROVED' then 'verified' when v_status in ('PENDING','EVALUATING') then 'checking' when v_status='REJECTED' then 'revision'
   when exists(select 1 from public.devotional_completions c where c.user_id=t.assignee_id and c.devotional_id=v_ref) then 'checking' else 'missing' end;
 elsif t.source_kind='attendance' and t.source_ref like 'attendance-event:%' then
  if not exists(select 1 from public.attendance_events e where e.id=v_ref and e.scope_id=t.scope_id) then return 'unknown'; end if;
  select count(*),count(distinct lower(r.status))>1,bool_or(lower(r.status) in ('present','late') and lower(r.method) in ('qr','face','device_biometric','location'))
  into v_count,v_conflict,v_verified from public.attendance_records r where r.event_id=v_ref and r.user_id=t.assignee_id;
  return case when v_conflict then 'conflict' when v_verified then 'verified' when v_count>0 then 'checking' else 'unknown' end;
 elsif t.source_kind='cluster_report' and t.source_ref like 'report-assignment:%' then
  if not public.buklod_report_scope_entitled_v1(t.scope_id) then return 'unknown'; end if;
  if not exists(select 1 from public.buklod_report_assignments a where a.id=v_ref and a.scope_id=t.scope_id and a.assignee_user_id=t.assignee_id) then return 'unknown'; end if;
  select s.submission_status into v_status from public.buklod_report_submissions s where s.assignment_id=v_ref and s.scope_id=t.scope_id and s.submitter_user_id=t.assignee_id order by s.current_version_no desc,s.updated_at desc limit 1;
  return case when v_status in ('APPROVED','AUTO_APPROVED') then 'verified' when v_status in ('SUBMITTED','PROCESSING','NEEDS_REVIEW') then 'checking' when v_status in ('NEEDS_REVISION','REJECTED') then 'revision' when v_status is null or v_status='DRAFT' then 'missing' else 'unknown' end;
 end if;
 return 'unknown';
end $$;
revoke all on function private.buklod_action_evidence_state_v1(private.buklod_action_tasks_v1) from public,anon,authenticated;

create function private.buklod_action_reminder_candidate_v1(t private.buklod_action_tasks_v1,p_day date)
returns boolean language plpgsql stable security definer set search_path='' as $$
begin
 if t.reminder_muted or (t.reminder_pause_until is not null and t.reminder_pause_until>=p_day)
  or t.status not in ('open','acknowledged','revision') or t.due_date>=p_day
  or not private.buklod_action_member_v1(t.scope_id,t.assignee_id) then return false; end if;
 if t.source_kind in ('instruction','meeting') then return true; end if;
 if t.source_kind='faith' then return private.buklod_action_evidence_state_v1(t)='missing'; end if;
 return false;
exception when others then return false; -- missing evidence is not evidence of noncompliance
end $$;
revoke all on function private.buklod_action_reminder_candidate_v1(private.buklod_action_tasks_v1,date) from public,anon,authenticated;

-- Member-owned pause and mute; the admin's enabled flag never overrides these.
create function public.buklod_action_personal_reminder_v1(p_task uuid,p_version integer,p_mode text)
returns void language plpgsql security definer set search_path='' as $$
declare t private.buklod_action_tasks_v1%rowtype; v_mute boolean; v_pause date;
begin
 select * into t from private.buklod_action_tasks_v1 where id=p_task for update;
 if not found or auth.uid() is null or t.assignee_id<>auth.uid() or not private.buklod_action_member_v1(t.scope_id,auth.uid()) then raise exception 'Task unavailable' using errcode='42501'; end if;
 if p_version is distinct from t.version then raise exception 'Task changed; reload before retrying' using errcode='40001'; end if;
 if p_mode is null or p_mode not in ('mute','resume','pause_7_days') or t.status in ('completed','closed') then raise exception 'Reminder setting unavailable'; end if;
 v_mute:=p_mode='mute';v_pause:=case when p_mode='pause_7_days' then (now() at time zone 'Asia/Manila')::date+7 else null end;
 if t.reminder_muted=v_mute and t.reminder_pause_until is not distinct from v_pause then return; end if;
 update private.buklod_action_tasks_v1 set reminder_muted=v_mute,reminder_pause_until=v_pause,version=version+1,updated_at=now() where id=t.id;
 insert into private.buklod_action_events_v1(task_id,actor_id,action,note,task_version) values(t.id,auth.uid(),'personal_reminder_'||p_mode,coalesce(v_pause::text,''),t.version+1);
end $$;
revoke all on function public.buklod_action_personal_reminder_v1(uuid,integer,text) from public,anon;
grant execute on function public.buklod_action_personal_reminder_v1(uuid,integer,text) to authenticated;


-- Actor-bound reconciliation: exact proof only; do not award points or modify
-- canonical Faith/Attendance/Report records. Keep unresolved conflicts visible.
create function public.buklod_action_reconcile_v1(p_scope uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare t private.buklod_action_tasks_v1%rowtype; v_actor uuid:=auth.uid(); v_admin boolean:=false; v_proof text; v_next text; v_completed integer:=0; v_review integer:=0; v_unknown integer:=0;
begin
 if v_actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_scope is not null then
  v_admin:=private.buklod_action_admin_v1(p_scope);
  if not(v_admin or private.buklod_action_member_v1(p_scope,v_actor)) then raise exception 'Action Tracker access required' using errcode='42501'; end if;
 end if;
 for t in select x.* from private.buklod_action_tasks_v1 x where x.source_kind in ('faith','attendance','cluster_report') and x.status not in ('completed','closed')
  and ((v_admin and exists(select 1 from private.buklod_action_descendants_v1(p_scope)d where d.id=x.scope_id))
   or (x.assignee_id=v_actor and (p_scope is null or x.scope_id=p_scope) and private.buklod_action_member_v1(x.scope_id,v_actor)))
  order by x.updated_at,x.id limit 200 for update skip locked
 loop
  begin
   v_proof:=private.buklod_action_evidence_state_v1(t);
  exception when others then
   v_proof:='unknown';
  end;
  v_next:=null;
  if v_proof='verified' then v_next:='completed';v_completed:=v_completed+1;
  elsif v_proof='checking' and t.status in ('open','acknowledged','revision') then v_next:='review';v_review:=v_review+1;
  elsif v_proof='revision' and t.status='review' then v_next:='revision';
  elsif v_proof in ('unknown','conflict') then v_unknown:=v_unknown+1; end if;
  if v_next is not null and v_next<>t.status then
   update private.buklod_action_tasks_v1 set status=v_next,version=version+1,updated_at=now() where id=t.id;
   insert into private.buklod_action_events_v1(task_id,actor_id,action,note,task_version) values(t.id,v_actor,'canonical_evidence_recheck',v_proof||' · '||t.source_ref,t.version+1);
  end if;
 end loop;
 return jsonb_build_object('verified_completed',v_completed,'for_review',v_review,'unknown_or_conflict',v_unknown,'batch_limit',200);
end $$;
revoke all on function public.buklod_action_reconcile_v1(uuid) from public,anon;
grant execute on function public.buklod_action_reconcile_v1(uuid) to authenticated;

-- Daily published assignment suggestions for explicit active membership;
-- each current canonical record is rechecked when an admin approves the batch.
create function public.buklod_action_faith_suggestions_v1(p_scope uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_day date:=(now() at time zone 'Asia/Manila')::date; v_reading uuid; v_devotion uuid; v_result jsonb;
begin
 if not private.buklod_action_admin_v1(p_scope) then raise exception 'Action Tracker admin access required' using errcode='42501'; end if;
 select a.id into v_reading from public.daily_bible_assignments a where a.is_published=true and a.reading_date=v_day order by a.created_at desc limit 1;
 select d.id into v_devotion from public.devotionals d join public.devotional_series ds on ds.id=d.series_id and ds.is_published=true and ds.title like 'BUKLOD Daily Devotion%' where d.is_published=true and d.publish_date=v_day order by d.created_at desc limit 1;
 with roster as (
 select distinct m.scope_id,m.user_id,s.name scope_name,coalesce(p.full_name,'Member') member_name
 from private.buklod_action_descendants_v1(p_scope)d join public.buklod_scopes s on s.id=d.id join public.buklod_scope_memberships m on m.scope_id=s.id and m.membership_status='ACTIVE' join public.profiles p on p.id=m.user_id and p.is_active=true
 where coalesce(public.buklod_should_show_faith_content(s.id),false)
 and public.buklod_scope_can_access_v1(s.id)
 and private.buklod_action_member_faith_eligible_v1(s.id,m.user_id)
 ), candidates as (
 select r.*,v_reading assignment_id,'reading' metric,'faith-reading:'||v_reading::text source_ref from roster r where v_reading is not null and not exists(select 1 from public.daily_bible_submissions x where x.user_id=r.user_id and x.assignment_id=v_reading)
 union all
 select r.*,v_devotion,'devotion','faith-devotion:'||v_devotion::text from roster r where v_devotion is not null and not exists(select 1 from public.devotional_reward_submissions x where x.user_id=r.user_id and x.devotional_id=v_devotion) and not exists(select 1 from public.devotional_completions c where c.user_id=r.user_id and c.devotional_id=v_devotion)
 ), deduped as (select c.*,count(*) over(partition by user_id,metric) as scope_matches from candidates c),
 eligible as (select d.* from deduped d where not exists(select 1 from private.buklod_action_tasks_v1 t where t.assignee_id=d.user_id and t.source_kind='faith' and t.source_ref=d.source_ref))
 select jsonb_build_object('date',v_day,'reading_published',v_reading is not null,'devotion_published',v_devotion is not null,'total',(select count(*) from eligible),
 'items',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from eligible order by scope_name,member_name,metric limit 100)x),'[]'::jsonb)) into v_result;
 return v_result;
end $$;
create function public.buklod_action_approve_faith_v1(p_scope uuid,p_items jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_day date:=(now() at time zone 'Asia/Manila')::date; r jsonb; v_scope uuid; v_user uuid; v_source text; v_title text; v_result jsonb; t private.buklod_action_tasks_v1%rowtype; v_created integer:=0; v_skipped integer:=0;
begin
 if not private.buklod_action_admin_v1(p_scope) then raise exception 'Action Tracker admin access required' using errcode='42501'; end if;
 if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 100 then raise exception 'Select 1–100 reviewed suggestions'; end if;
 for r in select value from jsonb_array_elements(p_items) loop
  v_scope:=(r->>'scope_id')::uuid;v_user:=(r->>'user_id')::uuid;v_source:=r->>'source_ref';
  if not exists(select 1 from private.buklod_action_descendants_v1(p_scope)d where d.id=v_scope) or not private.buklod_action_member_v1(v_scope,v_user) or not exists(select 1 from public.profiles p where p.id=v_user and p.is_active=true) then raise exception 'Assignment outside active workspace' using errcode='42501'; end if;
  if not coalesce(public.buklod_should_show_faith_content(v_scope),false) or not public.buklod_scope_can_access_v1(v_scope) or not private.buklod_action_member_faith_eligible_v1(v_scope,v_user) then raise exception 'Faith monitoring is unavailable for this recipient or workspace' using errcode='42501'; end if;
  -- Ensure the supplied ID is today's canonical published assignment, not an
  -- arbitrary historical ID or another activity invented by a client.
  if v_source like 'faith-reading:%' then
   if v_source is distinct from (select 'faith-reading:'||a.id::text from public.daily_bible_assignments a where a.is_published=true and a.reading_date=v_day order by a.created_at desc limit 1) then v_skipped:=v_skipped+1;continue;end if;
   v_title:='Daily Reading · '||v_day::text;
  elsif v_source like 'faith-devotion:%' then
   if v_source is distinct from (select 'faith-devotion:'||d.id::text from public.devotionals d join public.devotional_series ds on ds.id=d.series_id and ds.is_published=true and ds.title like 'BUKLOD Daily Devotion%' where d.is_published=true and d.publish_date=v_day order by d.created_at desc limit 1) then v_skipped:=v_skipped+1;continue;end if;
   v_title:='Daily Devotion · '||v_day::text;
  else v_skipped:=v_skipped+1;continue;end if;
  t.scope_id:=v_scope;t.assignee_id:=v_user;t.source_kind:='faith';t.source_ref:=v_source;
  perform pg_advisory_xact_lock(hashtextextended(v_user::text||':'||v_source,0));
  if private.buklod_action_evidence_state_v1(t)<>'missing' or exists(select 1 from private.buklod_action_tasks_v1 x where x.assignee_id=v_user and x.source_kind='faith' and x.source_ref=v_source) then v_skipped:=v_skipped+1;continue;end if;
  v_result:=public.buklod_action_assign_v1(v_scope,array[v_user],v_title,'Open the published BUKLOD activity and submit the required response. Contact your leader if help is needed.','faith',v_source,v_day);
  if coalesce((v_result->>'created')::int,0)=1 then
   update private.buklod_action_tasks_v1 set reminder_enabled=true,version=version+1,updated_at=now()
    where scope_id=v_scope and assignee_id=v_user and source_kind='faith' and source_ref=v_source and title=v_title
    returning * into t;
   insert into private.buklod_action_events_v1(task_id,actor_id,action,note,task_version) values(t.id,auth.uid(),'reminders_enabled','Reviewed exact Faith assignment',t.version);
  end if;
  v_created:=v_created+coalesce((v_result->>'created')::int,0);
 end loop;
 return jsonb_build_object('created',v_created,'skipped_due_to_latest_status',v_skipped);
end $$;
revoke all on function public.buklod_action_faith_suggestions_v1(uuid),public.buklod_action_approve_faith_v1(uuid,jsonb) from public,anon;
grant execute on function public.buklod_action_faith_suggestions_v1(uuid),public.buklod_action_approve_faith_v1(uuid,jsonb) to authenticated;
commit;
