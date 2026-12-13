-- RELEASE CANDIDATE ONLY. Requires approved, tested staging edge function,
-- pg_cron, pg_net, Vault and secrets named buklod_government_sync_url,
-- buklod_government_sync_bearer, buklod_government_sync_token. Never paste secrets in SQL.
-- URL must be the isolated environment's exact edge function HTTPS URL.
-- Run as the authorized database owner after staging security verification.
select cron.schedule(
 'buklod-government-updates-v1',
 '*/15 * * * *',
 $job$
 select net.http_post(
  url := (select decrypted_secret from vault.decrypted_secrets where name='buklod_government_sync_url'),
  headers := jsonb_build_object(
   'Content-Type','application/json',
   'Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='buklod_government_sync_bearer'),
   'x-buklod-government-sync',(select decrypted_secret from vault.decrypted_secrets where name='buklod_government_sync_token')
  ),
  body := '{}'::jsonb,
  timeout_milliseconds := 60000
 ) where (select count(*) from vault.decrypted_secrets where name in ('buklod_government_sync_url','buklod_government_sync_bearer','buklod_government_sync_token'))=3;
 $job$
);
-- Rollback: select cron.unschedule('buklod-government-updates-v1');
