# Genesis earnings recovery — 2026-11-29

DEV only. Baseline e75235145c532b195f623dcbaa2dfd6579059436 is the active November 29 ad-coverage DEV branch; it diverges from main and the earlier daily AdMob branch. Restore the exact deployed v17 daily report source and authorization helpers before adding transient retry. This is not a claim of full branch consolidation.

Live read-only evidence: the November snapshot and daily preview last observed 2026-11-26 05:17 UTC; 6 recent HTTP 503 responses contained invalid_grant; both cron bridge and provider function returned 503 hourly. Cron success is dispatch success only. Google OAuth refresh authorization must be restored via the owner's existing OAuth client and secure secret management; no retry fixes invalid_grant. All four production finance activation flags were false and remain untouched.

Client: focused foreground jittered 60–90s reads, no overlapping UI requests, account/scope-keyed Home card, separate revenue/source and QMP check times. Existing detailed contribution page already polls in focus. No client-created revenue or financial ledger writes. Backend: one bounded retry on transient 429/5xx/transport errors; no retry for invalid grant. No deployment.

Release gates: obtain new authorized refresh token through approved Google flow; set ADMOB_OAUTH_REFRESH_TOKEN securely (never paste into chat or commit); verify fresh provider-backed snapshot and cron end-to-end result; reconcile all other cumulative DEV changes; run source regression and TypeScript/CI, staging and production OTA gates. Do not enable settlement or payouts as part of this repair.
