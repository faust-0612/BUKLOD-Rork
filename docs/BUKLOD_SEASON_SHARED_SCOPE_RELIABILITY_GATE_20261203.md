# Season-independent scoped loading release contract

This applies to all future BUKLOD seasons and shared Connect/Community workspaces (Android and web). Themes may change visuals, never authorization, route behavior, pagination, cache isolation, or release gates.

Release gates (required, not satisfied by this document):
- Fast initial shell and cache-first authorized content on slow/unstable links; cold-load recovery; empty and error states distinguishable; no blocking read alert or endless loading overlay.
- Scope/account switches, revoked membership, privacy invalidations and concurrent loads do not leak or overwrite data.
- Initial feed 20 rows; bounded progressive expansion; no missing wall/reel content; ads remain eligible in their slots.
- Call setup independent of chat history, existing authoritative roster check on ring, latest-message anchor and read receipts preserved.
- Tests on main and Genesis integration for Android and web, slow connection, offline/reconnect, large rooms and denied membership; validate actual installed production runtime before OTA.
- Measure production server query latency independently of device/network. Target scope feed p95 under 500 ms; do not publish SQL changes without equivalence and membership tests. Existing indexes for scoped posts, scope sync, reactions and visible comments confirmed 2026-12-03.

Observed live SQL stats: scoped feed 307 calls mean 2336.54 ms max 4324.17 ms; room details 821 calls mean 1.66 ms max 35.28 ms; scoped message page 187 calls mean 4.28 ms max 77.18 ms. Aggregate since stats reset, not device end-to-end timings.

Backend candidate prepared in docs/sql/buklod_scope_social_feed_candidate_20261203.sql (not an applied migration). Read-only production comparison on one eligible active-member scope: all 106 complete result rows identical by JSONB set comparison at limit 200. At limit 20, one row differed on each side; legacy lacks a stable tie-break and the candidate orders by created_at, id. Do not assert cutoff parity until tie behavior is separately tested. Single EXPLAIN ANALYZE sample, same eligible scope and 20-row limit: legacy 1676.801 ms; candidate 110.505 ms (93.4% reduction, not p95 or user-device timing). Further isolated tests required for author-only, hidden/deleted, revoked and unauthorized membership, synchronized public posts, permission grants, and repeatability. No production database changes made by this branch.

The shared source assertions are invoked by scripts/release-gate.mjs. Full device/integration tests remain required; source assertions alone are not release authorization.

2026-12-03 follow-up: added real asynchronous read-budget tests (mocked transport, timeout abort, deduplication, account/scope separation, settlement and recovery) and keyed private Community session remount plus denied-cache invalidation. The V2 scope manifest declares exact paths and retained feature contracts. No production deployment authorized by the manifest.
