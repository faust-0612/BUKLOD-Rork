# Coordinated BUKLOD Genesis production release
Target: existing Google Play BUKLOD MAIN for Android 2.0.6 build 32, runtime 2.0.6-genesis-production-rc. No replacement OTA for 1.3.2. Enable the existing scoped mandatory Play Store upgrade only after the delivered production Genesis OTA and the legacy manifest have been read back. No separate release or independent mandatory cutoff.

The approved app update and the backend are a single launch decision. Prepare service changes behind flags, retain rollback data, promote the approved OTA only with the protected exact-source receipt, then verify the coordinated result before announcement or minimum-version cutoff. Do not use the closure exception to publish a partial release. The exception applies only to requiring Season 1 closure evidence in this dedicated Android promotion; do not close Season 1 or change historical rank, points or payouts. Keep the usual restriction for all other workflows.

## Included production scope
- SALIKSIK R4 member access, independent review, manuscript and reward rules.
- Academy research/UC/certificates, including existing logos, signatures and certificate numbers. Public QR verification and new PDF QR embedding are deferred by owner instruction (Dec 10); retain the protected standby implementation and its security regressions.
- Mentoring exact lesson by Session ID, assessment, verification/reminders and BP/QMP integrity.
- ABAKA generation and human-review draft scheduler only, with no automatic publication.
- Mission and Classroom Journal, scoped reporting import/export/schedules, Utos assignments/completion/reminders.
- Required notification routes and approved MAIN Connect/app changes, without importing standalone Connect fixes.

## Evidence already available, not equivalent to production activation
- Android candidate QA workflow 47586896683, artifact 15960219651, bundle sha256 ac9b52774b9ca50352bf5ed8975fa9ea019a03dee1729d3d81626e4e02d1f257.
- Signed Play embedded Android build 32 rollback baseline: 47589073278.
- Integrated synthetic SALIKSIK, Academy, Journal/Utos/reporting: 47589123361. Academy PDF, web and isolated verifier: 47601252430 and 47603763798.
- ABAKA with actual provider and an ephemeral unpublished draft: 47603442023.
- Expo CLI reported an isolated upload in 47604576656. Do not promote or present its group as verified until the exact release record binds the runtime, group, bundle bytes and production rollback.

Still required: actual protected source-specific release and coordinated backend readiness receipts, independently authenticated AcademyQRStandby evidence that new QR issuance, public relay and upstream activation remain disabled and the browser does not route proofs (no live QR token or positive lookup required for this release), approved activation and readbacks for standby workers/flags. This branch does not activate production or change minimum supported versions. No user manual phone test is required.
