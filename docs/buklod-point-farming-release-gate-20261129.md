# Point farming release gate — 2026-11-29

Scope: BUKLOD MAIN only. Base `44567dbc8b912c2ac35c64058ce056c00d0d70cf` (Genesis modern cumulative integration).
Do not run migrations against the shared production backend during preview.

## Verified database findings
- R37 comment awards: 2 BP each with BCU cap but no BP cap; observed maximum 338 BP/day.
- Anonymous EXECUTE on legacy social credit function; no internal authentication guard. Revoke public/anon/authenticated; keep existing owner/service role.
- Ministry and weekly delta reconciliation use random source keys. Serialize same source and reject noncanonical overlapping week starts.
- 4,928 ledger rows in 30 days; 60 balance rows matched claimed credits less debits. No retroactive reversal or account sanctions.
- Faith catch-up, creator tiers, QMP qualification and referral state are distinct from confirmed abuse. Do not infer fraud from counts alone.

## Candidate behavior
20 BP per user per Manila settlement day and 6 BP per creator, across both comment paths; proposed defaults, not previously approved amounts. Comments remain available beyond cap; award rate and BCU logic unchanged. The helper counts credits independent of claim status. It uses a transaction-scoped lock and explicitly requires a fresh READ COMMITTED snapshot. No paid service, new cloud branch, native build, or OTA.

## Remaining release gates (NOT waived)
- Run the new source regression and existing reward, social, QMP, referral, rank, ad and navigation suites.
- Apply migration in a disposable schema/database containing the exact cumulative production definitions, not the live database. Assert anon and authenticated cannot invoke internal RPC, existing owner/service and authenticated stage route still work, regular posting and commenting succeed, first credits pass, cap and same-creator ceiling hold, both legacy/current paths share budget, replay and concurrent credit requests do not exceed limits, Manila midnight reset, older credits unchanged, BCU/creator impact unchanged. Exercise ministry and weekly trigger, repeated concurrent reconciliation, invalid week and valid Monday.
- Reconcile actual Genesis reward rules against live production and pending migrations. Review all remaining sources including faith catch-up/duplicate evidence, creator collusion and QMP/BCU/RCU settlement, Today’s Best, Connect, mentoring, teaching, attendance, referral identity, KL, games, ad claim SSV and business transfers; test eligibility and abuse paths. Do not use blanket faith caps.
- Inspect legacy Home garden-energy RPC and rank/point bonus SSV separately. The current staging source intentionally disables new rewarded BP RPCs.
- Run schema/advisors and independent QA; require explicit evidence before applying to production. No production OTA or migration is approved by this commit.

## Second DEV batch
- Server-controlled timestamps for authenticated comments and immutable source identity on edits; no historical content change. Source-level locking before qualification reduces simultaneous-window races. Trusted service imports retain original timestamp behavior.
- Cumulative QA now invokes an isolated PostgreSQL 17 fixture containing exact live award definitions and fictional tables. Tests include cap, replay, alias behavior, BCU, historical preservation, privileges, ministry and weekly consistency, and editable comment body with canonical timestamp. This is not a complete production replica; full concurrent-client, QMP, and end-to-end verification still mandatory.
- ABC legacy RPC accepts only lesson ID; continuing doctrine has assessment gating in source. Existing offline queues and legitimate legacy progress must be reconciled before changing the legacy endpoint.

## P0 live permission-only reconciliation (2026-11-29)
- Production BUKLOD Connect migration `20261129130620_buklod_p0_internal_reward_rpc_acl_lockdown` applied after a rollback-only ACL dry run; four targeted anonymous grants removed. Independent readback confirms owner/service and authenticated stage execution preserved, unchanged body hashes. No ledger mutations, OTA or new reward limits deployed.
- This migration file is the exact recorded production statements. Earlier DEV candidate repeats revokes idempotently. The larger cap/timestamp/locking changes are NOT live. Keep the new source regression, isolated PG fixture, full cumulative QA and RC gates mandatory.
- Daily Security Threat Watch extended with aggregate point-farming and permission-regression checks. Monitoring does not autonomously sanction or modify accounts.

## QMP / admin monitor DEV follow-up
- P0 production ACL lockdown verified, migration 20261129130620; no repeated live patch.
- Added recipient-serialized QMP settlement, canonical source key replay handling, and ordered actor/creator locks for comment path; no policy amount changes. Requires concurrent same-user, same-source, reciprocal-comment, mission and cross-trigger deadlock tests against full production schema. Do not ship until successful.
- Added independent aggregate-only System Admin seven-day monitor. The underlying SELECT was run read-only on production; RPC and UI are DEV only. Non-admin and anonymous access tests, unavailable backend UI behavior, navigation and AdMob regressions are mandatory.
- No blanket faith cap; legacy ABAKA assessment / offline queue reconciliation, QMP collusion, BCU/RCU/referral, ad SSV and all remaining paths still open. Existing pending migration predates applied P0 migration: reconcile exact migration history before release, never use an unrestricted production db push.

- Reviewed all six production call sites of the private QMP recorder: new event ID is used for mission progression by post/comment/photo; replay returns null, existing event/account is unchanged, and replayed post/comment triggers exit before active-day progression. Verify first-event, replay, photo race and mission behavior in isolated concurrency QA.

## Referral and BCU follow-up
- LIVE permission-only migration 20261129132837: private finance referral attribution denies anon/authenticated; service wrapper and exact function hash preserved. Do not replay live migration. Private schema has authenticated USAGE; no assertion that private schema was publicly exposed by PostgREST.
- DEV graph cycle and immutable attribution guards on both legacy BP and finance person graphs; serialized inserts and complete ancestor traversal. No historical rows changed. Production read-only legacy graph audit found no cycles and max observed path length 3. Test self, 2-/3-/long-cycle, simultaneous inverse edges, legitimate signup/attribution, status-only updates, existing legitimate migration/repair paths.
- DEV bounded referral-code generation and same-user conflict recovery; existing code values untouched. R38 distinct-source threshold date and future-event exclusion, BCU engager delta serialization. Test replay, legitimate referral rank, referral window, cross-trigger deadlock, BCU milestones, pending migration history, and signup compatibility.
- ABAKA legacy original lessons require client evidence mapping and offline queue migration before backend enforcement; continuing doctrine already has assessment checks. No arbitrary cap or new proof claim. Full faith validation and rewarded-ad SSV remain open.

## Original ABAKA evidence v2 (DEV only)
- Exact 28 lesson/140 answer-block mapping from bundled catalog, owner-bound submission, structural minimum, per-account duplicate homework fingerprint, no raw answer persistence, current server reward amounts preserved via legacy function. This is evidence screening, NOT semantic/AI grading.
- Online and offline paths use v2; existing account-local drafts recovered, missing/invalid evidence deferred, resubmission available. No legacy fallback. Existing v1 remains live until verified client rollout and separately gated permission cutover; old clients cannot be cut over silently. Required isolated runtime tests: all 28 mappings, malformed payload, wrong account, replay, duplicate homework, missing draft, old client and offline reconnect, current reward amount and claimed history. Devotion/Bible/SALIKSIK and ad SSV still open.
