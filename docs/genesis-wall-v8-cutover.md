# Genesis Wall v8 cutover evidence

The coordinated Wall candidate has one visibility predicate for both contracts:
For You is an account/location-bound snapshot; Latest and Following are
chronological keyset pages. The current v7 endpoint remains untouched.

The candidate SQL under scripts/db-reconcile is deliberately not a production
migration and does not grant execution to any API role. The QA runner uses a
disposable fixture and tests standby denial, synthetic activation, authorized
paging including tied timestamps, anonymous masking, refresh rotation, and
revocation. The test does not activate production.

Before release, check against the exact reviewed production schema and query
plans, then prepare the private schema objects in standby. The release
transaction may grant only authenticated execution of the two v8 RPCs, after
validating their signatures and required access controls. Do not grant the
private helper or table. A permissions error or timeout is not a missing-RPC
signal: a new app may use v7 only before a v8 session on a server that lacks the
RPC, not after a v8 request has established paging.

On rollback, first restore the known-good Android OTA behavior or embedded
baseline, then revoke authenticated execution of both v8 functions. Confirm v7
and the legacy 1.3.2 manifest are unchanged. Do not remove stored rows or
migrate live member data as part of recovery.
