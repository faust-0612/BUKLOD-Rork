# BSOC R2 — DEV only
Existing AUTH/SYNC playbooks are SHADOW; QA and executor readiness are not set. Do not enable until tested.
- Dedupe active cases without deleting evidence or closing older tickets.
- Account-scoped queue replay; no-op, manual deletion, concurrent edit, and unreadable queue cannot verify success.
- Auth uses server heartbeat. Sync requires an explicit serverAcknowledged receipt after the registered feature RPC confirms its outcome. ABAKA and Children Story handlers supply that receipt; future handlers default to unverified. Independent server-side case evidence and cross-domain idempotency still require QA.
- Before enabling: device-specific binding (v1 polls by account), run expiration/retry and durable verification receipts, permission and concurrency tests, case-level closure/recurrence tests, exact runtime QA. No forced logout or clear data.
- SQL candidate in docs, not automatically migrated. Supabase migration CLI unavailable; generate normal migration after isolated testing.

## R2 device binding candidate
Main sync/auth commands target the health event's opaque device hash. Legacy v1 polling/verification cannot execute targeted commands. V2 requires matching device reference, delivered state and unexpired command; duplicate verification returns the recorded terminal state. Existing scheduler recognizes already-expired commands. Client retries verification receipts in memory until expiry without rerunning action. Crash-durable receipt queue, isolated SQL integration, case-level closure and production activation remain unverified. No playbooks enabled.

## Durable receipt queue
Sanitized account-scoped verification proposals are persisted before delivery; retry on restart/foreground until expiry, delete only on matching terminal acknowledgement. No repair execution on receipt retry. A crash before verification evidence is persisted fails closed; it never implies recovery.

## Conservative automatic resolution
Only untouched automatic cases may resolve after an accepted initial recovery and a positive same-device fresh auth/scope (and empty account sync queue for sync) retest after 24h. Human conversations, attachments, assigned cases, release tracking, mixed-device evidence and recurrence stay open. Local device probes are authenticated client evidence, not independent proof of every business transaction. Historical duplicate tickets are not deleted or silently resolved. Existing health ingestion dedupe now separates MAIN auth/sync events by reporting device, platform and environment.

## Durable execution fence
Persist an account/run/expiry execution claim before side effects; repeated delivery, foreground retry, and app restart cannot replay that run. Storage failure or a crash before evidence remains unverified until the server expires the run. Prior pending receipts also block execution. No production activation.
