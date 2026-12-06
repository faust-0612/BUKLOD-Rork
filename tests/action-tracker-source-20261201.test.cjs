const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');
const sql=fs.readFileSync('supabase/migrations/20261201135900_buklod_action_tracker_v1.sql','utf8');
const ui=fs.readFileSync('src/app/scope/action-tracker.tsx','utf8');
test('private tables and explicit authenticated endpoints',()=>{assert.match(sql,/alter table private\.buklod_action_tasks_v1 enable row level security/);assert.match(sql,/revoke all on private\.buklod_action_tasks_v1,private\.buklod_action_events_v1 from public,anon,authenticated/);assert.match(sql,/auth\.uid\(\)/);assert.match(sql,/grant execute on function public\.buklod_action_dashboard_v1/);});
test('hierarchy traversal terminates, duplicate assignment and transition locking',()=>{assert.match(sql,/with recursive a\(id\)/);assert.match(sql,/with recursive d\(id\)/);assert.doesNotMatch(sql.slice(sql.indexOf('create function private.buklod_action_ancestors_v1'),sql.indexOf('create function public.buklod_action_dashboard_v1')),/union all/i);assert.match(sql,/on conflict\(scope_id,assignee_id,source_kind,source_ref,title\) do nothing/);assert.match(sql,/for update/);assert.match(sql,/p_version is distinct from t.version/);assert.match(sql,/t.assignee_id<>v_actor/);});
test('review is distinct from completion, links and no automatic send',()=>{assert.match(sql,/v_next:='review'/);assert.match(sql,/v_next:='completed'/);assert.match(ui,/Approve and assign/);for(const p of ['src/app/scope/index.tsx','src/app/scope/faith-monitoring/report.tsx','src/app/scope/attendance/report.tsx'])assert.match(fs.readFileSync(p,'utf8'),/scope\/action-tracker/);});
test('private daily dedupe, global personal list, and canonical report boundaries',()=>{assert.match(sql,/primary key\(recipient_id,local_day\)/);assert.match(sql,/t\.source_kind in \('instruction','meeting'\)/);assert.match(sql,/t\.status in \('open','acknowledged','revision'\)/);assert.match(sql,/t\.assignee_id=v_actor and private\.buklod_action_member_v1/);assert.match(sql,/buklod_report_scope_entitled_v1\(s\.id\)/);assert.match(sql,/missing','not_inferred_without_expected_roster'/);assert.doesNotMatch(sql,/buklod_is_organization_admin_v1\(a\.id/);assert.match(ui,/scopeKeyRef\.current===key/);});
test('document draft requires explicit approval, source links and caller scope',()=>{assert.match(sql,/buklod_action_intake_reserve_v1/);assert.match(sql,/approved source transcription is immutable/i);assert.match(sql,/pg_advisory_xact_lock/);assert.match(sql,/private\.buklod_action_source_links_v1/);assert.match(sql,/Matching task already exists/);const edge=fs.readFileSync('supabase/functions/buklod-action-intake-v1/index.ts','utf8');assert.match(edge,/b\.consent!==true/);assert.match(edge,/auth\.getUser/);assert.match(edge,/AbortSignal\.timeout/);assert.doesNotMatch(edge,/SERVICE_ROLE_KEY/);assert.doesNotMatch(edge,/buklod_action_assign_v1|buklod_action_approve_source_v1/);});
test('web and native use the same visible, workspace-scoped confirmation before sending reminders', () => {
  assert.doesNotMatch(ui, /Alert\.alert/);
  assert.match(ui, /confirmReminderKey!==sessionKey\|\|!dashboard\?\.admin/);
  assert.match(ui, /label="Confirm and send reminders"[^>]+onPress=\{sendOverdue\}/);
  assert.match(ui, /label="Cancel reminders"[^\n]+setConfirmReminderKey\(null\)/);
});
test('browser document files and meeting export retain scoped feedback', () => {
  const intake=fs.readFileSync('src/app/scope/action-intake.tsx','utf8');
  const memory=fs.readFileSync('src/app/scope/action-memory.tsx','utf8');
  assert.match(intake, /a\.file\.arrayBuffer\(\)/);
  assert.match(intake, /URL\.revokeObjectURL\(a\.uri\)/);
  assert.match(intake, /feedback\?\.key===key/);
  assert.match(memory, /keyRef\.current===key\)await shareWorkbook/);
  assert.doesNotMatch(intake+memory, /Alert\.alert/);
});

test('reminder dispatch isolates queue failures and exposes partial results without false receipts',()=>{
 assert.match(sql,/if v_receipt is null then raise exception/);
 assert.match(sql,/v_failed:=v_failed\+1/);
 assert.match(sql,/'more_pending',true/);
 assert.match(sql,/Action Tracker daily dispatch failed/);
 assert.match(ui,/result\.failed/);
 assert.match(ui,/result\.more_pending/);
});

test('canonical proof recheck requires exact source and never guesses missing attendance',()=>{assert.match(sql,/buklod_action_evidence_state_v1/);assert.match(sql,/when v_conflict then 'conflict'/);assert.match(sql,/v_proof='verified' then v_next:='completed'/);assert.match(sql,/buklod_action_faith_suggestions_v1/);assert.match(sql,/a\.reading_date=v_day/);assert.match(sql,/skipped_due_to_latest_status/);assert.match(sql,/private\.buklod_action_evidence_state_v1\(t\)<>'missing'/);});
test('SQL delimiters intact and multi-scope faith matches require explicit selection',()=>{assert.doesNotMatch(sql,/ as \$(?:\n|$)|^end \$;/m);assert.match(sql,/source_hash ~ '\^\[0-9a-f\]\{64\}\$'/);assert.match(sql,/count\(\*\) over\(partition by user_id,metric\) as scope_matches/);assert.match(ui,/i\.scope_matches===1/);assert.match(ui,/faithPrefix\(i\)/);});

test('canonical Faith eligibility respects existing scope access and report entitlement',()=>{
 assert.match(sql,/buklod_should_show_faith_content\(s.id\)/);
 assert.match(sql,/buklod_scope_can_access_v1\(s.id\)/);
 assert.match(sql,/buklod_report_scope_entitled_v1\(t.scope_id\)/);
 assert.match(sql,/'SUBMITTED','PROCESSING','NEEDS_REVIEW'/);
 assert.match(ui,/faithTicket.current/);
 assert.doesNotMatch(ui,/Alert\.alert/);
});

test('Faith reminders are recipient-eligible, exact missing only, and honor personal pause or mute',()=>{
 assert.match(sql,/private\.buklod_action_member_faith_eligible_v1/);
 assert.match(sql,/u\.user_id=p_user and u\.show_faith_content=true/);
 assert.match(sql,/t\.reminder_muted or \(t\.reminder_pause_until is not null and t\.reminder_pause_until>=p_day\)/);
 assert.match(sql,/private\.buklod_action_evidence_state_v1\(t\)='missing'/);
 assert.match(sql,/buklod_action_personal_reminder_v1/);
 assert.match(sql,/t\.assignee_id<>auth.uid\(\)/);
 assert.match(ui,/Pause reminders for 7 days/);
});

test('workspace screens remount on account/scope changes and fence stale async work',()=>{
 const intake=fs.readFileSync('src/app/scope/action-intake.tsx','utf8');
 const memory=fs.readFileSync('src/app/scope/action-memory.tsx','utf8');
 assert.match(intake,/ActionIntakeSession key=/);
 assert.match(memory,/ActionMemorySession key=/);
 assert.match(ui,/ActionTrackerSession key=/);
 for(const source of [intake,memory,ui]){
  assert.match(source,/useLayoutEffect\(/);
  assert.match(source,/return\(\)=>\{\w+Ref\.current='';\}/);
  assert.match(source,/await isSameSignedInAccount\(/);
 }
 assert.match(intake,/const find=async\(r:Row\)=>\{await requireCurrent\(\)/);
 assert.match(intake,/await requireCurrent\(\);\s*const result=await rpc<\{approved:/);
 assert.match(memory,/await isSameSignedInAccount\(accountId\)&&keyRef\.current===key\)await shareWorkbook/);
 assert.match(memory,/await isSameSignedInAccount\(accountId\)&&keyRef\.current===key\)await shareCsv/);
});
