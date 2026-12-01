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
rollback;
