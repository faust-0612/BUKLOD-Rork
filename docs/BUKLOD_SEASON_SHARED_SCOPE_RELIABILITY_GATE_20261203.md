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

Next backend step: test candidate-first query (union direct-scope IDs and synced IDs, materialize before per-post visibility checks and limit before enrichment; preserve every access check and all existing return columns, can_manage once per scope). Compare against existing RPC including author-only, hidden/deleted, synced public, unauthorized and ties. No production database changes made by this branch.
