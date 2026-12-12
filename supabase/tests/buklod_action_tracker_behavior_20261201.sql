-- Run only after loading the disposable fixture and Action Tracker migration.
begin;
do $acl$
begin
  if has_function_privilege('anon','public.buklod_action_dashboard_v1(uuid,integer,text)','EXECUTE')
     or has_table_privilege('authenticated','private.buklod_action_tasks_v1','SELECT') then
    raise exception 'Tracker entries must use authenticated scoped RPCs';
  end if;

end
$acl$;
set local role authenticated;
do $test$
declare
  org constant uuid := '00000000-0000-0000-0000-000000000001';
  cluster constant uuid := '00000000-0000-0000-0000-000000000003';
  outsider_scope constant uuid := '00000000-0000-0000-0000-000000000004';
  admin constant uuid := '00000000-0000-0000-0000-000000000011';
  member constant uuid := '00000000-0000-0000-0000-000000000012';
  other_member constant uuid := '00000000-0000-0000-0000-000000000013';
  result jsonb;
  task_id uuid;
  draft_id uuid;
begin
  perform set_config('request.jwt.claim.sub', admin::text, true);
  result := public.buklod_action_assign_v1(cluster, array[member], 'Meeting follow-up', 'Send report', 'meeting', 'Minutes 1', current_date);
  if result->>'created' is distinct from '1' then raise exception 'Expected one assignment'; end if;
  result := public.buklod_action_assign_v1(cluster, array[member], 'Meeting follow-up', 'Send report', 'meeting', 'Minutes 1', current_date);
  if result->>'existing' is distinct from '1' then raise exception 'Repeated assignment must deduplicate'; end if;

  result := public.buklod_action_dashboard_v1(org);
  if jsonb_array_length(result->'scopes') <> 3 or result->>'total' is distinct from '1' then
    raise exception 'Organization view must include only its descendants';
  end if;
  task_id := (result->'tasks'->0->>'id')::uuid;
  begin
    perform public.buklod_action_dashboard_v1(outsider_scope);
    raise exception 'Unauthorized organization dashboard returned';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', other_member::text, true);
  if public.buklod_action_dashboard_v1(cluster)->>'total' is distinct from '0' then
    raise exception 'Another member saw a private assignment';
  end if;
  begin
    perform public.buklod_action_history_v1(task_id);
    raise exception 'Another member saw private history';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', member::text, true);
  perform public.buklod_action_transition_v1(task_id, 1, 'submit', 'Report completed and filed');
  begin
    perform public.buklod_action_transition_v1(task_id, 2, 'verify');
    raise exception 'Member verified own work';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', admin::text, true);
  begin
    perform public.buklod_action_transition_v1(task_id, 1, 'verify');
    raise exception 'Stale transition accepted';
  exception when serialization_failure then null;
  end;
  perform public.buklod_action_transition_v1(task_id, 2, 'verify');
  result := public.buklod_action_dashboard_v1(org, 0, 'completed');
  if result->>'total' is distinct from '1' or jsonb_array_length(public.buklod_action_history_v1(task_id)) <> 3 then
    raise exception 'Verification must retain assignment, submission and verification history';
  end if;
  if exists(select 1 from jsonb_array_elements(public.buklod_action_history_v1(task_id)) e
            where e->>'action'='acknowledge') then
    raise exception 'Completion without recipient acknowledgment created a receipt';
  end if;
  result := public.buklod_action_save_draft_v1(
    org, 'meeting', 'minutes.txt', repeat('a',64), 'Submit the July attendance report', '[{}]'::jsonb);
  draft_id := (result->>'id')::uuid;
  if public.buklod_action_recall_v1(org) <> '[]'::jsonb then
    raise exception 'Draft appeared in approved meeting memory';
  end if;
  result := public.buklod_action_approve_source_v1(draft_id, 'Submit the July attendance report',
    jsonb_build_array(jsonb_build_object('index',0,'scope_id',cluster,'assignee_id',member,
      'title','July attendance','deliverable','Submit the July attendance report',
      'due_date',current_date,'locator','Agenda 1')));
  if result->>'approved' is distinct from '1'
     or public.buklod_action_recall_v1(org)->0->'tasks'->0->>'locator' is distinct from 'Agenda 1' then
    raise exception 'Approved meeting and source-linked assignment must be recalled';
  end if;
  perform set_config('request.jwt.claim.sub', other_member::text, true);
  begin
    perform public.buklod_action_recall_v1(org);
    raise exception 'Unauthorized member recalled private meeting text';
  exception when insufficient_privilege then null;
  end;

end
$test$;
-- Reminder queue failure must not abort another recipient or reserve a false receipt.
reset role;
set local role authenticated;
do $reminders$
declare
 org constant uuid:='00000000-0000-0000-0000-000000000001';
 cluster constant uuid:='00000000-0000-0000-0000-000000000003';
 admin constant uuid:='00000000-0000-0000-0000-000000000011';
 member constant uuid:='00000000-0000-0000-0000-000000000012';
 other_member constant uuid:='00000000-0000-0000-0000-000000000013';
 result jsonb;
 task_id uuid;
 due date:=(now() at time zone 'Asia/Manila')::date-1;
begin
 perform set_config('request.jwt.claim.sub',admin::text,true);
 perform public.buklod_action_assign_v1(cluster,array[member,other_member],'Reminder fixture','Submit action','instruction','Fixture 1',due);
 perform public.buklod_action_assign_v1(cluster,array[member],'Faith evidence required','Review canonical evidence','faith','Fixture 2',due);
 perform set_config('buklod.fixture_queue_mode','null',true);
 result:=public.buklod_action_send_overdue_v1(org);
 if result->>'queued' is distinct from '1' or result->>'failed' is distinct from '1' then
  raise exception 'Null receipt must fail independently and not block next recipient';
 end if;
 perform set_config('buklod.fixture_queue_mode','error',true);
 result:=public.buklod_action_send_overdue_v1(org);
 if result->>'queued' is distinct from '0' or result->>'failed' is distinct from '1' then
  raise exception 'Queue exception should remain retryable and must not duplicate successful recipient';
 end if;
 perform set_config('buklod.fixture_queue_mode','ok',true);
 result:=public.buklod_action_send_overdue_v1(org);
 if result->>'queued' is distinct from '1' or result->>'failed' is distinct from '0' then
  raise exception 'Previously failed reminder must retry successfully';
 end if;
 result:=public.buklod_action_send_overdue_v1(org);
 if result->>'queued' is distinct from '0' or result->>'failed' is distinct from '0' then
  raise exception 'Repeated send should be idempotent for the Manila day';
 end if;
 select (q->>'id')::uuid into task_id
 from jsonb_array_elements(public.buklod_action_dashboard_v1(org,0,'all')->'tasks') q
 where q->>'title'='Faith evidence required';
 begin
  perform public.buklod_action_reminder_setting_v1(task_id,1,true);
  raise exception 'External-evidence task auto reminder enabled';
 exception when raise_exception then
  if SQLERRM='External-evidence task auto reminder enabled' then raise; end if;
 end;
 perform set_config('request.jwt.claim.sub',member::text,true);
 begin
  perform public.buklod_action_send_overdue_v1(org);
  raise exception 'Member invoked organization bulk reminder';
 exception when insufficient_privilege then null;
 end;
end
$reminders$;
reset role;
do $receipts$
begin
 if (select count(*) from private.buklod_action_reminder_dispatch_v1)<>2
 or (select count(*) from public.action_tracker_fixture_notifications)<>2
 or exists(select 1 from private.buklod_action_reminder_dispatch_v1 where notification_id is null)
 then raise exception 'Expected exactly two valid receipts without duplicate notifications'; end if;
 if has_function_privilege('authenticated','private.buklod_action_dispatch_daily_v1()','EXECUTE')
 or has_function_privilege('anon','private.buklod_action_dispatch_daily_v1()','EXECUTE')
 then raise exception 'Scheduled worker is callable by an app role'; end if;
end
$receipts$;

-- Canonical evidence approval must be based on exact current records. Use
-- owner role only to seed synthetic proof, authenticated role for RPCs.
set local role authenticated;
do $canonical$
declare
 org constant uuid:='00000000-0000-0000-0000-000000000001';
 cluster constant uuid:='00000000-0000-0000-0000-000000000003';
 admin constant uuid:='00000000-0000-0000-0000-000000000011';
 member constant uuid:='00000000-0000-0000-0000-000000000012';
 other_member constant uuid:='00000000-0000-0000-0000-000000000013';
 v_result jsonb; v_item jsonb; v_due date:=(now() at time zone 'Asia/Manila')::date;
begin
 perform set_config('request.jwt.claim.sub',admin::text,true);
 v_result:=public.buklod_action_faith_suggestions_v1(org);
 if v_result->>'total' is distinct from '2' then raise exception 'Expected two eligible published-reading suggestions'; end if;
 select value into v_item from jsonb_array_elements(v_result->'items') where value->>'user_id'=member::text;
 if v_item->>'scope_id' is distinct from cluster::text then raise exception 'Expected explicit Faith-enabled workspace'; end if;
 v_result:=public.buklod_action_approve_faith_v1(org,jsonb_build_array(v_item));
 if v_result->>'created' is distinct from '1' then raise exception 'Expected reviewed Faith task'; end if;
 v_result:=public.buklod_action_approve_faith_v1(org,jsonb_build_array(v_item));
 if v_result->>'created' is distinct from '0' then raise exception 'Duplicate Faith task'; end if;
 perform public.buklod_action_assign_v1(cluster,array[member],'Attendance fixture','Attend','attendance','attendance-event:00000000-0000-0000-0000-000000000022',v_due);
 perform public.buklod_action_assign_v1(cluster,array[member],'Report fixture','Submit report','cluster_report','report-assignment:00000000-0000-0000-0000-000000000023',v_due);
 perform set_config('request.jwt.claim.sub',other_member::text,true);
 begin
  perform public.buklod_action_faith_suggestions_v1(org);
  raise exception 'Unprivileged Faith suggestion access';
 exception when insufficient_privilege then null; end;
 v_result:=public.buklod_action_reconcile_v1(null);
 if v_result->>'verified_completed' is distinct from '0' then raise exception 'Other member reconciled private work'; end if;
end
$canonical$;
reset role;
insert into public.daily_bible_submissions(user_id,assignment_id,cluster_id,status)
 values('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000003','approved');
insert into public.attendance_records(event_id,user_id,status,method) values
 ('00000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000012','present','qr'),
 ('00000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000012','excused','manual');
insert into public.buklod_report_submissions(assignment_id,scope_id,submitter_user_id,submission_status,current_version_no) values
 ('00000000-0000-0000-0000-000000000023','00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000012','NEEDS_REVIEW',1);
set local role authenticated;
do $proof$
declare result jsonb;
begin
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000012',true);
 result:=public.buklod_action_reconcile_v1(null);
 if result->>'verified_completed' is distinct from '1' or result->>'for_review' is distinct from '1' or coalesce((result->>'unknown_or_conflict')::integer,0)<1 then raise exception 'Exact canonical proof, checking and conflict must remain distinct: %',result; end if;
 result:=public.buklod_action_reconcile_v1(null);
 if result->>'verified_completed' is distinct from '0' then raise exception 'Repeat reconciliation must be idempotent'; end if;
end
$proof$;
reset role;

-- Member-owned mute/pause, exact published missing status and retryable eligibility.
set local role authenticated;
do $personal_reminders$
declare
 org constant uuid:='00000000-0000-0000-0000-000000000001';
 admin constant uuid:='00000000-0000-0000-0000-000000000011';
 member constant uuid:='00000000-0000-0000-0000-000000000012';
 result jsonb; task_id uuid; task_version int;
begin
 perform set_config('request.jwt.claim.sub',admin::text,true);
 select (q->>'id')::uuid,(q->>'version')::int into task_id,task_version
 from jsonb_array_elements(public.buklod_action_dashboard_v1(org,0,'all')->'tasks') q
 where q->>'title'='Reminder fixture' and q->>'assignee_id'=member::text;
 begin
  perform public.buklod_action_personal_reminder_v1(task_id,task_version,'mute');
  raise exception 'Admin changed member reminder preference';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',member::text,true);
 perform public.buklod_action_personal_reminder_v1(task_id,task_version,'pause_7_days');
 result:=public.buklod_action_my_tasks_v1(0,'all');
 if not exists(select 1 from jsonb_array_elements(result->'tasks') q where q->>'id'=task_id::text and q->>'reminder_pause_until' is not null) then raise exception 'Pause not recorded'; end if;
 begin
  perform public.buklod_action_personal_reminder_v1(task_id,task_version,'resume');
  raise exception 'Stale personal reminder mutation allowed';
 exception when serialization_failure then null; end;
 perform public.buklod_action_personal_reminder_v1(task_id,task_version+1,'mute');
end
$personal_reminders$;
reset role;
do $eligibility$
declare
 v_day date:=(now() at time zone 'Asia/Manila')::date;
 t private.buklod_action_tasks_v1%rowtype;
begin
 select * into t from private.buklod_action_tasks_v1 where title='Reminder fixture' and assignee_id='00000000-0000-0000-0000-000000000012';
 if private.buklod_action_reminder_candidate_v1(t,v_day) then raise exception 'Muted task eligible'; end if;
 t.reminder_muted:=false;t.reminder_pause_until:=v_day;
 if private.buklod_action_reminder_candidate_v1(t,v_day) then raise exception 'Paused task eligible'; end if;
 t.reminder_pause_until:=null;
 if not private.buklod_action_reminder_candidate_v1(t,v_day) then raise exception 'Eligible manual task suppressed'; end if;
 select * into t from private.buklod_action_tasks_v1 where source_ref='faith-reading:00000000-0000-0000-0000-000000000021';
 if not t.reminder_enabled then raise exception 'Reviewed Faith reminder not enabled'; end if;
 t.status:='open';t.due_date:=v_day-1;
 perform set_config('request.jwt.claim.sub','',true);
 if private.buklod_action_reminder_candidate_v1(t,v_day) then raise exception 'Already verified Faith activity eligible'; end if;
 delete from public.daily_bible_submissions where user_id=t.assignee_id and assignment_id='00000000-0000-0000-0000-000000000021';
 if not private.buklod_action_reminder_candidate_v1(t,v_day) then raise exception 'Exact missing published Faith activity not eligible without scheduler identity'; end if;
 update public.buklod_user_preferences set show_faith_content=false where user_id=t.assignee_id;
 if private.buklod_action_reminder_candidate_v1(t,v_day) then raise exception 'Faith disabled recipient eligible'; end if;
end
$eligibility$;
rollback;
