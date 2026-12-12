# Genesis web frozen candidate — release handoff (Dec 12, 2026)

## Immutable web evidence

- Source: `ac535e6532fdfd5240505953fd2e7a179ffbb43f`
- CI: [48988684250](https://github.com/faust-0612/BUKLOD-Rork/actions/runs/48988684250), SUCCESS
- Artifact: [16622891120](https://github.com/faust-0612/BUKLOD-Rork/actions/runs/48988684250/artifacts/16622891120)
- Archive SHA-256: `6e6b4fc2a27e560566d63d5a0b3155af293702e2d833f42ca6daf9dc04dcdfbb`; expires 2026-12-26 15:02:01 UTC.
- Automated Classroom contracts and TypeScript: [48988684261](https://github.com/faust-0612/BUKLOD-Rork/actions/runs/48988684261), SUCCESS.
- Four actual offline Chromium checks: desktop/mobile login and protected Classroom deep link, no production API calls.
- Owner deferred manual/authenticated multi-user acceptance. This is not a PASS for actual media, attendance or provider permissions. No production hosting change.

The subsequent commit `6e9a6030b28cd8729364f222aff5dc10654b1a8f` changes only the web production workflow's obsolete native-only assertion and its scope record. This handoff adds only documentation, scope metadata and a release-contract test. No app source change relative to the frozen web artifact. Before any publication, independently verify this exact source comparison and the downloaded archive's identity/hash and all internal file hashes. Do not select another build merely because it is newer.

## Release ordering / authority

1. Android RC `b63388ec0a6277a9620d192136e43eb388ac4ccf`, PR #1291, remains separate; use the original frozen Android artifact and verified staging group. Do not merge this web work into that RC before Android publication. Startup and dashboard PRs #1311/#1312 are separate DEV candidates and are not part of this web artifact.
2. A protected backend preparation receipt and actual rollback proof must exist before protected Android dispatch. The latest read-only query of private.buklod_genesis_cutover_receipt_v1 returned no receipts. No cutoff yet.
3. After verified Android production delivery and coordinated activation, prepare exact web production authorization. The existing Android-only Season 1 waiver does not authorize web. Do not reuse it to bypass the web gate.
4. Deploy via a reviewed exact-source, MAIN-only Expo Hosting promotion. Existing canonical workflow builds from MAIN; using the frozen artifact instead requires a reviewed artifact intake/deployment path with unchanged embargo and release protections. Never run a legacy release marker as a workaround.
5. Verify hosting alias and deployed bytes, including production backend configuration. Retain rollback baseline. Announce only verified release.

## Known unresolved security/feature dependencies

- Existing live Classroom endpoint v28 is newer than repository source. Do not redeploy the older copy. Provider-level Stream access controls and attendance write integrity remain unverified; no false completion claim.
- Full browser functional parity remains unverified. Manual acceptance deferral does not waive provider security or financial protections.
- No credentials or release receipts are embedded here. No automatic publication or backend activation.
