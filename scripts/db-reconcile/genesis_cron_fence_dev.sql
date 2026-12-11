-- DEV candidate only. Caller must begin a top-level REPEATABLE READ or
-- SERIALIZABLE transaction before the first snapshot; use lock_timeout <= 2s.
create function private.buklod_cron_verify_and_fence_v1(
  p_name text,p_schedule text,p_command text,p_active boolean
) returns bigint
language plpgsql volatile security invoker set search_path='' as $fn$
declare
  before_row cron.job;
  after_row cron.job;
begin
  if current_setting('transaction_isolation') not in ('repeatable read','serializable') then
    raise exception 'Protected scheduler fence requires repeatable read or serializable' using errcode='25001';
  end if;
  select * into strict before_row from cron.job j
    where j.jobname=p_name and j.username=current_user;
  if before_row.schedule is distinct from p_schedule
     or rtrim(before_row.command,'; ') is distinct from p_command
     or before_row.active is distinct from p_active
     or before_row.database is distinct from current_database() then
    raise exception 'Protected scheduler state drift';
  end if;
  -- pg_cron 1.6.4 rejects calls with no update fields. A same-schedule
  -- UPDATE through the official API obtains a transaction-held row lock.
  -- Under RR/Serializable, a conflicting commit since the snapshot causes
  -- SQLSTATE 40001, so a stale value cannot overwrite an independent edit.
  perform cron.alter_job(before_row.jobid, schedule=>before_row.schedule);
  select * into strict after_row from cron.job j
    where j.jobid=before_row.jobid and j.username=current_user;
  if to_jsonb(after_row) is distinct from to_jsonb(before_row) then
    raise exception 'Protected scheduler fence changed metadata';
  end if;
  return before_row.jobid;
end;
$fn$;
revoke all on function private.buklod_cron_verify_and_fence_v1(text,text,text,boolean)
  from public, anon, authenticated, service_role;
