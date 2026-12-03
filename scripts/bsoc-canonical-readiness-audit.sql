-- BSOC canonical completion: read-only readiness audit, NOT a health or release certificate.
-- Run as authorized database operator; never grant this query to public clients.
-- No user identifiers, command strings, secrets, or raw logs are selected.
with expected_jobs(jobname,max_age) as (
 values ('buklod-bsoc-closed-loop-r15',interval '15 minutes'),
 ('buklod-bsoc-unreported-scan-r16',interval '15 minutes'),
 ('buklod-bsoc-zero-budget-screening-r1',interval '25 minutes'),
 ('buklod-bsoc-slack-hourly-r1',interval '75 minutes')
), jobs as (
 select e.jobname,e.max_age,j.active,j.schedule,
 max(d.end_time) filter(where d.status='succeeded') as last_success,
 count(*) filter(where d.status='failed') as failures_24h
 from expected_jobs e left join cron.job j on j.jobname=e.jobname
 left join cron.job_run_details d on d.jobid=j.jobid and d.start_time>=now()-interval '24 hours'
 group by e.jobname,e.max_age,j.active,j.schedule
), expected_playbooks(playbook_id) as (
 values ('AUTH_SESSION_STALE_V1'),('ORG_CONTEXT_STALE_V1'),
 ('PUSH_REGISTRATION_STALE_V1'),('ROUTE_LOAD_TIMEOUT_V1'),('SYNC_QUEUE_STUCK_V1')
), latest_playbooks as (
 select distinct on(playbook_id) playbook_id,version,mode,executor_ready,kill_switch,qa_verified_at
 from public.bsoc_recovery_playbooks order by playbook_id,version desc
), playbooks as (
 select coalesce(e.playbook_id,p.playbook_id) as playbook_id,p.version,p.mode,p.executor_ready,p.kill_switch,p.qa_verified_at
 from expected_playbooks e full join latest_playbooks p using(playbook_id)
)
select 'scheduler' as area,jobname as component,
 case when active is distinct from true or last_success is null then 'UNVERIFIED'
 when last_success<now()-max_age then 'STALE' when failures_24h>0 then 'DEGRADED'
 else 'SCHEDULER_OK_ONLY' end as status,
 jsonb_build_object('active',active,'schedule',schedule,'last_success',last_success,'failures_24h',failures_24h) as evidence from jobs
union all
select 'recovery',playbook_id,
 case when version is null then 'MISSING' when kill_switch or mode='DISABLED' then 'DISABLED'
 when executor_ready is distinct from true or qa_verified_at is null then 'NOT_READY'
 when mode<>'ENABLED' then 'MODE_REVIEW_REQUIRED' else 'CONFIGURED_NOT_PROVEN' end,
 jsonb_build_object('version',version,'mode',mode,'executor_ready',executor_ready,'qa_verified',qa_verified_at is not null,'kill_switch',kill_switch) from playbooks
union all
select 'recovery_history','all recorded runs','HISTORICAL_COUNTS_ONLY',
 coalesce(jsonb_object_agg(coalesce(state,'NULL')||':'||coalesce(verification_result,'NULL'),total),'{}'::jsonb)
 from (select state,verification_result,count(*) as total from public.bsoc_recovery_runs group by 1,2) counts
order by 1,2;
