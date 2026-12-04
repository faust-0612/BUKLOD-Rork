# Genesis 2.0.6 manual Android device check exception

Default policy still requires Android ads and navigation device evidence. A release owner may explicitly waive only the manual Android device checks for an exact reviewed MAIN source SHA and runtime `2.0.6-genesis-production-rc`. A waiver is not a device pass. Omit both device evidence fields rather than inserting placeholders.

The reviewed authorization record may carry `manualAndroidDeviceWaiver` with `authorized`, `scope: "android-manual-device-test-only"`, `targetRuntime`, exact `sourceSha`, matching `ownerAuthorizationId`, a separate `explicitDecisionId`, and references `exactBuildAutomatedQaId`, `productionBackendReadinessId`, and `rollbackReadinessId`. Reviewers must confirm these references are real and apply to the same candidate; the parser validates shape and binding, not the external contents.

Keep existing staging OTA, finance, season schedule, owner authorization and early-release requirements. Release still needs normal MAIN publish gates, verified Android package/runtime/channel, backend readiness, and an executable rollback plan. No record, update, or mandatory cutoff is created by this source change.
