-- Applied on MAIN as genesis_abaka_draft_cron_standby_v1 after rollback rehearsal.
-- Never replay after install: baseline checks intentionally reject duplicates.
-- No plaintext secrets, HTTP submission in standby, or activation commands.
begin;
set local lock_timeout='750ms';
set local statement_timeout='8s';
select pg_advisory_xact_lock(hashtextextended('buklod.abaka.worker.schedule.standby',0));
do $pre$
begin
 if not exists(select from private.buklod_abaka_auto_cutover_v1 where singleton and not enabled)
 or exists(select from cron.job where jobname='buklod-abaka-draft-worker-v1')
 or to_regprocedure('private.buklod_abaka_dispatch_cron_v1()') is not null
 then raise exception 'ABAKA standby baseline drift'; end if;
end $pre$;

create function private.buklod_abaka_dispatch_cron_v1()
returns text language plpgsql volatile security invoker set search_path='' as $dispatch$
declare token text;
begin
 if not exists(select from private.buklod_abaka_auto_cutover_v1 where singleton and enabled) then
  return 'DISABLED';
 end if;
 select decrypted_secret into token from vault.decrypted_secrets where name='buklod_abaka_auto_cron_secret_v1';
 if coalesce(length(token),0)<32 or length(token)>256 then
  raise exception 'ABAKA cron authentication is not configured';
 end if;
 perform net.http_post(
  url:='https://yhanxndaqbmuzbdqlblu.supabase.co/functions/v1/buklod-abaka-auto-v1',
  headers:=jsonb_build_object('Content-Type','application/json','x-abaka-cron-secret',token),
  body:='{}'::jsonb,timeout_milliseconds:=100000);
 return 'QUEUED';
end $dispatch$;
revoke all on function private.buklod_abaka_dispatch_cron_v1() from public,anon,authenticated,service_role;

do $schedule$
declare task bigint;
begin
 task:=cron.schedule('buklod-abaka-draft-worker-v1','30 21 * * *','select private.buklod_abaka_dispatch_cron_v1()');
 perform cron.alter_job(task,active:=false);
 if not exists(select from cron.job where jobid=task and not active)
 or private.buklod_abaka_dispatch_cron_v1()<>'DISABLED'
 or has_function_privilege('anon','private.buklod_abaka_dispatch_cron_v1()','execute')
 or has_function_privilege('authenticated','private.buklod_abaka_dispatch_cron_v1()','execute')
 or has_function_privilege('service_role','private.buklod_abaka_dispatch_cron_v1()','execute')
 then raise exception 'ABAKA standby guard failed'; end if;
end $schedule$;
commit;
