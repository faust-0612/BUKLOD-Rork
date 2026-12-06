# Genesis backend readiness — 2026-11-29

Verified staging Android source: `35ec264015e36b108027655663b9e335af56089d`
Update group: `c2c5e06d-3d93-4bdb-ac7c-7a8cb26ad100`.
Backend candidate tested: `8656a8c55ad41a992227a500284bc7a386b3e0fc`.

## Owner-supplied local verification evidence

- Held backend runner: ABAKA, Academy, point source and isolated PG passed; SALIKSIK initially failed on incomplete fixture schema.
- SALIKSIK corrected fixture at `148198ff30cbbad8d02d8f5b0ca06bd6d499d554`: R4 E2E, canonical Faith and isolated fixture PASS.
- Rank/revenue PG17 at `8656a8c55ad41a992227a500284bc7a386b3e0fc`: `PRIVATE_SOCKET_ONLY`, `RANK_REDEMPTION_REVENUE_ISOLATED_QA_PASS`, `RANK_REVENUE_FIXTURE_PASS`.
- These are synthetic database tests, not production schema compatibility, real provider validation or deployment receipts.

## Read-only production catalog check

Missing public signatures: Faith V2/V3, rank ad begin/redeem, both revenue preview/balance RPCs, KL series/dictionary, SALIKSIK R4 request/master settlement. Comment budget helper also absent. Existing Faith V1 and financial identity/balance/denominator helpers present. Keep feature flags held; do not rerun already applied migrations indiscriminately.

## Newly discovered release risk

Both public SECURITY DEFINER notification queue functions have anonymous and authenticated EXECUTE and their bodies do not establish caller authorization. They accept arbitrary recipient and notification content. Catalog search found 40 direct SQL callers outside the two helpers, all SECURITY DEFINER. Repository search found no direct client invocation, but is not exhaustive across deployed Edge functions or historical clients. A permission-only draft is provided; test exact owner privileges, external workers, legitimate notification delivery and nested callers on an isolated production-schema clone before activation. No live write, exploit test or ACL change was performed. Private finance helper privileges also warrant review of API exposure and caller context; do not infer external exposure from grants alone.

## Release boundary

No JS/native delta since the verified staging OTA in this backend batch. Do not spend another OTA merely to publish SQL fixtures or documentation. Next: reconcile schema and workers on a local production-schema clone without private user data; use separate test identities, fake ad/AI callbacks; confirm real provider integration using authorized staging-only credentials; test Android ads/navigation/PTT. Only then prepare the next feature-bearing staging OTA. Current app config still deliberately gates Genesis to preview and production uses the older runtime/version code; production AAB requires separate exact Play baseline and release configuration verification.
