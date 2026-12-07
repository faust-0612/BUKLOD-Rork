# BSOC R2 — DEV only
Existing AUTH/SYNC playbooks are SHADOW; QA and executor readiness are not set. Do not enable until tested.
- Dedupe active cases without deleting evidence or closing older tickets.
- Account-scoped queue replay; no-op, manual deletion, concurrent edit, and unreadable queue cannot verify success.
- Auth uses server heartbeat. Sync uses handler completion receipts; independent domain-level server acknowledgement and idempotency still need auditing.
- Before enabling: device-specific binding (v1 polls by account), run expiration/retry and durable verification receipts, permission and concurrency tests, case-level closure/recurrence tests, exact runtime QA. No forced logout or clear data.
- SQL candidate in docs, not automatically migrated. Supabase migration CLI unavailable; generate normal migration after isolated testing.
