-- DEV-only additive reminder delivery; no points, sanctions, assessment access or public posts.
-- Uses the existing notification queue. No job or cutover is activated by installation.
begin;
create table private.buklod_mentee_reminder_cutover_v1(
 singleton boolean primary key default true check(singleton), enabled boolean not null default false
);
insert into private.buklod_mentee_reminder_cutover_v1 values(true,false);
create table private.buklod_mentee_reminder_delivery_v1(
 mentor_id uuid not null references auth.users(id),
 scope_id uuid not null references public.buklod_scopes(id),
 last_checked date, last_sent date, last_severity integer not null default 0 check(last_severity between 0 and 4),
 primary key(mentor_id,scope_id)
);
alter table private.buklod_mentee_reminder_cutover_v1 enable row level security;
alter table private.buklod_mentee_reminder_delivery_v1 enable row level security;
revoke all on private.buklod_mentee_reminder_cutover_v1,private.buklod_mentee_reminder_delivery_v1 from public,anon,authenticated,service_role;
-- Trusted scheduler only. One bounded batch; only one delivery per scope/day and
-- at most weekly unless severity escalates. No learner IDs, names or faith details in push.
create function public.buklod_dispatch_mentee_reminders_v1(p_limit integer default 25)
returns jsonb language plpgsql security definer set search_path='' as $dispatch$
declare today date:=(now() at time zone 'Asia/Manila')::date; r record; report jsonb;
 severity integer; notified uuid; checked integer:=0; sent integer:=0; failures integer:=0;
begin
 if not exists(select 1 from private.buklod_mentee_reminder_cutover_v1 where singleton and enabled) then
  return jsonb_build_object('status','disabled'); end if;
 if not pg_try_advisory_xact_lock(hashtextextended('buklod:mentee-reminder:v1',0)) then
  return jsonb_build_object('status','busy'); end if;
 for r in
  select distinct ra.user_id mentor_id,ra.scope_id,d.last_checked,d.last_sent,d.last_severity
  from public.buklod_scope_role_assignments ra
  join public.buklod_scopes sc on sc.id=ra.scope_id and sc.scope_type='CLUSTER' and sc.status='ACTIVE'
  join public.profiles p on p.id=ra.user_id and p.is_active and p.user_deactivated_at is null
  join public.buklod_user_preferences pref on pref.user_id=ra.user_id and pref.show_faith_content is true
  left join private.buklod_mentee_reminder_delivery_v1 d on d.mentor_id=ra.user_id and d.scope_id=ra.scope_id
  where ra.status='ACTIVE' and ra.role_key in ('ADMIN','CLUSTER_ADMIN')
  and public.buklod_user_is_active_scope_member(ra.scope_id,ra.user_id)
  and coalesce(public.has_capability(ra.user_id,'mentor'),false)
  and exists(select 1 from public.mentor_assignments ma where ma.mentor_id=ra.user_id and ma.is_active and public.buklod_user_is_active_scope_member(ra.scope_id,ma.disciple_id))
  and (d.last_checked is null or d.last_checked<today)
  order by d.last_checked nulls first,ra.user_id,ra.scope_id limit greatest(1,least(coalesce(p_limit,25),50))
 loop
  begin
   report:=private.buklod_cluster_mentee_progress_for_actor_v1(r.scope_id,r.mentor_id);
   select coalesce(max(case j.item->>'status' when 'review' then 4 when 'urgent' then 3 when 'priority' then 2 when 'follow_up' then 1 else 0 end),0)
   into severity from jsonb_array_elements(coalesce(report->'learners','[]'::jsonb)) as j(item);
   notified:=null;
   if report->>'status'='ok' and severity>0 and (r.last_sent is null or r.last_sent<today)
   and (r.last_sent is null or r.last_sent<=today-7 or severity>coalesce(r.last_severity,0)) then
    notified:=public.buklod_queue_notification_once_v1(r.mentor_id,'BUKLOD reminder','You have follow-ups to review. Open your Cluster Home.','formation_mentee_follow_up',
      jsonb_build_object('scope_id',r.scope_id),'mentee-follow-up:v1:'||r.mentor_id::text||':'||r.scope_id::text||':'||today::text);
   end if;
   insert into private.buklod_mentee_reminder_delivery_v1(mentor_id,scope_id,last_checked,last_sent,last_severity)
   values(r.mentor_id,r.scope_id,today,case when notified is not null then today else r.last_sent end,
    case when notified is not null then severity when severity=0 then 0 else coalesce(r.last_severity,0) end)
   on conflict(mentor_id,scope_id) do update set last_checked=excluded.last_checked,last_sent=excluded.last_sent,last_severity=excluded.last_severity;
   checked:=checked+1;if notified is not null then sent:=sent+1;end if;
  exception when others then
   -- Roll back any partial queue write. Mark this day to avoid a poisoned row starving the batch.
   insert into private.buklod_mentee_reminder_delivery_v1(mentor_id,scope_id,last_checked)
   values(r.mentor_id,r.scope_id,today) on conflict(mentor_id,scope_id) do update set last_checked=excluded.last_checked;
   failures:=failures+1;
  end;
 end loop;
 return jsonb_build_object('status','processed','checked',checked,'sent',sent,'errors',failures);
end; $dispatch$;
revoke all on function public.buklod_dispatch_mentee_reminders_v1(integer) from public,anon,authenticated;
grant execute on function public.buklod_dispatch_mentee_reminders_v1(integer) to service_role;
-- Explicit service-side release step (after full authenticated fixtures and exact production RC):
-- select cron.schedule('buklod-mentee-reminders-v1','*/15 0-11 * * *','select public.buklod_dispatch_mentee_reminders_v1(25)');
-- Then independently approve cutover flag. Cron UTC 00:00–11:59 = Manila 08:00–19:59.
commit;
