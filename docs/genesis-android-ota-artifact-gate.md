# Genesis Android artifact verification (no publication)

The legacy Android publisher remains restricted to 1.3.2. This separate QA check requires the Play build 32 profile, production Android channel, and `2.0.6-genesis-production-rc` runtime. It rejects a preview or legacy runtime even if an export exists.

Use the reviewed exact checkout SHA, a receipt from the approved CI/export job, and the unmodified Android export directory:

```sh
node scripts/genesis-android-ota-artifact-gate.cjs <checkout> <expected-sha> <receipt.json> <export-directory>
```

The receipt records the exact source SHA and tree, build, platform, intended runtime and channel, `canPublish: false`, Android metadata fingerprint, Hermes bundle fingerprint, and the path, byte count and SHA-256 for every asset listed by Expo. Its producer and provenance must be verified independently. A local receipt is useful for QA only and is not production evidence. The gate does not grant release authorization, attest backend readiness or validate rollback. Do not change the mandatory update unless a separately guarded release is verified on the actual Expo production runtime.
