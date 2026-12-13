# Fair Wall v8 DEV integration

SQL is intentionally in drafts, not migrations: isolated DB testing and CLI migration generation are required before deployment. The endpoint is additive and the client falls back only when v8 is missing and no v8 snapshot exists. Explicit refresh rotates server ordering, background reads and append reuse a snapshot. Candidate and page eligibility use the same checks. The server ranks bounded recent/older pools with distinct active non-self reaction/comment participants and prior-top novelty. This is a proxy only; no verified viewability, anti-collusion, or exposure normalization is available yet. The JS reference ranking is not the exact SQL algorithm and its prior results cannot be attributed to the SQL implementation.

Release blockers:
- Isolated PostgreSQL tests including authenticated/anon roles, privacy transitions, anonymous identity/media, location and cross-account checks, >200 rows, expiry/concurrent refresh, 8/40 pages, actual query plans.
- Server-side impression/anti-farming design, genuine engagement validation and author diversity fairness testing. Add global expired-session cleanup and account-wide refresh rate limiting; bound candidate eligibility scan using measured indexes.
- Reconcile public Wall row fields/metadata and ads, user refresh races, Android/Web TS/RC with R2; verify full v7 fallback and old clients.
- No production SQL, schema, migration, or OTA applied.

Isolated PostgreSQL 17 fixture and source CI are included. The fixture is a minimal schema contract test, not a full production schema replay. Actual Supabase migration generation, real-schema security/performance tests and production release remain gated.
