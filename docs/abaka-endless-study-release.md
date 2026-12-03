# ABAKA endless study — release runbook
DEV only. Requires existing continuing doctrine + admin migrations, KJV Bible corpus, and explicit project-specific activation. Never run on the live MAIN database until RC verified. The worker generates at most one unpublished draft per Manila day, max three attempts; pauses at 14 awaiting review. The admin must inspect all teaching, citations, quiz answer and theological fit before publishing via the existing audited RPC. BP rules are untouched (50 continuing BP/day). Exact normalized title/body duplicate checks are database-wide; semantic duplication must also be reviewed by the admin. Curriculum uses actual KJV chapter text, New Testament first then Old Testament, distinct study angle on subsequent cycles. No personal records are sent to AI. Intermediate positions 1–12, advanced 13–36, then deep; existing lessons unaffected.

## Activation (isolated staging only)
1. Apply the original ABaKa migrations and this migration to staging. Verify KJV coverage and RLS; confirm anon/authenticated cannot invoke worker RPCs, and drafts/answer keys stay private.
2. Deploy buklod-abaka-auto-v1 with gateway JWT verification disabled (custom server-only secret authentication). Set ABAKA_AUTO_PROJECT_REF to the exact staging project ref, ABAKA_AUTO_CRON_SECRET to a new random 32+ character secret, and configure GEMINI_API_KEY (existing secret). Do not commit secrets. Use an independent secret for each environment, rotate on restoration/clone, and never copy an enabled schedule between projects.
3. Create Vault secrets named abaka_auto_url (exact staging project URL) and abaka_auto_cron_secret (same custom secret). Enable pg_cron and pg_net. Only then schedule:

```sql
select cron.schedule('buklod-abaka-auto-draft-v1','0 21,23,1 * * *',$job$
select net.http_post(
 url := (select decrypted_secret from vault.decrypted_secrets where name='abaka_auto_url')||'/functions/v1/buklod-abaka-auto-v1',
 headers := jsonb_build_object('Content-Type','application/json','x-abaka-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='abaka_auto_cron_secret')),
 body := '{}'::jsonb, timeout_milliseconds := 120000
) where exists(select 1 from vault.decrypted_secrets where name='abaka_auto_url')
 and exists(select 1 from vault.decrypted_secrets where name='abaka_auto_cron_secret');
$job$);
```
05:00, 07:00, 09:00 Manila; successful day skips remaining ticks without model calls. Disable via cron.unschedule('buklod-abaka-auto-draft-v1'). Use secret rotation to invalidate copied schedules.
4. Run node --test tests/abaka-endless-draft.test.mjs. Invoke worker twice, confirm one unpublished row and one private answer, next tick skips; test unauthorized invocation, expired lease, wrong reference, duplicate, backlog, admin review, prerequisite, member completion, manual BP claim and no double reward; verify Android/web and the actual deployed function. Check private.buklod_abaka_auto_runs for failure codes and review queue. Do not publish generated material during smoke tests unless approved by the theological reviewer.
5. Release only after staging RC approval. There is no automatic production deployment or publication.
