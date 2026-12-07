# Daily QMP revenue allocation — Finance V3 / Genesis DEV

Approved 2026-12-07. Preserve configured user pool (currently 30%), monthly settlement, existing withdrawal/referral/community rules, official-account exclusions, and finalized balances.

This change implements a private read-only daily estimate candidate, NOT a migration or payout activation. Each Manila date uses only that date's qualified event weight and trusted daily AdMob report; missing reports and identity/account mismatches produce unavailable estimates, not fabricated zero. Keep fractions in numeric centavos; round only on display/settlement. No-QMP days are not reassigned to other days. Today is preliminary. Closed-day estimates can change only due to corrections to that day's evidence or eligibility; immutable snapshot/correction history is still required.

Release gates:
- Reconcile integration branch with main; current source baseline 31764b43631e65068ada179080f22db740a38b90.
- Extend trusted AdMob report ingestion to refresh every date from the provider's dated rows (including explicit verified zero), not only today's row. Reject mismatched timezone, stale/replayed revisions; maintain revision history and detect gaps.
- Persist daily qualified identity/QMP snapshots with versioned corrections, no new activity changing another day's snapshot; handle fraud, late approval, revocation and identity change audibly. Derive from canonical events and reconcile accounts before accepting.
- Expose only self-owned history via authenticated RPC; update Community live, Finance summary, admin reports and mobile/web UI without treating provisional estimate as cash.
- Implement final daily eligible AdMob revenue evidence; canonical journal currently has month-level unattributed entries without report-date field. Never fabricate daily finalized revenue or use gross preview as cash. Reconcile daily eligible totals to existing monthly funded pool; choose a whole-month cutover with complete evidence, do not rewrite finalized months.
- Preserve canonical monthly settlement idempotency, one credit per person per month, existing referral/community/profit guards, reserve days with no QMP, fractional accumulation and deterministic centavo conservation. Test concurrent retries and all correction/rollback scenarios in isolated database.
- Verify migrations/ACL, tests, release gates and production artifact before enabling. Existing production settlement flags remain untouched.

## Owner clarification — participation coverage
- Preserve a single canonical user revenue pool; do not introduce reserved category-specific cash pools or separate payout ledgers.
- Inventory every active BP participation group, reconcile the authoritative server reward sources and ensure each legitimate group has an auditable qualified participation path. Do not assume that every BP award qualifies, or count transfers, redemptions, duplicate events or unsupported client assertions.
- Keep exact qualification rules, weights and anti-abuse thresholds in restricted server configuration, never in the public repository or client payload. Provide BP-focused member views with eligibility, estimated/finalized earnings and adjustment review, preserving authorized finance audit access.
- Release acceptance requires fixture evidence for every supported group, cross-group aggregation, duplicate/reversal and identity checks, unchanged funded settlement invariants, and verification of the exact consolidated MAIN RC. This clarification changes scope, not current production behavior.
