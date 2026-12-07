# Daily QMP revenue allocation — Finance V3 / Genesis DEV

Approved 2026-12-07. Preserve configured user pool (currently 30%), monthly settlement, existing withdrawal/referral/community rules, official-account exclusions, and finalized balances.

This change implements a private read-only daily estimate candidate, NOT a migration or payout activation. Each Manila date uses only that date's qualified event weight and trusted daily AdMob report; missing reports and identity/account mismatches produce unavailable estimates, not fabricated zero. Keep fractions in numeric centavos; round only on display/settlement. No-QMP days are not reassigned to other days. Today is preliminary. Closed-day estimates can change only due to corrections to that day's evidence or eligibility; immutable snapshot/correction history is still required.

Release gates:
- Reconcile integration branch with main; current source baseline 31764b43631e65068ada179080f22db740a38b90.
- Extend trusted AdMob report ingestion to refresh every date from the provider's dated rows (including explicit verified zero), not only today's row. Reject mismatched timezone, stale/replayed revisions; maintain revision history and detect gaps.
- Persist daily qualified identity/QMP snapshots with versioned corrections, no new activity changing another day's snapshot; handle fraud, late approval, revocation and identity change audibly. Derive from canonical events and reconcile accounts before accepting.
- Expose only self-owned history via authenticated RPC; update Community live, Finance summary, admin reports and mobile/web UI without treating provisional estimate as cash.
- **Superseded by owner approval:** use only verified monthly AdMob finalized revenue for settlement. The daily estimated shares are weights, not cash. Freeze a complete month's corrected daily estimate weights, then proportionally scale all weights to the canonical funded monthly user pool. Do not require daily finalized revenue. Preserve already-finalized months and require a complete cutover month.
- Preserve canonical monthly settlement idempotency, one credit per person per month, existing referral/community/profit guards, reserve days with no QMP, fractional accumulation and deterministic centavo conservation. Test concurrent retries and all correction/rollback scenarios in isolated database.
- Verify migrations/ACL, tests, release gates and production artifact before enabling. Existing production settlement flags remain untouched.

## Owner clarification — participation coverage
- Preserve a single canonical user revenue pool; do not introduce reserved category-specific cash pools or separate payout ledgers.
- Inventory every active BP participation group, reconcile the authoritative server reward sources and ensure each legitimate group has an auditable qualified participation path. Do not assume that every BP award qualifies, or count transfers, redemptions, duplicate events or unsupported client assertions.
- Keep exact qualification rules, weights and anti-abuse thresholds in restricted server configuration, never in the public repository or client payload. Provide BP-focused member views with eligibility, estimated/finalized earnings and adjustment review, preserving authorized finance audit access.
- Release acceptance requires fixture evidence for every supported group, cross-group aggregation, duplicate/reversal and identity checks, unchanged funded settlement invariants, and verification of the exact consolidated MAIN RC. This clarification changes scope, not current production behavior.

## Approved monthly reconciliation (2026-12-07)
- Finance Admin verifies BUKLOD-specific finalized AdMob amount once per month, with dated source reference and proof; account-wide multi-app totals are not sufficient. The existing canonical reconciled AdMob journal and funding/profit guards determine the monthly user pool; do not apply 30% twice.
- Sum unrounded estimated daily earnings per canonical person. For positive total weights, allocate final pool × personal estimated weight / total estimated weight. A no-qualified-QMP day contributes to an undistributed reserve weight, scaled on the same basis. Zero total weight reserves the full pool rather than fabricating a distribution. Round by deterministic largest remainder, preserving exact centavos. Corrections before lock affect only the affected day, not unrelated dates; after settlement, corrections require separate audited adjustments.
- The private SQL candidate `monthly_daily_weight_reconciliation_v1.sql` implements the calculator and a closed-month preview adapter. It does NOT yet install a migration or write cash. Existing finalizer must use locked snapshot weights (not the mutable preview) in its single transaction, and maintain the canonical monthly ledger/idempotency and reserve accounting. Do not activate the new mode until complete report refresh, versioned snapshot, admin verification, user UI and isolated tests pass. No daily final revenue dependency remains.

## Coverage audit and member UI candidate
- Read-only production inspection on 2026-12-07: 21 distinct positive BP activity types over 30 days, five distinct QMP event contribution types. Counts alone do not establish source-event equivalence. Audit exact keys with `supabase/finance-dev/bp_qmp_coverage_audit.sql`; unmatched rows require verified adapter/source mapping, not retroactive awards.
- Three member screens remove visible QMP weights, breakdowns and redundant QMP-history requests while preserving estimated/finalized earnings, BP navigation and account isolation. The historical RPC and existing financial logic are intentionally unchanged for compatibility; backend API minimization, other member surfaces and old clients remain release gates. UI hiding alone is not confidentiality.
- Do not introduce any QMP rate in this public repository. Use restricted, versioned backend configuration after identity, evidence, duplicate/reversal and canonical event verification. No automatic backfill or conversion of positive BP rows.

## Canonical settlement candidate
`monthly_daily_weight_settlement_candidate.sql` provides the disabled-by-default cutover, immutable month evidence/allocation snapshot and targeted canonical finalizer branch using existing monthly source/profit guards, reserve and idempotent ledger event key. It is not installed. It must be exercised against an isolated database, including concurrent report sync, late QMP corrections, historical and zero-weight months, before migration packaging. Independent per-day immutable correction history, full-date refresh and member-facing estimates still gate activation. Do not expose the private finance tables to clients.

## Full-date AdMob batch DEV candidate
- Install batch candidate before daily preview and month reconciliation; worker batch path is opt-in and defaults to existing v2 behavior. Batch records all requested dates, including missing vs confirmed zero; immutable revisions and no stale per-day fallback in new estimator. Store raw micros, not rounded daily pesos. Current and immediately preceding month refresh supported by trusted scheduler. No production deployment or flag change.
- Isolated database writer concurrency, failed batch rollback, missing date corrections, scheduler month-boundary dispatch and complete member RPC/coverage remain required. The new worker must be deployed only with matching private SQL and explicit opt-in. Existing legacy snapshots remain available; they are not a substitute for new batch evidence.

## Isolated report and daily allocation QA
A pinned PGlite fixture now executes the actual batch writer, report reader, preview and reconciliation candidate SQL with synthetic records, a stub for the legacy monthly estimate writer only, and explicit replay/rollback, missing data, official exclusion, pool conservation and closed-month tests. Full canonical settlement, real scheduler and all-source QMP credit/reversal integration are separate release gates.

## Member daily earnings candidate
Self-only daily estimates are returned without QMP weights or personal identifiers. The endpoint is gated by the existing disabled settlement cutover and only supports current/previous open periods. The detail screen handles unavailable or partial days without inventing amounts; existing monthly wallet remains separate. Full member Home/Finance summary parity and legacy RPC minimization remain required before enabling. The isolated fixture verifies separate accounts, admin exclusion, disabled flag and ACL.
